// Tests for the TindurTV sync rules. Run with `npm test`.
// Everything here uses fake fetchers built from the real src/tv-data.json:
// nothing is fetched from YouTube and nothing is published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as config from '../src/tv.config.mjs';
import { sync, validate, parseFeed, SyncAbort } from './tv-sync-lib.mjs';

const real = JSON.parse(readFileSync(new URL('../src/tv-data.json', import.meta.url), 'utf8'));
const clone = (x) => structuredClone(x);
const allVideos = (d) => Object.values(d.collections).flat();

// A fake YouTube that serves exactly what is in the current data.
function fakeYouTube(data = real) {
  const lists = new Map(); // playlist id -> video ids
  const videos = new Map();
  for (const c of config.COLLECTIONS) {
    const vs = data.collections[c.slug];
    // Seasons map to playlists; collections with several unnumbered playlists are split between them.
    c.playlists.forEach((pl) => lists.set(pl.id, []));
    vs.forEach((v, i) => {
      const pls = c.playlists.filter((pl) => (pl.season ?? null) === (v.season ?? null));
      lists.get(pls[i % pls.length].id).push(v.id);
    });
    for (const v of vs) videos.set(v.id, v);
  }
  const yt = {
    lists, videos, gone: new Set(), failLists: new Set(), failFeeds: new Set(), failVideos: false, calls: { video: 0 },
    fetchPlaylist: async (id) => { if (yt.failLists.has(id) || yt.failLists.has('*')) throw new Error('HTTP 503'); return [...(lists.get(id) ?? [])]; },
    fetchFeed: async (id) => {
      if (yt.failFeeds.has(id) || yt.failFeeds.has('*')) throw new Error('HTTP 503');
      return (lists.get(id) ?? []).map((vid) => { const v = videos.get(vid); return { id: vid, channelId: config.CHANNEL.id, title: v.youtubeTitle, published: v.publishDate, description: v.description }; });
    },
    fetchVideo: async (id) => {
      yt.calls.video++;
      if (yt.failVideos) throw new Error('HTTP 429');
      if (yt.gone.has(id)) return { status: 'ERROR', channelId: null };
      const v = videos.get(id);
      return { youtubeTitle: v.youtubeTitle, description: v.fullDescription ?? v.description, channelId: v.channelId ?? config.CHANNEL.id,
        seconds: v.seconds, publishDate: v.publishDate, status: 'OK', embeddable: v.embeddable };
    },
    checkAvailable: async (id) => (yt.gone.has(id) ? 'gone' : 'ok'),
    getThumbnail: async (id) => videos.get(id)?.thumbnail ?? null,
  };
  return yt;
}
const run = (yt, previous = real, limits) => sync({ config, previous: clone(previous), ...yt, limits });

const NEW = {
  id: 'NEWvideo123', youtubeTitle: 'Sorgin gleymir engum - Nýr viðmælandi', description: 'Hér birtist 3. þáttur í seríunni SORGIN GLEYMIR ENGUM, nýr viðmælandi.',
  publishDate: '2026-11-20', seconds: 3000, embeddable: true, thumbnail: { file: 'tv/NEWvideo123.jpg', width: 1280, height: 720 },
};
const sorginList = config.COLLECTIONS.find((c) => c.slug === 'sorgin-gleymir-engum').playlists[0].id;

test('current data is valid and holds all 43 videos', () => {
  assert.equal(validate(real, config), true);
  assert.equal(allVideos(real).length, 43);
  assert.deepEqual(Object.fromEntries(Object.entries(real.collections).map(([k, v]) => [k, v.length])),
    { 'blik-ur-bernsku': 20, 'sorgin-gleymir-engum': 2, 'stakir-thaettir': 21 });
});

test('a run with no changes on YouTube changes nothing (no commit)', async () => {
  const r = await run(fakeYouTube());
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, real.collections);
  assert.equal(r.data.fetchedAt, real.fetchedAt, 'date is not bumped when nothing changed');
  assert.deepEqual(r.report.added, []);
  assert.deepEqual(r.report.removed, []);
});

test('a new video in a playlist is added once, in the right collection and order', async () => {
  const yt = fakeYouTube();
  yt.videos.set(NEW.id, NEW);
  yt.lists.get(sorginList).push(NEW.id);
  yt.lists.get(sorginList).push(NEW.id); // listed twice
  const r = await run(yt);
  assert.equal(r.changed, true);
  const sorgin = r.data.collections['sorgin-gleymir-engum'];
  assert.deepEqual(sorgin.map((v) => v.episode), [1, 2, 3]);
  assert.equal(sorgin[2].title, 'Nýr viðmælandi');
  assert.equal(allVideos(r.data).filter((v) => v.id === NEW.id).length, 1);
  assert.equal(allVideos(r.data).length, 44);
  // Running again on the result finds nothing new.
  const again = await run(yt, r.data);
  assert.equal(again.changed, false);
  assert.equal(allVideos(again.data).length, 44);
});

test('a video in two collections’ playlists appears only once', async () => {
  const yt = fakeYouTube();
  const blikId = real.collections['blik-ur-bernsku'][0].id;
  yt.lists.get(config.COLLECTIONS[2].playlists[0].id).push(blikId);
  const r = await run(yt);
  assert.equal(allVideos(r.data).filter((v) => v.id === blikId).length, 1);
  assert.equal(r.data.collections['blik-ur-bernsku'][0].id, blikId);
});

test('YouTube completely down: aborts and writes nothing', async () => {
  const yt = fakeYouTube();
  yt.failLists.add('*');
  yt.failFeeds.add('*');
  await assert.rejects(run(yt), SyncAbort);
});

test('playlist pages blocked but feeds work: nothing is lost', async () => {
  const yt = fakeYouTube();
  yt.failLists.add('*');
  yt.failVideos = true; // and watch pages rate-limited
  const r = await run(yt);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, real.collections);
  assert.ok(r.warnings.length > 0);
});

test('one playlist fails: its videos are kept, not removed', async () => {
  const yt = fakeYouTube();
  const stakir = config.COLLECTIONS[2].playlists.map((p) => p.id);
  stakir.forEach((id) => { yt.failLists.add(id); yt.failFeeds.add(id); });
  const r = await run(yt);
  assert.equal(r.data.collections['stakir-thaettir'].length, 21);
  assert.deepEqual(r.report.removed, []);
  assert.equal(r.changed, false);
});

test('watch pages blocked: existing details are kept', async () => {
  const yt = fakeYouTube();
  yt.failVideos = true;
  const r = await run(yt);
  assert.equal(r.changed, false);
  assert.deepEqual(r.data.collections, real.collections);
});

test('new video with blocked watch page is filled from the feed', async () => {
  const yt = fakeYouTube();
  yt.videos.set(NEW.id, NEW);
  yt.lists.get(sorginList).push(NEW.id);
  yt.failLists.add(sorginList);
  yt.failVideos = true;
  const r = await run(yt);
  const added = r.data.collections['sorgin-gleymir-engum'].find((v) => v.id === NEW.id);
  assert.equal(added.title, 'Nýr viðmælandi');
  assert.equal(added.episode, 3);
  assert.equal(r.data.collections['sorgin-gleymir-engum'].length, 3);
});

test('a video taken out of its playlist is removed', async () => {
  const yt = fakeYouTube();
  const id = real.collections['stakir-thaettir'][5].id;
  for (const l of yt.lists.values()) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); }
  const r = await run(yt);
  assert.equal(r.changed, true);
  assert.equal(r.data.collections['stakir-thaettir'].length, 20);
  assert.equal(r.report.removed.length, 1);
});

test('a video made private or deleted is removed', async () => {
  const yt = fakeYouTube();
  const id = real.collections['blik-ur-bernsku'][3].id;
  yt.gone.add(id);
  const r = await run(yt);
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
  assert.equal(allVideos(r.data).length, 42);
});

test('many removals at once are refused unless allowed', async () => {
  const yt = fakeYouTube();
  real.collections['stakir-thaettir'].slice(0, 5).forEach((v) => yt.gone.add(v.id));
  await assert.rejects(run(yt), /5 videos would be removed/);
  const r = await run(yt, real, { maxRemovals: Infinity });
  assert.equal(r.data.collections['stakir-thaettir'].length, 16);
});

test('a collection is never emptied', async () => {
  const yt = fakeYouTube();
  real.collections['sorgin-gleymir-engum'].forEach((v) => yt.gone.add(v.id));
  await assert.rejects(run(yt), /would become empty/);
});

test('videos from another channel and invalid ids are ignored', async () => {
  const yt = fakeYouTube();
  yt.videos.set('OTHERchan12', { ...NEW, id: 'OTHERchan12', channelId: 'UCsomeoneelse000000000' });
  yt.lists.get(sorginList).push('OTHERchan12', 'bad id', '../../etc', '');
  const r = await run(yt);
  assert.equal(r.changed, false);
  assert.ok(r.report.skipped.some((s) => s.startsWith('OTHERchan12')));
});

test('excluded videos stay off the site', async () => {
  const yt = fakeYouTube();
  const id = real.collections['stakir-thaettir'][0].id;
  const r = await sync({ config: { ...config, exclude: [id] }, previous: clone(real), ...yt });
  assert.ok(!allVideos(r.data).some((v) => v.id === id));
});

test('validate catches duplicates, bad ids and bad urls', () => {
  const d = clone(real);
  d.collections['stakir-thaettir'].push(clone(d.collections['blik-ur-bernsku'][0]));
  d.collections['stakir-thaettir'].at(-1).series = 'stakir-thaettir';
  d.collections['stakir-thaettir'][0].url = 'https://example.com/';
  assert.throws(() => validate(d, config), /duplicate/);
  assert.throws(() => validate(d, config), /url does not match id/);
  d.collections['stakir-thaettir'][1].id = 'bad';
  assert.throws(() => validate(d, config), /invalid video id/);
});

test('feed parser reads YouTube RSS entries', () => {
  const xml = `<feed><entry><id>yt:video:abcdefghijk</id><yt:videoId>abcdefghijk</yt:videoId><yt:channelId>${config.CHANNEL.id}</yt:channelId>
    <title>Blik úr bernsku 2 - Jón &amp; Gunna</title><published>2026-11-01T10:00:00+00:00</published>
    <media:group><media:title>x</media:title><media:description>Fyrsta lína.&#10;Önnur &quot;lína&quot;.</media:description></media:group></entry></feed>`;
  assert.deepEqual(parseFeed(xml), [{ id: 'abcdefghijk', channelId: config.CHANNEL.id, title: 'Blik úr bernsku 2 - Jón & Gunna',
    published: '2026-11-01', description: 'Fyrsta lína.\nÖnnur "lína".' }]);
});
