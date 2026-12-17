// Refresh TindurTV data from Helgi's public YouTube playlists.
// No API key and no paid service: it reads the public playlist pages, the
// playlist RSS feeds and the watch pages.
//
//   npm run tv:update
//
// Runs automatically every day from GitHub Actions (.github/workflows/tv-sync.yml).
// Writes src/tv-data.json only when the videos actually changed, and saves each
// new thumbnail once to originals/tv/<id>.jpg. The rules for what is kept,
// added and removed are in scripts/tv-sync-lib.mjs.
//
// Exit codes: 0 = done (changed or not), 1 = aborted, nothing written.
// Env: TV_ALLOW_REMOVALS=1 lifts the "max 3 removals per run" safeguard.
import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import * as config from '../src/tv.config.mjs';
import { sync, parseFeed, SyncAbort, validate } from './tv-sync-lib.mjs';

const DATA = 'src/tv-data.json';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const headers = { 'User-Agent': UA, 'Accept-Language': 'en', Cookie: 'CONSENT=YES+cb; SOCS=CAI' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gh = !!process.env.GITHUB_ACTIONS;

// fetch with a timeout, retries and backoff on network errors, 429 and 5xx.
async function get(url, { attempts = 4, okStatuses = [] } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(1500 * 2 ** (i - 1) + Math.random() * 500);
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (r.ok || okStatuses.includes(r.status)) return r;
      last = new Error(`HTTP ${r.status}`);
      if (r.status === 429) await sleep(Number(r.headers.get('retry-after')) * 1000 || 10000);
      else if (r.status < 500) break; // 4xx other than 429 will not get better
    } catch (e) { last = e; }
  }
  throw last;
}
const text = async (url) => (await get(url)).text();

function json(html, name) {
  const m = html.match(new RegExp(`var ${name} = (\\{.*?\\});(?:var |</script>)`, 's'));
  return m ? JSON.parse(m[1]) : null;
}
function walk(o, key, out = []) {
  if (Array.isArray(o)) o.forEach((v) => walk(v, key, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) out.push(v); walk(v, key, out); }
  return out;
}

async function fetchPlaylist(id) {
  const d = json(await text(`https://www.youtube.com/playlist?list=${id}`), 'ytInitialData');
  if (!d) throw new Error('playlist page had no data (consent or bot check page?)');
  const ids = [];
  for (const v of walk(d, 'lockupViewModel')) if (/^[\w-]{11}$/.test(v.contentId ?? '') && !ids.includes(v.contentId)) ids.push(v.contentId);
  for (const v of walk(d, 'playlistVideoRenderer')) if (v.videoId && !ids.includes(v.videoId)) ids.push(v.videoId);
  await sleep(500);
  return ids;
}

async function fetchFeed(id) {
  const entries = parseFeed(await text(`https://www.youtube.com/feeds/videos.xml?playlist_id=${id}`));
  if (!entries.length) throw new Error('feed was empty');
  return entries;
}

async function fetchVideo(id) {
  const p = json(await text(`https://www.youtube.com/watch?v=${id}&hl=en`), 'ytInitialPlayerResponse');
  await sleep(400);
  if (!p) throw new Error('watch page had no player data');
  const vd = p.videoDetails ?? {};
  const mf = p.microformat?.playerMicroformatRenderer ?? {};
  return {
    youtubeTitle: vd.title ?? null,
    description: vd.shortDescription ?? '',
    channelId: vd.channelId ?? null,
    seconds: Number(vd.lengthSeconds) || null,
    publishDate: (mf.publishDate ?? '').slice(0, 10) || null,
    status: p.playabilityStatus?.status ?? 'UNKNOWN',
    embeddable: p.playabilityStatus?.playableInEmbed ?? null,
    reason: p.playabilityStatus?.reason ?? null,
  };
}

// oEmbed: 200 = public, 404 = deleted, 401/403 = private (or embedding off).
async function checkAvailable(id) {
  const r = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`, { okStatuses: [401, 403, 404] });
  if (r.ok) return 'ok';
  return 'gone';
}

async function getThumbnail(id) {
  const file = `originals/tv/${id}.jpg`;
  if (!existsSync(file)) {
    for (const name of ['maxresdefault', 'sddefault', 'hqdefault']) {
      const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { headers, signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!r?.ok) continue;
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

async function stepSummary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

await mkdir('originals/tv', { recursive: true });
const previous = existsSync(DATA) ? JSON.parse(await readFile(DATA, 'utf8')) : null;
if (previous) validate(previous, config, existsSync);

try {
  const { data, changed, report, warnings } = await sync({
    config, previous, fetchPlaylist, fetchFeed, fetchVideo, checkAvailable, getThumbnail,
    limits: { maxRemovals: process.env.TV_ALLOW_REMOVALS === '1' ? Infinity : 3 },
    log: (m) => console.log(m),
  });
  validate(data, config, existsSync);

  const counts = config.COLLECTIONS.map((c) => `${c.name}: ${data.collections[c.slug].length}`).join(', ');
  const list = (title, xs) => (xs.length ? [`**${title} (${xs.length})**`, ...xs.map((x) => `- ${x}`), ''] : []);
  console.log(counts);
  for (const [k, xs] of Object.entries(report)) if (xs.length) console.log(`${k}: ${xs.length}\n  ${xs.join('\n  ')}`);
  for (const w of warnings) if (gh) console.log(`::warning::${w}`);
  if (gh) console.log(`::notice title=TindurTV sync::${changed ? `Videos changed (${report.added.length} added, ${report.removed.length} removed, ${report.updated.length} updated). ` : 'No changes. '}${counts}`);

  if (changed) {
    data.fetchedAt = new Date().toISOString().slice(0, 10);
    await writeFile(DATA, JSON.stringify(data, null, 1) + '\n');
    console.log(`Wrote ${DATA}`);
    // Commit message for the GitHub Actions workflow.
    if (process.env.TV_COMMIT_MSG_FILE) {
      const n = (k) => report[k].length;
      const head = `TindurTV: ${[n('added') && `${n('added')} added`, n('removed') && `${n('removed')} removed`, n('updated') && `${n('updated')} updated`].filter(Boolean).join(', ') || 'data refreshed'}`;
      await writeFile(process.env.TV_COMMIT_MSG_FILE, [head, '', counts, '', ...report.added.map((x) => `+ ${x}`), ...report.removed.map((x) => `- ${x}`), ...report.updated.map((x) => `~ ${x}`)].join('\n') + '\n');
    }
  } else {
    console.log('No changes to the videos; nothing written.');
  }
  await stepSummary([
    `### TindurTV sync: ${changed ? 'videos changed' : 'no changes'}`, '', counts, '',
    ...list('Added', report.added), ...list('Removed', report.removed), ...list('Updated', report.updated),
    ...list('Kept from last run (YouTube did not answer)', report.kept), ...list('Skipped', report.skipped),
    ...list('Warnings', warnings),
  ]);
} catch (e) {
  if (!(e instanceof SyncAbort)) throw e;
  console.error(gh ? `::error::${e.message.split('\n')[0]}` : '', `\n${e.message}`);
  await stepSummary(['### TindurTV sync aborted', '', '```', e.message, '```', '', 'The website was not changed.']);
  process.exit(1);
}
