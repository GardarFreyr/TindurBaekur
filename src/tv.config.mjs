// TindurTV – which videos appear on the site.
//
// Source of truth is Helgi's own YouTube channel, TindurTV
// (https://www.youtube.com/@TindurTV, channel id below). Each collection is
// filled from Helgi's playlists by `npm run tv:update`, which writes
// src/tv-data.json and downloads the thumbnails into originals/tv/.
// Nothing is typed in by hand: titles, descriptions and dates come from YouTube.
//
// To add a video: put it in the matching playlist on YouTube, then run
// `npm run tv:update` and `npm run build`. To hide one, add its id to `exclude`.

export const CHANNEL = {
  id: 'UC0day7iA-LGriGhZb3hnxPg',
  name: 'TindurTV',
  url: 'https://www.youtube.com/@TindurTV',
};

export const COLLECTIONS = [
  {
    slug: 'blik-ur-bernsku',
    name: 'Blik úr bernsku',
    // Season = Helgi's playlist number (BLIK ÚR BERNSKU 1, 2, 3).
    playlists: [
      { id: 'PLAFNLI-UfXUE5zD1U6ouYv5X2x-oDFQa8', season: 1 },
      { id: 'PLAFNLI-UfXUFcDjPPEF2p1WWxUg1-R_o3', season: 2 },
      { id: 'PLAFNLI-UfXUErJkV579jGf4Oh6tGQlDxZ', season: 3 },
    ],
    sort: 'season-oldest', // by season, then oldest first within each season
    lede: 'Þekktir Íslendingar rifja upp bernskuna, oft á sjálfum æskuslóðunum.',
  },
  {
    slug: 'sorgin-gleymir-engum',
    name: 'Sorgin gleymir engum',
    playlists: [{ id: 'PLAFNLI-UfXUHctnUjnLLZAp7FnIQ4vAJQ' }],
    sort: 'episode', // episode number is read from the YouTube description ("1. þáttur")
    lede: 'Heimildarþáttaröð um missi og sorg.',
  },
  {
    slug: 'stakir-thaettir',
    name: 'Stakir þættir',
    playlists: [
      { id: 'PLAFNLI-UfXUFKfcNxvyosW2kGmG0qIm7P' }, // STAKIR ÞÆTTIR 2026
      { id: 'PLAFNLI-UfXUHJd6v-qui6GrAK473AR0ar' }, // STAKIR ÞÆTTIR
    ],
    sort: 'newest',
    lede: 'Sjálfstæðir þættir og frásagnir af TindurTV.',
  },
];

// Video ids to leave off the site even if they are in a playlist.
export const exclude = [];

// Display titles: the YouTube title with the series name trimmed off, since
// the page already says which series it is. The original is kept as `youtubeTitle`.
export function displayTitle(t, collection) {
  let s = t.trim();
  if (collection === 'blik-ur-bernsku') {
    s = s
      .replace(/^Blik úr bernsku \d+\s*[-–]\s*/i, '')
      .replace(/\s*\((?:Blik[^)]*)\)\s*$/i, '')
      .replace(/\s*[-–]\s*\((?:Blik[^)]*)\)\s*$/i, '')
      .replace(/\s*[-–]\s*Blik úr bernsku\b/i, '');
  }
  if (collection === 'sorgin-gleymir-engum') s = s.replace(/^Sorgin gleymir engum\s*[-–]\s*/i, '');
  return s.replace(/\s*[-–]\s*$/, '').replace(/\.$/, '').replace(/\s{2,}/g, ' ').trim();
}
