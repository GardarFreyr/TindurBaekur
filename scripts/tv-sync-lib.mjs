// TindurTV sync logic, kept free of network code so it can be tested.
//
// sync() takes the current src/tv-data.json and a set of fetchers, and returns
// the new data. It is conservative on purpose: when YouTube cannot be reached
// or answers strangely, the existing videos are kept rather than dropped.
//
// A video is removed only when YouTube clearly says so:
//   - every playlist of its collection was read successfully and it is in none
//     of them (Helgi took it out of the playlist), or
//   - YouTube reports it as deleted or private.

export const ID_RE = /^[\w-]{11}$/;

// Thrown when a run must not write anything. The workflow then fails visibly.
export class SyncAbort extends Error {}

const byDate = (a, b) => (a.publishDate ?? '').localeCompare(b.publishDate ?? '');

// The ordering rules for each collection (unchanged from the first version).
// Ties (same date or episode) keep the order they had on the site before, so a
// run never reshuffles videos just because YouTube listed them differently.
export function sortItems(items, sort, prevOrder = new Map()) {
  const tie = (a, b) => (prevOrder.get(a.id) ?? Infinity) - (prevOrder.get(b.id) ?? Infinity) || 0;
  const s = [...items];
  if (sort === 'season-oldest') s.sort((a, b) => (a.season ?? 99) - (b.season ?? 99) || byDate(a, b) || tie(a, b));
  if (sort === 'episode') s.sort((a, b) => (a.episode ?? 999) - (b.episode ?? 999) || byDate(a, b) || tie(a, b));
  if (sort === 'newest') s.sort((a, b) => byDate(b, a) || tie(a, b));
  return s;
}

// Episode number only when YouTube's own description states it ("1. þáttur", "2. þátturinn").
export const episodeFromDescription = (d) => Number((d ?? '').match(/(\d+)\.\s*þ[aá]tt/i)?.[1]) || null;

// Card text: the first paragraph of the YouTube description, without links.
export function summary(d) {
  return (d ?? '').split(/\n\s*\n/).map((p) => p.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim()).find((p) => p.length > 20) ?? '';
}

/**
 * @param {object} o
 * @param {object} o.config      { CHANNEL, COLLECTIONS, exclude, displayTitle }
 * @param {object} o.previous    current tv-data.json (or null on first run)
 * @param {(id:string)=>Promise<string[]>} o.fetchPlaylist   video ids in a playlist; throws on failure
 * @param {(id:string)=>Promise<object[]>} o.fetchFeed       RSS entries of a playlist (latest ~15); throws on failure
 * @param {(id:string)=>Promise<object>}   o.fetchVideo      watch-page details; throws on failure
 * @param {(id:string)=>Promise<'ok'|'gone'|'unknown'>} o.checkAvailable  oEmbed check
 * @param {(id:string)=>Promise<object|null>} o.getThumbnail  {file,width,height} or null
 * @param {object} [o.limits]    { maxRemovals }
 */
export async function sync({ config, previous, fetchPlaylist, fetchFeed, fetchVideo, checkAvailable, getThumbnail, limits = {}, log = () => {} }) {
  const { CHANNEL, COLLECTIONS, exclude = [], displayTitle } = config;
  const maxRemovals = limits.maxRemovals ?? 3;
  const prevById = new Map();
  const prevOrder = new Map();
  for (const [slug, vs] of Object.entries(previous?.collections ?? {})) vs.forEach((v, i) => { prevById.set(v.id, { ...v, series: slug }); prevOrder.set(v.id, i); });
  const dropped = new Set(); // reported gone by YouTube this run

  const warnings = [];
  const warn = (m) => { warnings.push(m); log(`warning: ${m}`); };
  const placed = new Set(); // a video appears in one collection only
  const collections = {};
  const listsOk = {};
  const report = { added: [], removed: [], updated: [], kept: [], skipped: [] };
  let playlistsOk = 0, playlistsTotal = 0;

  for (const c of COLLECTIONS) {
    let allListsOk = true;
    const listed = []; // [{id, season, playlist, feed?}]
    for (const pl of c.playlists) {
      playlistsTotal++;
      let ids = null;
      try {
        ids = (await fetchPlaylist(pl.id)).filter((id) => ID_RE.test(id));
        if (!ids.length) throw new Error('no videos found');
        playlistsOk++;
      } catch (e) {
        allListsOk = false;
        warn(`playlist ${pl.id} (${c.name}) could not be read: ${e.message}`);
        // Fallback: the playlist RSS feed lists the newest ~15 videos. Good for
        // picking up new uploads; never used to remove anything.
        try {
          const entries = (await fetchFeed(pl.id)).filter((e) => ID_RE.test(e.id));
          ids = entries.map((e) => e.id);
          for (const e of entries) listed.push({ id: e.id, season: pl.season ?? null, feed: e });
          playlistsOk++;
          log(`  feed fallback for ${pl.id}: ${ids.length} videos`);
          continue;
        } catch (e2) {
          warn(`feed for ${pl.id} could not be read either: ${e2.message}`);
          continue;
        }
      }
      for (const id of ids) listed.push({ id, season: pl.season ?? null });
    }

    const items = [];
    for (const { id, season, feed } of listed) {
      if (exclude.includes(id) || placed.has(id)) continue;
      const prev = prevById.get(id);
      const item = await resolve({ id, season, feed, prev, c });
      if (item) { items.push(item); placed.add(id); }
    }

    collections[c.slug] = items;
    listsOk[c.slug] = allListsOk;
  }

  // Videos that were on the site but were not found in any playlist this run.
  // Checked after all collections, so a video moved between series is not lost.
  for (const prev of prevById.values()) {
    if (placed.has(prev.id) || dropped.has(prev.id) || exclude.includes(prev.id) || !collections[prev.series]) continue;
    const name = COLLECTIONS.find((c) => c.slug === prev.series).name;
    if (listsOk[prev.series]) { report.removed.push(`${prev.id} ${prev.title} (no longer in ${name} playlists)`); continue; }
    collections[prev.series].push(prev); placed.add(prev.id); report.kept.push(prev.id);
  }
  for (const c of COLLECTIONS) collections[c.slug] = sortItems(collections[c.slug], c.sort, prevOrder);

  if (playlistsOk === 0) throw new SyncAbort(`none of the ${playlistsTotal} playlists could be read from YouTube (pages or feeds); existing data left unchanged`);

  async function resolve({ id, season, feed, prev, c }) {
    let d = null;
    try { d = await fetchVideo(id); } catch (e) { log(`  watch page ${id}: ${e.message}`); }
    const detailsOk = d && d.status === 'OK' && d.channelId === CHANNEL.id;
    if (d && d.channelId && d.channelId !== CHANNEL.id) { dropped.add(id); report.skipped.push(`${id} (not on ${CHANNEL.name})`); return null; }

    if (!detailsOk) {
      const avail = await checkAvailable(id).catch(() => 'unknown');
      if (avail === 'gone') {
        dropped.add(id);
        if (prev) report.removed.push(`${id} ${prev.title} (private or deleted on YouTube)`);
        else report.skipped.push(`${id} (private or deleted)`);
        return null;
      }
      if (prev) { // keep what we had; only the collection/season may have moved
        if (prev.series !== c.slug) report.updated.push(`${id} moved to ${c.name}`);
        return { ...prev, series: c.slug, season };
      }
      // YouTube answered and said the video cannot be played (e.g. blocked by a
      // copyright claim). oEmbed and the RSS feed still list such videos, so
      // never add a new one on their word.
      if (d && ['UNPLAYABLE', 'ERROR'].includes(d.status)) {
        report.skipped.push(`${id} (cannot be played on YouTube${d.reason ? `: ${d.reason}` : ''})`);
        return null;
      }
      // A new video, but the watch page was blocked: use the feed entry if we have one.
      if (feed && feed.channelId === CHANNEL.id && avail === 'ok') {
        d = { youtubeTitle: feed.title, description: feed.description, publishDate: feed.published, seconds: null, embeddable: true };
      } else {
        warn(`new video ${id} found in ${c.name} but its details could not be read; will retry next run`);
        return null;
      }
    }

    const thumbnail = (await getThumbnail(id).catch(() => null)) ?? prev?.thumbnail ?? null;
    const item = {
      id,
      title: displayTitle(d.youtubeTitle, c.slug),
      youtubeTitle: d.youtubeTitle,
      description: summary(d.description),
      series: c.slug,
      season,
      episode: c.sort === 'episode' ? episodeFromDescription(d.description) : null,
      publishDate: d.publishDate ?? prev?.publishDate ?? null,
      seconds: d.seconds ?? prev?.seconds ?? null,
      embeddable: d.embeddable ?? prev?.embeddable ?? true,
      thumbnail,
      url: `https://www.youtube.com/watch?v=${id}`,
    };
    if (!prev) report.added.push(`${id} ${item.title} (${c.name})`);
    else if (JSON.stringify(prev) !== JSON.stringify(item)) report.updated.push(`${id} ${item.title}`);
    return item;
  }

  if (report.removed.length > maxRemovals) {
    throw new SyncAbort(`${report.removed.length} videos would be removed in one run (limit ${maxRemovals}); refusing to write. ` +
      `If this is intended, run the workflow manually with "allow_removals" ticked.\n  ${report.removed.join('\n  ')}`);
  }
  for (const c of COLLECTIONS) {
    if (!collections[c.slug].length && previous?.collections?.[c.slug]?.length) {
      throw new SyncAbort(`${c.name} would become empty; refusing to write`);
    }
  }

  const data = { channel: CHANNEL, fetchedAt: previous?.fetchedAt ?? null, collections };
  validate(data, config);
  const changed = JSON.stringify(previous?.collections ?? null) !== JSON.stringify(collections);
  return { data, changed, report, warnings };
}

// Structural checks on tv-data.json. Throws on the first problem.
export function validate(data, { CHANNEL, COLLECTIONS }, fileExists = () => true) {
  const problems = [];
  if (data?.channel?.id !== CHANNEL.id) problems.push('channel id does not match');
  const seen = new Set();
  for (const c of COLLECTIONS) {
    const vs = data?.collections?.[c.slug];
    if (!Array.isArray(vs)) { problems.push(`missing collection ${c.slug}`); continue; }
    for (const v of vs) {
      const where = `${c.slug}/${v?.id}`;
      if (!ID_RE.test(v?.id ?? '')) problems.push(`${where}: invalid video id`);
      if (seen.has(v.id)) problems.push(`${where}: duplicate`);
      seen.add(v.id);
      if (v.series !== c.slug) problems.push(`${where}: wrong series`);
      if (!v.title?.trim()) problems.push(`${where}: empty title`);
      if (v.url !== `https://www.youtube.com/watch?v=${v.id}`) problems.push(`${where}: url does not match id`);
      if (v.thumbnail && !fileExists(`originals/${v.thumbnail.file}`)) problems.push(`${where}: thumbnail file missing`);
    }
  }
  for (const slug of Object.keys(data?.collections ?? {})) if (!COLLECTIONS.some((c) => c.slug === slug)) problems.push(`unknown collection ${slug}`);
  if (problems.length) throw new SyncAbort(`tv-data.json failed validation:\n  ${problems.join('\n  ')}`);
  return true;
}

// Minimal parser for YouTube's playlist RSS feed.
export function parseFeed(xml) {
  const dec = (s) => (s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
  const tag = (block, name) => dec(block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1]).trim();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, b]) => ({
    id: tag(b, 'yt:videoId'),
    channelId: tag(b, 'yt:channelId'),
    title: tag(b, 'title'),
    published: tag(b, 'published').slice(0, 10) || null,
    description: tag(b, 'media:description'),
  }));
}
