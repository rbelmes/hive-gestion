/* Hive Gestión · app shell: cover page, database start-up, navigation, global filters. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, D = IZ.date;

  IZ.views = IZ.views || {};
  IZ.NAV = ['home', 'sales', 'stock', 'suppliers', 'customers', 'marketing', 'team', 'finance', '-', 'insights', 'ask', 'sql'];
  const ICON = { home: 'home', sales: 'sales', stock: 'stock', suppliers: 'suppliers', customers: 'customers', marketing: 'marketing', team: 'team', finance: 'finance', insights: 'insights', ask: 'chat', sql: 'sql' };

  IZ.state = { period: '12m', channel: 'all', view: 'home' };
  try { const s = JSON.parse(sessionStorage.getItem('izadi_state') || '{}'); if (s.period) IZ.state.period = s.period; if (s.channel) IZ.state.channel = s.channel; } catch (e) { /* ignore */ }
  const saveState = () => { try { sessionStorage.setItem('izadi_state', JSON.stringify({ period: IZ.state.period, channel: IZ.state.channel })); } catch (e) { /* ignore */ } };

  /* ---------- Period and channel filters ---------- */
  IZ.PERIODS = ['30d', '90d', 'mtd', 'ytd', '12m', 'ly', 'all'];
  IZ.period = function (code) {
    code = code || IZ.state.period;
    const asOf = IZ.ctx.asOf, start = IZ.ctx.start;
    let from = asOf, to = asOf;
    if (code === '30d') from = D.add(asOf, -29);
    else if (code === '90d') from = D.add(asOf, -89);
    else if (code === 'mtd') from = D.monthStart(asOf);
    else if (code === 'ytd') from = D.yearStart(asOf);
    else if (code === '12m') from = D.add(asOf, -364);
    else if (code === 'ly') { const y = Number(asOf.slice(0, 4)) - 1; from = y + '-01-01'; to = y + '-12-31'; }
    else if (code === 'all') from = start;
    if (from < start) from = start;
    const pfrom = D.addMonths(from, -12), pto = D.addMonths(to, -12);
    const days = D.diff(from, to) + 1;
    const gran = days <= 35 ? 'day' : days <= 120 ? 'week' : 'month';
    return { code, from, to, pfrom, pto, hasPrev: pfrom >= start, days, gran };
  };
  /* SQL fragment for the channel filter on table alias a (sales) */
  IZ.chan = function (a) {
    const c = IZ.state.channel;
    return c === 'all' ? { sql: '', p: [] } : { sql: ' AND ' + (a ? a + '.' : '') + 'channel = ? ', p: [c] };
  };
  IZ.bucketExpr = function (gran, col) {
    col = col || 'day';
    if (gran === 'day') return col;
    if (gran === 'week') return "date(" + col + ", '-6 days', 'weekday 1')";
    return 'substr(' + col + ', 1, 7)';
  };
  /* Ordered list of bucket keys between two dates */
  IZ.buckets = function (from, to, gran) {
    const out = [];
    if (gran === 'month') { for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = D.addMonths(m + '-01', 1).slice(0, 7)) out.push(m); return out; }
    let d = from;
    if (gran === 'week') { const wd = D.weekday(d); d = D.add(d, -((wd + 6) % 7)); }
    for (; d <= to; d = D.add(d, gran === 'week' ? 7 : 1)) out.push(d);
    return out;
  };
  IZ.bucketLabel = function (key, gran) {
    if (gran === 'month') return IZ.f.month(key);
    const dt = D.parse(key);
    return dt.toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  IZ.periodLabel = function (p) {
    p = p || IZ.period();
    return IZ.f.date(p.from) + ' – ' + IZ.f.date(p.to);
  };

  /* ---------- Cover ---------- */
  let ready = false, wantEnter = false;
  function buildCover() {
    const cover = document.getElementById('cover');
    const video = cover.querySelector('video');
    const big = Math.max(screen.width, screen.height) * (root.devicePixelRatio || 1) > 1600 && !(navigator.connection && navigator.connection.saveData);
    video.src = big ? 'media/portada-1080.mp4' : 'media/portada-720.mp4';
    video.addEventListener('error', () => { video.remove(); });
    const p = video.play(); if (p && p.catch) p.catch(() => { /* autoplay blocked: poster stays */ });
    const langBox = cover.querySelector('.lang');
    langBox.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === IZ.lang));
      b.addEventListener('click', () => { IZ.setLang(b.dataset.lang); translateStatic(); langBox.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lang === IZ.lang))); });
    });
    document.getElementById('enter').addEventListener('click', showPicker);
    const shop = document.getElementById('shop-izadi');
    shop.addEventListener('click', () => { wantEnter = true; if (ready) showApp(); else { shop.setAttribute('aria-busy', 'true'); } });
    if (new URLSearchParams(location.search).get('portada') === '0') wantEnter = true;
  }
  function showPicker() {
    document.getElementById('step-brand').hidden = true;
    document.getElementById('step-pick').hidden = false;
    document.getElementById('shop-izadi').focus();
  }
  /* Back from the app to the shop picker (sidebar "Cambiar"). */
  function backToPicker() {
    const cover = document.getElementById('cover');
    wantEnter = false;
    cover.hidden = false; cover.style.opacity = '1';
    const v = cover.querySelector('video'); if (v) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    showPicker();
    document.getElementById('app').hidden = true;
  }
  function translateStatic() {
    document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
    document.title = 'Hive · Izadi';
  }
  function setProgress(p, stage) {
    const bar = document.querySelector('#cover .bar i');
    const lbl = document.getElementById('load-lbl');
    if (bar) bar.style.width = Math.round(p * 100) + '%';
    if (lbl) lbl.textContent = t('load_' + stage) + (p < 1 ? ' · ' + Math.round(p * 100) + ' %' : '');
  }

  function showApp() {
    const cover = document.getElementById('cover');
    cover.style.transition = 'opacity .45s'; cover.style.opacity = '0';
    setTimeout(() => { cover.hidden = true; const v = cover.querySelector('video'); if (v) v.pause(); }, 460);
    document.getElementById('app').hidden = false;
    buildShell();
    route();
  }

  /* ---------- Shell ---------- */
  function buildShell() {
    const nav = document.getElementById('nav');
    IZ.clear(nav);
    IZ.NAV.forEach((code) => {
      if (code === '-') { nav.appendChild(el('div', { class: 'sep' })); return; }
      const a = el('a', { href: '#/' + code, 'data-view': code }, [IZ.icon(ICON[code]), el('span', { text: t('nav_' + code) })]);
      if (code === 'insights') a.appendChild(el('span', { class: 'badge', id: 'insights-badge', hidden: true }));
      a.addEventListener('click', () => document.querySelector('.side').classList.remove('open'));
      nav.appendChild(a);
    });
    const foot = document.getElementById('side-foot');
    IZ.clear(foot);
    foot.appendChild(el('div', { text: t('dataAsOf', { d: IZ.f.date(IZ.ctx.asOf) }) }));
    foot.appendChild(el('div', { text: t('fictitious') }));
    foot.appendChild(el('button', { type: 'button', onclick: confirmReset }, [t('resetData')]));
    buildFilters();
    updateBadge();
  }
  function buildFilters() {
    const box = document.getElementById('filters');
    IZ.clear(box);
    const sel = IZ.select(IZ.PERIODS.map((c) => [c, t('per_' + c)]), IZ.state.period, { 'aria-label': t('period') });
    sel.addEventListener('change', () => { IZ.state.period = sel.value; saveState(); renderView(); });
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': t('channel') });
    ['all', 'store', 'online'].forEach((c) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(IZ.state.channel === c) }, t('ch_' + c));
      b.addEventListener('click', () => { IZ.state.channel = c; saveState(); seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); renderView(); });
      seg.appendChild(b);
    });
    const lang = el('button', { type: 'button', class: 'btn', title: t('switchLang'), 'aria-label': t('switchLang') }, IZ.lang === 'es' ? 'EN' : 'ES');
    lang.addEventListener('click', () => { IZ.setLang(IZ.lang === 'es' ? 'en' : 'es'); translateStatic(); buildShell(); renderView(); });
    const v = IZ.views[IZ.state.view];
    if (!v || v.filters !== false) { box.appendChild(sel); if (!v || v.channel !== false) box.appendChild(seg); }
    box.appendChild(lang);
  }
  function confirmReset() {
    const m = IZ.modal(t('resetData'));
    m.body.appendChild(el('p', { text: t('resetConfirm') }));
    m.foot.appendChild(IZ.btn(t('cancel'), { onclick: m.close }));
    m.foot.appendChild(IZ.btn(t('resetData'), { kind: 'accent', icon: 'reset', onclick: () => IZ.db.reset() }));
  }
  function updateBadge() {
    const b = document.getElementById('insights-badge');
    if (!b || !IZ.insights) return;
    try {
      const n = IZ.insights.count();
      b.hidden = !n; b.textContent = String(n);
      b.title = t('insightsBadge', { n });
    } catch (e) { console.warn(e); }
  }
  IZ.on('data', () => setTimeout(updateBadge, 50));

  function route() {
    const code = (location.hash.match(/^#\/(\w+)/) || [])[1];
    IZ.state.view = IZ.views[code] ? code : 'home';
    document.querySelectorAll('#nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.view === IZ.state.view ? 'page' : 'false'));
    buildFilters();
    renderView();
  }
  function renderView() {
    const v = IZ.views[IZ.state.view];
    const box = document.getElementById('view');
    IZ.charts.disposeIn(box);
    IZ.clear(box);
    document.getElementById('view-title').textContent = t('nav_' + IZ.state.view);
    document.getElementById('view-sub').textContent = v.sub ? v.sub() : (v.filters === false ? '' : IZ.periodLabel() + ' · ' + t('ch_' + IZ.state.channel));
    const t0 = performance.now();
    try { v.render(box); } catch (e) { console.error(e); box.appendChild(el('div', { class: 'card err', text: t('viewError') + ' ' + e.message })); }
    IZ.lastRenderMs = Math.round(performance.now() - t0);
    box.scrollTop = 0; window.scrollTo(0, 0);
  }
  IZ.refresh = renderView;
  window.addEventListener('hashchange', () => { if (!document.getElementById('app').hidden) route(); });

  /* ---------- Boot ---------- */
  async function boot() {
    IZ.setLang(IZ.lang);
    translateStatic();
    buildCover();
    document.getElementById('tenant').addEventListener('click', () => { document.querySelector('.side').classList.remove('open'); backToPicker(); });
    document.querySelector('.menu-btn').addEventListener('click', () => document.querySelector('.side').classList.toggle('open'));
    try {
      setProgress(0.01, 'engine');
      await IZ.db.open(setProgress);
      IZ.ctx = { asOf: IZ.meta('as_of'), start: IZ.meta('start') };
      ready = true;
      setProgress(1, 'ready');
      document.getElementById('shop-izadi').removeAttribute('aria-busy');
      if (!IZ.db.persisted) document.getElementById('load-lbl').textContent = t('noPersist');
      if (wantEnter) showApp();
    } catch (e) {
      console.error(e);
      document.getElementById('load-lbl').textContent = t('loadError') + ' (' + e.message + ')';
    }
  }
  document.addEventListener('DOMContentLoaded', boot);
})(window);
