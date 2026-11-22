(() => {
  // ---- Mobile menu: Escape closes, focus stays inside while open ----
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.querySelector('[data-menu]');
  const header = document.querySelector('[data-header]');
  const mq = window.matchMedia('(min-width: 1024px)');

  const focusables = () => [toggle, ...menu.querySelectorAll('a')];

  function openMenu() {
    menu.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.querySelector('.menu-toggle__label').textContent = 'Loka';
    menu.querySelector('a').focus();
    document.addEventListener('keydown', onKey);
  }
  function closeMenu({ restoreFocus = true } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.querySelector('.menu-toggle__label').textContent = 'Valmynd';
    document.removeEventListener('keydown', onKey);
    if (restoreFocus) toggle.focus();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
    if (e.key !== 'Tab') return;
    const items = focusables();
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  toggle.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) closeMenu({ restoreFocus: false }); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !header.contains(e.target)) closeMenu({ restoreFocus: false }); });
  mq.addEventListener('change', () => closeMenu({ restoreFocus: false }));

  // ---- Catalogue filter (all books stay visible without JS) ----
  const filters = document.querySelector('[data-filters]');
  if (filters) {
    filters.hidden = false;
    const status = document.querySelector('[data-filter-status]');
    const cards = document.querySelectorAll('.catalog__item');
    filters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      const tag = btn.dataset.filter;
      filters.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      let shown = 0;
      cards.forEach((c) => {
        const on = !tag || c.dataset.tags.split(' ').includes(tag);
        c.hidden = !on;
        if (on) { shown++; c.classList.add('is-visible'); }
      });
      document.querySelectorAll('[data-group]').forEach((g) => {
        g.hidden = !g.querySelector('.catalog__item:not([hidden])');
      });
      status.textContent = `${shown} bækur sýndar`;
    });
  }

  // ---- TindurTV player: nothing loads from YouTube until a visitor presses play ----
  const player = document.querySelector('[data-player]');
  const tvJson = document.getElementById('tv-data');
  if (player && tvJson) {
    const data = JSON.parse(tvJson.textContent);
    const frame = player.querySelector('[data-frame]');
    const $ = (k) => player.querySelector(`[data-p-${k}]`);

    const embed = (id) => {
      const v = data[id];
      const f = document.createElement('iframe');
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
      f.title = v.title;
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.replaceChildren(f);
      frame.classList.add('is-playing');
    };
    const select = (id, { play = false } = {}) => {
      const v = data[id];
      if (!v) return false;
      frame.dataset.id = id;
      $('series').textContent = v.series;
      $('title').textContent = v.title;
      $('meta').textContent = v.meta;
      $('desc').textContent = v.desc;
      $('url').href = v.url;
      document.querySelectorAll('[data-video]').forEach((a) => a.toggleAttribute('aria-current', a.dataset.video === id));
      if (play) { embed(id); return true; }
      // Show that episode's thumbnail with a play button until it is pressed.
      const pic = document.querySelector(`[data-video="${id}"] picture`);
      frame.classList.remove('is-playing');
      frame.replaceChildren(...(pic ? [pic.cloneNode(true)] : []), playButton(v.title));
      frame.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; });
      return true;
    };
    const playButton = (title) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tv-player__play'; b.dataset.play = '';
      b.setAttribute('aria-label', `Spila: ${title}`);
      b.innerHTML = document.querySelector('.tv-play').outerHTML;
      return b;
    };

    frame.addEventListener('click', (e) => {
      if (!e.target.closest('[data-play]')) return;
      const id = frame.dataset.id;
      if (data[id]?.embeddable === false) { window.open(data[id].url, '_blank', 'noopener'); return; }
      embed(id);
    });
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-video]');
      if (!a || a.hasAttribute('data-external') || e.metaKey || e.ctrlKey || e.shiftKey || !data[a.dataset.video]) return;
      e.preventDefault();
      select(a.dataset.video, { play: true });
      history.replaceState(null, '', `#v=${a.dataset.video}`);
      player.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    const fromHash = location.hash.match(/^#v=([\w-]{11})$/);
    if (fromHash) select(fromHash[1]);
    else document.querySelectorAll(`[data-video="${frame.dataset.id}"]`).forEach((a) => a.setAttribute('aria-current', ''));
  }

  // ---- Gentle reveal on scroll ----
  const items = document.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    items.forEach((el) => el.classList.add('is-visible'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach((el) => io.observe(el));
})();
