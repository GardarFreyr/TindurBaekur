// TindurTV pages: /tv/ and /tv/<collection>/, plus the homepage teaser.
// Data comes only from src/tv-data.json (see src/tv.config.mjs).
import { tv } from './data.mjs';
import { COLLECTIONS, CHANNEL } from './tv.config.mjs';
import { esc, picture, layout } from './page.mjs';

export const collections = COLLECTIONS.map((c) => ({ ...c, videos: tv.collections[c.slug] ?? [] }));
const tvUrl = (c) => (c ? `/tv/${c.slug}/` : '/tv/');
export const tvPaths = ['/tv/', ...collections.map(tvUrl)];

const MONTHS = ['janúar', 'febrúar', 'mars', 'apríl', 'maí', 'júní', 'júlí', 'ágúst', 'september', 'október', 'nóvember', 'desember'];
const date = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${d}. ${MONTHS[m - 1]} ${y}`; };
const duration = (s) => { if (!s) return ''; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} klst. ${m} mín.` : `${Math.max(m, 1)} mín.`; };
const plural = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'þáttur' : 'þættir'}`;

const thumb = (v, sizes, eager = false) =>
  v.thumbnail ? picture(`tv-${v.id}`, { sizes, alt: '', eager }) : '<div class="tv-thumb__empty" aria-hidden="true"></div>';
const playIcon = '<span class="tv-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span>';
const label = (v) => [v.episode && `${v.episode}. þáttur`, date(v.publishDate), duration(v.seconds)].filter(Boolean).join(' · ');

// One episode card. Without JS it is a plain link to YouTube; with JS it plays in the page's player.
function card(v, { sizes = '(min-width: 1100px) 400px, (min-width: 700px) 45vw, 100vw', showSeries = false } = {}) {
  const c = collections.find((x) => x.slug === v.series);
  return `<li class="tv-card">
      <a class="tv-card__link" href="${v.url}" data-video="${v.id}"${v.embeddable ? '' : ' data-external'} target="_blank" rel="noopener">
        <div class="tv-thumb">${thumb(v, sizes)}${playIcon}</div>
        <div class="tv-card__meta">
          ${showSeries ? `<p class="tv-card__series">${esc(c.name)}</p>` : ''}
          <h3 class="tv-card__title">${esc(v.title)}</h3>
          <p class="tv-card__info">${esc(label(v))}</p>
        </div>
      </a>
    </li>`;
}

// Click-to-play player: shows the thumbnail and only loads YouTube (privacy-enhanced) after a click.
function player(v) {
  return `<div class="tv-player" data-player>
      <div class="tv-player__frame" data-frame data-id="${v.id}" data-title="${esc(v.title)}"${v.embeddable ? '' : ' data-external'}>
        ${thumb(v, '(min-width: 1280px) 1180px, 100vw', true)}
        <button type="button" class="tv-player__play" data-play aria-label="Spila: ${esc(v.title)}">${playIcon}</button>
      </div>
      <div class="tv-player__info">
        <p class="eyebrow eyebrow--light" data-p-series>${esc(seriesLabel(v))}</p>
        <h2 class="tv-player__title" data-p-title>${esc(v.title)}</h2>
        <p class="tv-player__meta" data-p-meta>${esc(label(v))}</p>
        <p class="tv-player__desc" data-p-desc>${esc(v.description)}</p>
        <a class="btn btn--light tv-player__yt" data-p-url href="${v.url}" target="_blank" rel="noopener">Horfa á YouTube <span aria-hidden="true">↗</span></a>
      </div>
    </div>`;
}

// Video data the page script needs to swap the player without another request.
const seriesLabel = (v) => {
  const c = collections.find((x) => x.slug === v.series);
  return c.name + (v.season && c.videos.some((x) => x.season > 1) ? ` · Röð ${v.season}` : '');
};
const dataScript = (videos) =>
  `<script type="application/json" id="tv-data">${JSON.stringify(Object.fromEntries(videos.map((v) => [v.id, {
    title: v.title, meta: label(v), desc: v.description, url: v.url, embeddable: v.embeddable, series: seriesLabel(v),
  }]))).replace(/</g, '\\u003c')}</script>`;

const crumbs = (c) => `<nav class="bookpage__crumbs tv-crumbs" aria-label="Brauðmolar">
      <a href="${c ? '/tv/' : '/'}"><span aria-hidden="true">←</span> ${c ? 'TindurTV' : 'Forsíða'}</a>
    </nav>`;

function collectionTeaser(c, { compact = false } = {}) {
  const lead = c.videos[c.sort === 'newest' ? 0 : c.videos.length - 1] ?? c.videos[0];
  if (!lead) return '';
  return `<li class="tv-coll${compact ? ' tv-coll--compact' : ''}">
      <a class="tv-coll__link" href="${tvUrl(c)}">
        <div class="tv-thumb tv-coll__thumb">${thumb(lead, '(min-width: 1100px) 400px, (min-width: 700px) 45vw, 100vw')}</div>
        <div class="tv-coll__meta">
          <h3 class="tv-coll__title">${esc(c.name)}</h3>
          <p class="tv-coll__count">${plural(c.videos.length)}</p>
          ${compact ? '' : `<p class="tv-coll__lede">${esc(c.lede)}</p>`}
          <span class="card__more" aria-hidden="true">Skoða þættina</span>
        </div>
      </a>
    </li>`;
}

// ---------- Homepage section ----------
export function tvHomeSection() {
  return `
    <!-- TINDURTV -->
    <section class="section tv-home" id="tindurtv" aria-labelledby="tv-home-title">
      <div class="container">
        <header class="section-head tv-home__head" data-reveal>
          <p class="eyebrow">TindurTV</p>
          <h2 id="tv-home-title" class="section-title">Sögur í mynd</h2>
          <p class="tv-home__lede">Sjónvarps- og heimildarþættir Helga Jónssonar: frásagnir af fólki, minningum og landinu.</p>
        </header>
        <ul class="tv-colls" role="list" data-reveal>
          ${collections.map((c) => collectionTeaser(c)).join('\n          ')}
        </ul>
        <p class="tv-home__all" data-reveal><a class="btn btn--ghost" href="/tv/">Allir þættir á TindurTV</a></p>
      </div>
    </section>`;
}

// ---------- /tv/ ----------
export function renderTvHome() {
  const all = collections.flatMap((c) => c.videos);
  const latest = [...all].sort((a, b) => (b.publishDate ?? '').localeCompare(a.publishDate ?? ''));
  const featured = latest[0];
  const body = `
    <div class="tv-page">
      <div class="tv-hero">
        <div class="container">
          ${crumbs()}
          <header class="tv-hero__head">
            <p class="eyebrow eyebrow--light">TindurTV</p>
            <h1 class="section-title section-title--light tv-hero__title">Sögur í mynd</h1>
            <p class="tv-hero__lede">Sjónvarps- og heimildarþættir Helga Jónssonar. Allir þættirnir eru á YouTube-rásinni <a href="${CHANNEL.url}" target="_blank" rel="noopener">TindurTV</a>.</p>
          </header>
          ${player(featured)}
        </div>
      </div>
      <div class="container tv-body">
        <section class="tv-block" aria-labelledby="tv-colls-h">
          <h2 id="tv-colls-h" class="catalog__group-title">Þáttaraðir</h2>
          <ul class="tv-colls" role="list">${collections.map((c) => collectionTeaser(c)).join('')}</ul>
        </section>
        <section class="tv-block" aria-labelledby="tv-new-h">
          <h2 id="tv-new-h" class="catalog__group-title">Nýjast á TindurTV</h2>
          <ul class="tv-grid" role="list">${latest.slice(1, 7).map((v) => card(v, { showSeries: true })).join('')}</ul>
        </section>
      </div>
    </div>
    ${dataScript(all)}`;
  return layout({ title: 'TindurTV – Bókaútgáfan Tindur', description: 'Sjónvarps- og heimildarþættir Helga Jónssonar á TindurTV: Blik úr bernsku, Sorgin gleymir engum og stakir þættir.', body, path: '/tv/' });
}

// ---------- /tv/<collection>/ ----------
export function renderTvCollection(c) {
  const featured = c.videos[0];
  const seasons = [...new Set(c.videos.map((v) => v.season).filter(Boolean))];
  const groups = seasons.length > 1
    ? seasons.map((s) => [`Röð ${s}`, c.videos.filter((v) => v.season === s)])
    : [[c.sort === 'newest' ? 'Nýjast fyrst' : 'Allir þættir', c.videos]];
  const others = collections.filter((x) => x !== c);
  const body = `
    <div class="tv-page">
      <div class="tv-hero">
        <div class="container">
          ${crumbs(c)}
          <header class="tv-hero__head">
            <p class="eyebrow eyebrow--light">TindurTV · ${plural(c.videos.length)}</p>
            <h1 class="section-title section-title--light tv-hero__title">${esc(c.name)}</h1>
            <p class="tv-hero__lede">${esc(c.lede)}</p>
          </header>
          ${featured ? player(featured) : '<p class="tv-empty">Þættir birtast hér þegar þeir koma á TindurTV.</p>'}
        </div>
      </div>
      <div class="container tv-body">
        ${groups.map(([h, vs], i) => `<section class="tv-block" aria-labelledby="tv-g${i}">
          <h2 id="tv-g${i}" class="catalog__group-title">${esc(h)} <span class="tv-block__count">${plural(vs.length)}</span></h2>
          <ul class="tv-grid" role="list">${vs.map((v) => card(v)).join('')}</ul>
        </section>`).join('\n        ')}
        <section class="tv-block" aria-labelledby="tv-more-h">
          <h2 id="tv-more-h" class="catalog__group-title">Fleiri þáttaraðir</h2>
          <ul class="tv-colls tv-colls--two" role="list">${others.map((x) => collectionTeaser(x, { compact: true })).join('')}</ul>
        </section>
      </div>
    </div>
    ${dataScript(c.videos)}`;
  return layout({ title: `${c.name} – TindurTV`, description: `${c.name}: ${c.lede} ${plural(c.videos.length)} á TindurTV.`, body, path: tvUrl(c) });
}
