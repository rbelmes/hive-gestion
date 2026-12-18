/* Hive Gestión · core: namespace, utilities, formatting, i18n helpers.
   Plain scripts (no build step) so it runs on GitHub Pages and localhost as-is. */
(function (root) {
  'use strict';
  const IZ = root.IZ = root.IZ || {};

  IZ.views = IZ.views || {};
  IZ.BRAND = {
    name: 'Hive Gestión', tenant: 'Izadi',
    version: '1.2.0',
    city: 'Bilbao',
    storageKey: 'izadi_db_v1', // bump to force a fresh database for everyone
    langKey: 'izadi_lang'
  };

  /* ---------- Seeded PRNG (mulberry32) ---------- */
  IZ.rng = function (seed) {
    let a = seed >>> 0;
    const r = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.int = (min, max) => Math.floor(r() * (max - min + 1)) + min;
    r.pick = (arr) => arr[Math.floor(r() * arr.length)];
    r.chance = (p) => r() < p;
    r.normal = (mu = 0, sd = 1) => {
      const u = 1 - r(), v = r();
      return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    r.poisson = (lambda) => {
      if (lambda <= 0) return 0;
      if (lambda > 40) return Math.max(0, Math.round(r.normal(lambda, Math.sqrt(lambda))));
      const L = Math.exp(-lambda);
      let k = 0, p = 1;
      do { k++; p *= r(); } while (p > L);
      return k - 1;
    };
    return r;
  };

  /* ---------- Dates (ISO strings, local, no time zone surprises) ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  IZ.date = {
    iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); },
    parse(s) { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); },
    add(s, days) { const d = IZ.date.parse(s); d.setDate(d.getDate() + days); return IZ.date.iso(d); },
    addMonths(s, n) { const d = IZ.date.parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return IZ.date.iso(d); },
    diff(a, b) { return Math.round((IZ.date.parse(b) - IZ.date.parse(a)) / 86400000); },
    month(s) { return s.slice(0, 7); },
    monthStart(s) { return s.slice(0, 8) + '01'; },
    yearStart(s) { return s.slice(0, 4) + '-01-01'; },
    weekday(s) { return IZ.date.parse(s).getDay(); }, // 0 = Sunday
    today() { return IZ.date.iso(new Date()); }
  };

  /* ---------- i18n ---------- */
  IZ.lang = (function () {
    try {
      const q = new URLSearchParams(location.search).get('lang');
      if (q === 'es' || q === 'en') return q;
      const s = localStorage.getItem(IZ.BRAND.langKey);
      if (s === 'es' || s === 'en') return s;
    } catch (e) { /* private mode */ }
    return 'es';
  })();
  IZ.DICT = IZ.DICT || { es: {}, en: {} };
  IZ.missing = new Set();
  /* t('key', {n: 3}) -> looks up current language, then Spanish, then the key itself. */
  IZ.t = function (key, vars) {
    if (vars && (vars.n === 1 || vars.n === '1') && IZ.DICT[IZ.lang][key + '_one'] !== undefined) key = key + '_one';
    let s = IZ.DICT[IZ.lang][key];
    if (s === undefined) { IZ.missing.add(IZ.lang + ':' + key); s = IZ.DICT.es[key]; }
    if (s === undefined) s = key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return s;
  };
  IZ.setLang = function (l) {
    IZ.lang = l;
    try { localStorage.setItem(IZ.BRAND.langKey, l); } catch (e) { /* ignore */ }
    document.documentElement.lang = l;
  };
  /* column suffix for bilingual columns in the database */
  IZ.nm = () => (IZ.lang === 'en' ? 'name_en' : 'name_es');

  /* ---------- Number formatting ---------- */
  const nf = {};
  function fmt(opts) {
    const k = IZ.lang + JSON.stringify(opts);
    if (!nf[k]) {
      try { nf[k] = new Intl.NumberFormat(IZ.lang === 'en' ? 'en-GB' : 'es-ES', Object.assign({ useGrouping: 'always' }, opts)); }
      catch (e) { nf[k] = new Intl.NumberFormat(IZ.lang === 'en' ? 'en-GB' : 'es-ES', opts); }
    }
    return nf[k];
  }
  IZ.f = {
    num(v, d = 0) { return v == null || isNaN(v) ? '–' : fmt({ minimumFractionDigits: d, maximumFractionDigits: d }).format(v); },
    eur(v, d = 0) { return v == null || isNaN(v) ? '–' : fmt({ style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d }).format(v); },
    eur2(v) { return IZ.f.eur(v, 2); },
    pct(v, d = 1) { return v == null || isNaN(v) || !isFinite(v) ? '–' : fmt({ style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d }).format(v); },
    /* compact for axes and tiles: 12,3 k€ / €12.3k / 1,2 M€ */
    eurK(v) {
      if (v == null || isNaN(v)) return '–';
      const a = Math.abs(v);
      let n, u;
      if (a >= 1e6) { n = v / 1e6; u = 'M'; } else if (a >= 1e3) { n = v / 1e3; u = 'k'; } else { n = v; u = ''; }
      const d = a >= 1e6 ? 2 : (a >= 1e5 || a < 1e3 ? 0 : 1);
      const s = fmt({ minimumFractionDigits: 0, maximumFractionDigits: d }).format(n);
      return IZ.lang === 'en' ? '€' + s + u : s + ' ' + u + '€';
    },
    numK(v) {
      if (v == null || isNaN(v)) return '–';
      const a = Math.abs(v);
      if (a >= 1e6) return fmt({ maximumFractionDigits: 1 }).format(v / 1e6) + ' M';
      if (a >= 1e4) return fmt({ maximumFractionDigits: 0 }).format(v / 1e3) + ' k';
      return fmt({ maximumFractionDigits: 0 }).format(v);
    },
    date(s) {
      if (!s) return '–';
      const d = IZ.date.parse(s);
      return d.toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    },
    dateTime(s) { return s ? IZ.f.date(s) + ' ' + s.slice(11, 16) : '–'; },
    month(ym) {
      const [y, m] = ym.split('-').map(Number);
      const s = new Date(y, m - 1, 1).toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { month: 'short', year: '2-digit' });
      return s.replace('.', '');
    },
    monthShort(ym) {
      const [y, m] = ym.split('-').map(Number);
      return new Date(y, m - 1, 1).toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { month: 'short' }).replace('.', '');
    },
    range(a, b) {
      if (!a) return '–';
      if (a.slice(0, 4) === b.slice(0, 4)) {
        const s = IZ.date.parse(a).toLocaleDateString(IZ.lang === 'en' ? 'en-GB' : 'es-ES', { day: '2-digit', month: 'short' }).replace('.', '');
        return s + ' – ' + IZ.f.date(b);
      }
      return IZ.f.date(a) + ' – ' + IZ.f.date(b);
    },
    delta(cur, prev) { return prev ? (cur - prev) / Math.abs(prev) : null; }
  };

  /* ---------- Safe DOM helpers (all text goes through textContent) ---------- */
  IZ.el = function (tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v; // only used with trusted, static markup (icons)
        else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
        else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
        else n.setAttribute(k, v === true ? '' : v);
      }
    }
    if (children != null) {
      (Array.isArray(children) ? children.flat(3) : [children]).forEach((c) => {
        if (c == null || c === false) return;
        n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      });
    }
    return n;
  };
  IZ.clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
  IZ.debounce = (fn, ms) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
})(typeof window !== 'undefined' ? window : globalThis);
