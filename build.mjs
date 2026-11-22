// Static build: makes image derivatives, copies fonts, renders dist/index.html.
// Originals in /originals are only read, never written.
import sharp from 'sharp';
import { mkdir, copyFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { images } from './src/data.mjs';
import { renderHome, renderBook, books, PUBLIC, SITE_URL } from './src/page.mjs';
import { collections, renderTvHome, renderTvCollection, tvPaths } from './src/tv.mjs';
import { tv } from './src/data.mjs';

const DIST = 'dist';
const FONTS = [
  ['@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2', 'fraunces.woff2'],
  ['@fontsource-variable/fraunces/files/fraunces-latin-opsz-italic.woff2', 'fraunces-italic.woff2'],
  ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2'],
];

await rm(DIST, { recursive: true, force: true });
await mkdir(`${DIST}/img`, { recursive: true });
await mkdir(`${DIST}/fonts`, { recursive: true });

for (const [from, to] of FONTS) await copyFile(`node_modules/${from}`, `${DIST}/fonts/${to}`);

const cache = '.cache/img';
await mkdir(cache, { recursive: true });

for (const [key, img] of Object.entries(images)) {
  const input = `originals/${img.file}`;
  for (const w of img.widths) {
    const width = Math.min(w, img.width);
    for (const fmt of ['webp', img.fallback]) {
      const name = `${key}-${w}.${fmt}`;
      const cached = `${cache}/${name}`;
      if (!existsSync(cached)) {
        let p = img.crop
          ? sharp(input).resize({ width, height: Math.round(width * img.height / img.width), fit: 'cover' })
          : sharp(input).resize({ width, withoutEnlargement: true });
        if (fmt === 'webp') p = p.webp({ quality: 84, alphaQuality: 100 });
        if (fmt === 'jpg') p = p.flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true });
        if (fmt === 'png') p = p.png({ compressionLevel: 9 });
        await p.toFile(cached);
      }
      await copyFile(cached, `${DIST}/img/${name}`);
    }
  }
}

for (const f of ['styles.css', 'main.js']) await copyFile(`src/${f}`, `${DIST}/${f}`);
if (PUBLIC) {
  await writeFile(`${DIST}/robots.txt`, `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  const urls = ['/', ...books.map((b) => `/baekur/${b.slug}/`), ...tvPaths];
  await writeFile(`${DIST}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE_URL}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
} else {
  // Not approved for launch yet: keep search engines out (meta tag, header, robots.txt).
  await writeFile(`${DIST}/robots.txt`, 'User-agent: *\nDisallow: /\n');
  await writeFile(`${DIST}/_headers`, '/*\n  X-Robots-Tag: noindex, nofollow\n');
}
await writeFile(`${DIST}/index.html`, renderHome());
for (const b of books) {
  await mkdir(`${DIST}/baekur/${b.slug}`, { recursive: true });
  await writeFile(`${DIST}/baekur/${b.slug}/index.html`, renderBook(b));
}
await mkdir(`${DIST}/tv`, { recursive: true });
await writeFile(`${DIST}/tv/index.html`, renderTvHome());
for (const c of collections) {
  await mkdir(`${DIST}/tv/${c.slug}`, { recursive: true });
  await writeFile(`${DIST}/tv/${c.slug}/index.html`, renderTvCollection(c));
}
// Which commit is live (Netlify sets COMMIT_REF) and how fresh the TindurTV data is.
await writeFile(`${DIST}/build.json`, JSON.stringify({
  commit: process.env.COMMIT_REF ?? null,
  builtAt: new Date().toISOString(),
  tvUpdated: tv.fetchedAt,
  tvVideos: collections.reduce((n, c) => n + c.videos.length, 0),
}, null, 1) + '\n');
console.log(`${books.length} book pages`);
console.log(`${tvPaths.length} TindurTV pages (${collections.map((c) => `${c.name}: ${c.videos.length}`).join(', ')})`);
console.log(`Built dist/ (${PUBLIC ? 'PUBLIC: indexable' : 'not public: noindex'})`);
