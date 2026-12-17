// Tests for the TindurTV sync rules. Run with `npm test`.
//
// The sync rules are tested against a generated fixture (a fake YouTube built
// from src/tv.config.mjs), so the tests do not depend on how many videos Helgi
// has published. Every count is relative to the state before the step.
// The real src/tv-data.json is only checked for invariants (valid, ordered,
// round-trips unchanged), never for a number of videos.
// Nothing is fetched from YouTube and nothing is published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as config from '../src/tv.config.mjs';
import { sync, validate, parseFeed, sortItems, SyncAbort } from './tv-sync-lib.mjs';

const MAX_REMOVALS = 3; // the default limit in sync()
const clone = (x) => structuredClone(x);
const allVideos = (d) => Object.values(d.collections).flat();
const total = (d) => allVideos(d).length;
const sizes = (d) => Object.fromEntries(Object.entries(d.collections).map(([k, v]) => [k, v.length]));
const coll = (slug) => config.COLLECTIONS.find((c) => c.slug === slug);
const [BLIK, SORGIN, STAKIR] = ['blik-ur-bernsku', 'sorgin-gleymir-engum', 'stakir-thaettir'].map(coll);
const day = (n) => new Date(Date.UTC(2024, 0, 1) + n * 864e5).toISOString().slice(0, 10);

// ---------- fake YouTube ----------
// A "world" is what YouTube holds: raw video records and the ids in each playlist.
function makeYouTube(world) {
  const { lists, videos } = world;
  const yt = {
    world, gone: new Set(), failLists: new Set(), failFeeds: new Set(), failVideos: false,
    fetchPlaylist: async (id) => { if (yt.failLists.has(id) || yt.failLists.has('*')) throw new Error('HTTP 503'); return [...(lists.get(id) ?? [])]; },
    fetchFeed: async (id) => {
      if (yt.failFeeds.has(id) || yt.failFeeds.has('*')) throw new Error('HTTP 503');
      return (lists.get(id) ?? []).slice(-15).map((vid) => { const v = videos.get(vid); return { id: vid, channelId: v.channelId, title: v.youtubeTitle, published: v.publishDate, description: v.description }; });
    },
    fetchVideo: async (id) => {
      if (yt.failVideos) throw new Error('HTTP 429');
      if (yt.gone.has(id)) return { status: 'ERROR', channelId: null };
      const v = videos.get(id);
      return { youtubeTitle: v.youtubeTitle, description: v.description, channelId: v.channelId, seconds: v.seconds, publishDate: v.publishDate, status: 'OK', embeddable: v.embeddable };
    },
    checkAvailable: async (id) => (yt.gone.has(id) ? 'gone' : 'ok'),
    getThumbnail: async (id) => videos.get(id)?.thumbnail ?? null,
  };
  return yt;
}

// Deterministic fixture: `perPlaylist` videos in every playlist of every collection.
let serial = 0;
function fixtureWorld(perPlaylist = 4) {
  serial = 0;
  const world = { lists: new Map(), videos: new Map() };
  for (const c of config.COLLECTIONS) for (const pl of c.playlists) {
    world.lists.set(pl.id, []);
    for (let k = 0; k < perPlaylist; k++) addVideo(world, c, pl);
  }
  return world;
}
// Adds one new video to a playlist on the fake YouTube and returns its id.
function addVideo(world, c, pl = c.playlists[0], extra = {}) {
  const n = ++serial;
  const id = `Fx${String(n).padStart(9, '0')}`;
  const inColl = c.playlists.flatMap((p) => world.lists.get(p.id) ?? []);
  const ep = inColl.length + 1;
  const v = c.sort === 'episode'
    ? { youtubeTitle: `${c.name} - Viðmælandi ${ep}`, description: `Hér birtist ${ep}. þáttur í seríunni ${c.name.toUpperCase()}.\n\nNánar á TindurTV.` }
    : { youtubeTitle: `${c.name}${pl.season ? ` ${pl.season}` : ''} - Gestur ${n}`, description: `Frásögn númer ${n} á TindurTV, með gesti þáttarins.\n\nhttps://example.com` };
  world.videos.set(id, {
    ...v, channelId: config.CHANNEL.id, publishDate: day(n), seconds: 600 + n, embeddable: true,
    thumbnail: { file: `tv/${id}.jpg`, width: 1280, height: 720 }, ...extra,
  });
  world.lists.get(pl.id).push(id);
  return id;
}
function takeOutOfPlaylists(world, id) {
  for (const l of world.lists.values()) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); }
}

const run = (yt, previous, limits) => sync({ config, previous: clone(previous), ...yt, limits });
// The site's data as it would be after a first sync of the fixture.
async function baseline(perPlaylist) {
  const yt = makeYouTube(fixtureWorld(perPlaylist));
  const { data } = await run(yt, null);
  return { yt, data };
}

// Ordering rules: Blik by season then oldest first, Sorgin by episode, Stakir newest first.
function assertOrdered(data) {
  for (const c of config.COLLECTIONS) {
    const vs = data.collections[c.slug];
    for (let i = 1; i < vs.length; i++) {
      const [a, b] = [vs[i - 1], vs[i]];
      const msg = `${c.slug}: ${a.id} before ${b.id}`;
      if (c.sort === 'season-oldest') assert.ok((a.season ?? 99) < (b.season ?? 99) || ((a.season ?? 99) === (b.season ?? 99) && (a.publishDate ?? '') <= (b.publishDate ?? '')), msg);
      if (c.sort === 'episode') assert.ok((a.episode ?? 999) < (b.episode ?? 999) || ((a.episode ?? 999) === (b.episode ?? 999) && (a.publishDate ?? '') <= (b.publishDate ?? '')), msg);
      if (c.sort === 'newest') assert.ok((a.publishDate ?? '') >= (b.publishDate ?? ''), msg);
    }
  }
}
const assertNoDuplicates = (data) => assert.equal(new Set(allVideos(data).map((v) => v.id)).size, total(data));

// ---------- the real data: invariants only, no counts ----------
const real = JSON.parse(readFileSync(new URL('../src/tv-data.json', import.meta.url), 'utf8'));
const repoFile = (p) => existsSync(new URL(`../${p}`, import.meta.url));

test('production data: valid, every collection present and non-empty, thumbnails on disk', () => {
  assert.equal(validate(real, config, repoFile), true);
  for (const c of config.COLLECTIONS) assert.ok(real.collections[c.slug].length > 0, `${c.slug} is empty`);
  for (const v of allVideos(real)) assert.ok(v.thumbnail, `${v.id} has no thumbnail`);
  assertNoDuplicates(real);
});

test('production data: follows the ordering rules', () => assertOrdered(real));

test('production data: a sync against an unchanged YouTube leaves it exactly as it is', async () => {
  // Rebuild YouTube's state from the real data (playlists by season; extra playlists split).
  const world = { lists: new Map(), videos: new Map() };
  for (const c of config.COLLECTIONS) {
    c.playlists.forEach((pl) => world.lists.set(pl.id, []));
    real.collections[c.slug].forEach((v, i) => {
      const pls = c.playlists.filter((pl) => (pl.season ?? null) === (v.season ?? null));
      world.lists.get(pls[i % pls.length].id).push(v.id);
      world.videos.set(v.id, { ...v, channelId: config.CHANNEL.id });
    });
  }
  const before = total(real);
  const r = await run(makeYouTube(world), real);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, real.collections);
  assert.equal(total(r.data), before);
});

// ---------- sync rules on the fixture ----------
test('fixture: a first sync picks up every playlist video once, in order', async () => {
  const { yt, data } = await baseline(4);
  assert.equal(total(data), yt.world.videos.size);
  for (const c of config.COLLECTIONS) assert.equal(data.collections[c.slug].length, 4 * c.playlists.length);
  assert.deepEqual(data.collections[SORGIN.slug].map((v) => v.episode), [1, 2, 3, 4]);
  assertOrdered(data);
  assertNoDuplicates(data);
});

test('no changes on YouTube: nothing changes and the date is not bumped', async () => {
  const { yt, data } = await baseline();
  data.fetchedAt = '2026-01-01';
  const r = await run(yt, data);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data, data);
  assert.deepEqual([r.report.added, r.report.removed, r.report.updated], [[], [], []]);
});

test('a new video is added once, in the right collection and order, and a rerun changes nothing', async () => {
  const { yt, data } = await baseline();
  const before = sizes(data);
  const lastEp = Math.max(...data.collections[SORGIN.slug].map((v) => v.episode));
  const id = addVideo(yt.world, SORGIN);
  yt.world.lists.get(SORGIN.playlists[0].id).push(id); // listed twice in the playlist
  const r = await run(yt, data);
  assert.equal(r.changed, true);
  assert.deepEqual(sizes(r.data), { ...before, [SORGIN.slug]: before[SORGIN.slug] + 1 });
  const sorgin = r.data.collections[SORGIN.slug];
  assert.equal(sorgin.at(-1).id, id);
  assert.equal(sorgin.at(-1).episode, lastEp + 1);
  assert.equal(sorgin.at(-1).title, `Viðmælandi ${lastEp + 1}`);
  assert.deepEqual(r.report.added.length, 1);
  assertNoDuplicates(r.data);
  const again = await run(yt, r.data);
  assert.equal(again.changed, false);
  assert.deepEqual(sizes(again.data), sizes(r.data));
});

test('many future additions and removals over many runs stay consistent', async () => {
  let { yt, data } = await baseline(3);
  const expected = sizes(data);
  // Each step: what Helgi does on YouTube, then one scheduled sync.
  const steps = [
    () => { addVideo(yt.world, BLIK, BLIK.playlists.at(-1)); expected[BLIK.slug]++; },
    () => { addVideo(yt.world, STAKIR); addVideo(yt.world, STAKIR, STAKIR.playlists.at(-1)); expected[STAKIR.slug] += 2; },
    () => { addVideo(yt.world, SORGIN); addVideo(yt.world, BLIK); expected[SORGIN.slug]++; expected[BLIK.slug]++; },
    () => { takeOutOfPlaylists(yt.world, data.collections[STAKIR.slug][0].id); expected[STAKIR.slug]--; },
    () => { yt.gone.add(data.collections[BLIK.slug][1].id); addVideo(yt.world, BLIK, BLIK.playlists[0]); },
    () => {
      for (let i = 0; i < 5; i++) addVideo(yt.world, STAKIR, STAKIR.playlists[i % STAKIR.playlists.length]);
      expected[STAKIR.slug] += 5;
    },
    () => { takeOutOfPlaylists(yt.world, data.collections[SORGIN.slug][0].id); yt.gone.add(data.collections[STAKIR.slug][2].id); expected[SORGIN.slug]--; expected[STAKIR.slug]--; },
    () => { /* a quiet day */ },
  ];
  for (const [i, step] of steps.entries()) {
    const before = total(data);
    step();
    const r = await run(yt, data);
    assert.deepEqual(sizes(r.data), expected, `after step ${i + 1}`);
    assert.equal(total(r.data) - before, r.report.added.length - r.report.removed.length, `step ${i + 1} report`);
    assert.equal(r.changed, i !== steps.length - 1, `step ${i + 1} changed`);
    assertOrdered(r.data);
    assertNoDuplicates(r.data);
    validate(r.data, config);
    data = r.data;
    const rerun = await run(yt, data); // the next scheduled run, with nothing new
    assert.equal(rerun.changed, false, `rerun after step ${i + 1}`);
  }
  // Sorgin episodes keep counting from the descriptions, without gaps from the new ones.
  const eps = data.collections[SORGIN.slug].map((v) => v.episode);
  assert.deepEqual(eps, [...eps].sort((a, b) => a - b));
});

test('a video in two collections’ playlists appears only once (in the first collection)', async () => {
  const { yt, data } = await baseline();
  const blikId = data.collections[BLIK.slug][0].id;
  yt.world.lists.get(STAKIR.playlists[0].id).push(blikId);
  const r = await run(yt, data);
  assert.equal(allVideos(r.data).filter((v) => v.id === blikId).length, 1);
  assert.ok(r.data.collections[BLIK.slug].some((v) => v.id === blikId));
  assert.equal(r.changed, false);
});

test('YouTube completely down: aborts and writes nothing', async () => {
  const { yt, data } = await baseline();
  yt.failLists.add('*');
  yt.failFeeds.add('*');
  await assert.rejects(run(yt, data), SyncAbort);
});

test('playlist pages and watch pages blocked, feeds work: nothing is lost', async () => {
  const { yt, data } = await baseline();
  yt.failLists.add('*');
  yt.failVideos = true;
  const r = await run(yt, data);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, data.collections);
  assert.ok(r.warnings.length > 0);
});

test('one collection’s playlists fail: its videos are kept, even ones out of the feed', async () => {
  const { yt, data } = await baseline();
  const before = sizes(data);
  takeOutOfPlaylists(yt.world, data.collections[STAKIR.slug][0].id); // would be a removal if readable
  for (const pl of STAKIR.playlists) { yt.failLists.add(pl.id); yt.failFeeds.add(pl.id); }
  const r = await run(yt, data);
  assert.deepEqual(sizes(r.data), before);
  assert.deepEqual(r.report.removed, []);
  assert.equal(r.changed, false);
});

test('watch pages blocked: existing details are kept', async () => {
  const { yt, data } = await baseline();
  yt.failVideos = true;
  const r = await run(yt, data);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, data.collections);
});

test('new video while playlist page and watch page are blocked: filled from the feed', async () => {
  const { yt, data } = await baseline();
  const before = sizes(data);
  const id = addVideo(yt.world, SORGIN);
  yt.failLists.add(SORGIN.playlists[0].id);
  yt.failVideos = true;
  const r = await run(yt, data);
  const added = r.data.collections[SORGIN.slug].find((v) => v.id === id);
  assert.ok(added);
  assert.equal(added.episode, before[SORGIN.slug] + 1);
  assert.equal(added.seconds, null); // the feed has no duration
  assert.deepEqual(sizes(r.data), { ...before, [SORGIN.slug]: before[SORGIN.slug] + 1 });
});

test('a new video YouTube says cannot be played is not added, even when the feed lists it', async () => {
  // Real case (Dec 2026): a Blik video blocked by a copyright claim. The playlist
  // page hides it, but the RSS feed and oEmbed still list it.
  const { yt, data } = await baseline();
  const before = sizes(data);
  const id = addVideo(yt.world, BLIK, BLIK.playlists[0]);
  const realFetch = yt.fetchVideo;
  yt.fetchVideo = async (vid) => (vid === id ? { status: 'UNPLAYABLE', reason: 'Video unavailable', channelId: config.CHANNEL.id } : realFetch(vid));
  yt.failLists.add(BLIK.playlists[0].id); // playlist page fails, so the feed is used
  const r = await run(yt, data);
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
  assert.deepEqual(sizes(r.data), before);
  assert.equal(r.changed, false);
  assert.ok(r.report.skipped.some((s) => s.startsWith(id) && s.includes('cannot be played')));
});

test('new video whose details cannot be read at all is left for the next run', async () => {
  const { yt, data } = await baseline();
  const id = addVideo(yt.world, STAKIR);
  yt.failVideos = true;
  yt.failFeeds.add('*');
  const r = await run(yt, data);
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
  assert.equal(r.changed, false);
  assert.ok(r.warnings.some((w) => w.includes(id)));
  yt.failVideos = false;
  const next = await run(yt, data);
  assert.ok(next.data.collections[STAKIR.slug].some((v) => v.id === id));
});

test('time budget runs out partway through a run: nothing lost, nothing removed', async () => {
  // After the first playlist page every fetch fails, as when tv-http's time budget is used up.
  const { yt, data } = await baseline();
  const before = sizes(data);
  const early = addVideo(yt.world, BLIK, BLIK.playlists[0]);
  for (const c of config.COLLECTIONS) takeOutOfPlaylists(yt.world, data.collections[c.slug].at(-1).id); // removals that must wait
  let calls = 0;
  const limit = (f) => async (...a) => { if (++calls > 1) throw new Error('time budget used up'); return f(...a); };
  const r = await sync({ config, previous: clone(data), ...yt,
    fetchPlaylist: limit(yt.fetchPlaylist), fetchFeed: limit(yt.fetchFeed), fetchVideo: limit(yt.fetchVideo), checkAvailable: limit(yt.checkAvailable) });
  for (const v of allVideos(data)) assert.ok(allVideos(r.data).some((x) => x.id === v.id), `${v.id} lost`);
  assert.deepEqual(r.report.removed, []);
  assert.deepEqual(sizes(r.data), before);
  assert.equal(r.changed, false);
  assert.ok(r.warnings.some((w) => w.includes(early)), 'the new video is noted for the next run');
  assertNoDuplicates(r.data);
  validate(r.data, config);
  // The next run, with time to spare, catches up.
  const next = await run(yt, r.data);
  assert.ok(next.data.collections[BLIK.slug].some((v) => v.id === early));
  assert.equal(total(next.data), total(data) + 1 - config.COLLECTIONS.length);
});

test('a video taken out of its playlist is removed', async () => {
  const { yt, data } = await baseline();
  const before = sizes(data);
  const id = data.collections[STAKIR.slug][1].id;
  takeOutOfPlaylists(yt.world, id);
  const r = await run(yt, data);
  assert.equal(r.changed, true);
  assert.deepEqual(sizes(r.data), { ...before, [STAKIR.slug]: before[STAKIR.slug] - 1 });
  assert.equal(r.report.removed.length, 1);
});

test('a video made private or deleted is removed', async () => {
  const { yt, data } = await baseline();
  const before = total(data);
  const id = data.collections[BLIK.slug][2].id;
  yt.gone.add(id);
  const r = await run(yt, data);
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
  assert.equal(total(r.data), before - 1);
});

test(`up to ${MAX_REMOVALS} removals pass; more at once are refused unless allowed`, async () => {
  const { yt, data } = await baseline(5);
  const victims = data.collections[STAKIR.slug].slice(0, MAX_REMOVALS + 2).map((v) => v.id);
  victims.slice(0, MAX_REMOVALS).forEach((id) => yt.gone.add(id));
  const ok = await run(yt, data);
  assert.equal(total(ok.data), total(data) - MAX_REMOVALS);
  victims.forEach((id) => yt.gone.add(id));
  await assert.rejects(run(yt, data), new RegExp(`${victims.length} videos would be removed`));
  const allowed = await run(yt, data, { maxRemovals: Infinity });
  assert.equal(allowed.data.collections[STAKIR.slug].length, data.collections[STAKIR.slug].length - victims.length);
});

test('a collection is never emptied, even when removals are allowed', async () => {
  const { yt, data } = await baseline();
  data.collections[SORGIN.slug].forEach((v) => yt.gone.add(v.id));
  await assert.rejects(run(yt, data, { maxRemovals: Infinity }), /would become empty/);
});

test('videos from another channel and invalid ids are ignored', async () => {
  const { yt, data } = await baseline();
  const other = addVideo(yt.world, SORGIN, SORGIN.playlists[0], { channelId: 'UCsomeoneelse000000000' });
  yt.world.lists.get(SORGIN.playlists[0].id).push('bad id', '../../etc', '', 'x'.repeat(12));
  const r = await run(yt, data);
  assert.equal(r.changed, false);
  assert.ok(r.report.skipped.some((s) => s.startsWith(other)));
});

test('excluded videos stay off the site', async () => {
  const { yt, data } = await baseline();
  const id = data.collections[STAKIR.slug][0].id;
  const r = await sync({ config: { ...config, exclude: [id] }, previous: clone(data), ...yt });
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
  assert.equal(total(r.data), total(data) - 1);
});

test('validate catches duplicates, bad ids, bad urls and missing thumbnails', async () => {
  const { data } = await baseline();
  const d = clone(data);
  const dup = clone(d.collections[BLIK.slug][0]);
  d.collections[STAKIR.slug].push({ ...dup, series: STAKIR.slug });
  assert.throws(() => validate(d, config), /duplicate/);
  d.collections[STAKIR.slug][0].url = 'https://example.com/';
  assert.throws(() => validate(d, config), /url does not match id/);
  d.collections[STAKIR.slug][1].id = 'bad';
  assert.throws(() => validate(d, config), /invalid video id/);
  assert.throws(() => validate(data, config, () => false), /thumbnail file missing/);
});

test('sortItems keeps the previous order for ties', () => {
  const items = ['b', 'a', 'c'].map((x) => ({ id: x.repeat(11), publishDate: '2026-01-01' }));
  const prev = new Map([['c'.repeat(11), 0], ['a'.repeat(11), 1]]);
  assert.deepEqual(sortItems(items, 'newest', prev).map((v) => v.id[0]), ['c', 'a', 'b']);
});

test('feed parser reads YouTube RSS entries', () => {
  const xml = `<feed><entry><id>yt:video:abcdefghijk</id><yt:videoId>abcdefghijk</yt:videoId><yt:channelId>${config.CHANNEL.id}</yt:channelId>
    <title>Blik úr bernsku 2 - Jón &amp; Gunna</title><published>2026-11-01T10:00:00+00:00</published>
    <media:group><media:title>x</media:title><media:description>Fyrsta lína.&#10;Önnur &quot;lína&quot;.</media:description></media:group></entry></feed>`;
  assert.deepEqual(parseFeed(xml), [{ id: 'abcdefghijk', channelId: config.CHANNEL.id, title: 'Blik úr bernsku 2 - Jón & Gunna',
    published: '2026-11-01', description: 'Fyrsta lína.\nÖnnur "lína".' }]);
});
