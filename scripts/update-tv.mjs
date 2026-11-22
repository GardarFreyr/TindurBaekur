// Refresh TindurTV data from Helgi's public YouTube playlists.
// No API key and no paid service: it reads the public playlist and watch pages.
//
//   npm run tv:update
//
// Writes src/tv-data.json and saves each thumbnail once to originals/tv/<id>.jpg.
// Only videos that belong to the TindurTV channel and are playable are kept.
import { writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { CHANNEL, COLLECTIONS, exclude, displayTitle } from '../src/tv.config.mjs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const headers = { 'User-Agent': UA, 'Accept-Language': 'en', Cookie: 'CONSENT=YES+cb; SOCS=CAI' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function text(url) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}
function json(html, name) {
  const m = html.match(new RegExp(`var ${name} = (\\{.*?\\});(?:var |</script>)`, 's'));
  return m ? JSON.parse(m[1]) : null;
}
function walk(o, key, out = []) {
  if (Array.isArray(o)) o.forEach((v) => walk(v, key, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) out.push(v); walk(v, key, out); }
  return out;
}

async function playlistIds(id) {
  const d = json(await text(`https://www.youtube.com/playlist?list=${id}`), 'ytInitialData');
  const ids = [];
  for (const v of walk(d, 'lockupViewModel')) if (/^[\w-]{11}$/.test(v.contentId ?? '') && !ids.includes(v.contentId)) ids.push(v.contentId);
  for (const v of walk(d, 'playlistVideoRenderer')) if (!ids.includes(v.videoId)) ids.push(v.videoId);
  return ids;
}

async function video(id) {
  const p = json(await text(`https://www.youtube.com/watch?v=${id}&hl=en`), 'ytInitialPlayerResponse');
  const vd = p?.videoDetails ?? {};
  const mf = p?.microformat?.playerMicroformatRenderer ?? {};
  return {
    id,
    youtubeTitle: vd.title ?? null,
    description: vd.shortDescription ?? '',
    channelId: vd.channelId ?? null,
    seconds: Number(vd.lengthSeconds) || null,
    publishDate: (mf.publishDate ?? '').slice(0, 10) || null,
    status: p?.playabilityStatus?.status ?? 'UNKNOWN',
    embeddable: p?.playabilityStatus?.playableInEmbed ?? false,
  };
}

async function thumbnail(id) {
  const file = `originals/tv/${id}.jpg`;
  if (!existsSync(file)) {
    for (const name of ['maxresdefault', 'sddefault', 'hqdefault']) {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { headers });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      const { width } = await sharp(buf).metadata();
      if (width <= 120) continue; // YouTube's grey "no thumbnail" placeholder
      await writeFile(file, buf);
      break;
    }
  }
  if (!existsSync(file)) return null;
  const { width, height } = await sharp(file).metadata();
  return { file: `tv/${id}.jpg`, width, height };
}

// Episode number only when YouTube's own description states it ("1. þáttur", "2. þátturinn").
const episodeFromDescription = (d) => Number(d.match(/(\d+)\.\s*þ[aá]tt/i)?.[1]) || null;

// Card text: the first paragraph of the YouTube description, without links.
function summary(d) {
  const para = d.split(/\n\s*\n/).map((p) => p.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim()).find((p) => p.length > 20) ?? '';
  return para;
}

await mkdir('originals/tv', { recursive: true });
const out = { channel: CHANNEL, fetchedAt: new Date().toISOString().slice(0, 10), collections: {} };
const skipped = [];

for (const c of COLLECTIONS) {
  const items = [];
  for (const pl of c.playlists) {
    const ids = await playlistIds(pl.id);
    for (const id of ids) {
      if (exclude.includes(id) || items.some((v) => v.id === id)) continue;
      const v = await video(id);
      await sleep(400);
      if (v.channelId !== CHANNEL.id || v.status !== 'OK') { skipped.push(`${id} (${v.status}, channel ${v.channelId})`); continue; }
      const thumb = await thumbnail(id);
      items.push({
        id,
        title: displayTitle(v.youtubeTitle, c.slug),
        youtubeTitle: v.youtubeTitle,
        description: summary(v.description),
        series: c.slug,
        season: pl.season ?? null,
        episode: c.sort === 'episode' ? episodeFromDescription(v.description) : null,
        publishDate: v.publishDate,
        seconds: v.seconds,
        embeddable: v.embeddable,
        thumbnail: thumb,
        url: `https://www.youtube.com/watch?v=${id}`,
      });
    }
  }
  const byDate = (a, b) => (a.publishDate ?? '').localeCompare(b.publishDate ?? '');
  if (c.sort === 'season-oldest') items.sort((a, b) => (a.season ?? 99) - (b.season ?? 99) || byDate(a, b));
  if (c.sort === 'episode') items.sort((a, b) => (a.episode ?? 999) - (b.episode ?? 999) || byDate(a, b));
  if (c.sort === 'newest') items.sort((a, b) => byDate(b, a));
  out.collections[c.slug] = items;
  console.log(`${c.name}: ${items.length} videos`);
}

await writeFile('src/tv-data.json', JSON.stringify(out, null, 1) + '\n');
if (skipped.length) console.log('Skipped (not playable or not on TindurTV):\n  ' + skipped.join('\n  '));
console.log('Wrote src/tv-data.json');
