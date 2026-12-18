/* Hive Gestión · UI building blocks: icons, cards, KPI tiles, sortable tables, modals, drawers, toasts. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t;

  /* Simple 24×24 stroke icons drawn for this project. */
  const P = {
    chat: '<path d="M4 5.5h16v10H9.5L5 19.5v-4H4Z"/><path d="M8 9.5h8"/><path d="M8 12.5h5"/>',
    send: '<path d="M4 12 20 4l-4.5 16-3.5-6.5Z"/><path d="m12 13.5 8-9.5"/>',
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
    sales: '<path d="M4 19h16"/><path d="M6 16v-5"/><path d="M11 16V7"/><path d="M16 16v-8"/><path d="m5 8 5-4 4 3 5-3"/>',
    stock: '<path d="M3.5 8 12 3.5 20.5 8v8L12 20.5 3.5 16Z"/><path d="M3.5 8 12 12.5 20.5 8"/><path d="M12 12.5v8"/>',
    suppliers: '<path d="M2.5 16.5V7h11v9.5"/><path d="M13.5 10h4l3 3.5v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    customers: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.8 14.3c2.4-.3 4.3 1.2 4.8 4.2"/>',
    marketing: '<path d="M4 10v4h3l6 4V6l-6 4Z"/><path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M18.8 6.6a7.5 7.5 0 0 1 0 10.8"/>',
    team: '<rect x="3.5" y="6.5" width="17" height="12.5" rx="2"/><path d="M9 6.5V5h6v1.5"/><path d="M3.5 12h17"/>',
    finance: '<path d="M12 3.5v17"/><path d="M16.5 7.5c-.8-1.4-2.6-2.2-4.5-2.2-2.5 0-4.2 1.3-4.2 3.1 0 4.3 9 2.4 9 6.9 0 1.9-1.9 3.2-4.6 3.2-2.1 0-3.9-.9-4.8-2.4"/>',
    insights: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/>',
    sql: '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6"/><path d="M4.5 12v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
    adjust: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4Z"/><path d="M12 10v4.5"/><path d="M12 17.2v.3"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><path d="M12 7.7v.3"/>',
    up: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
    down: '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
    cart: '<path d="M3 4h2.5l2.2 11h10.6l2-8H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
    truck: '<path d="M2.5 16.5V7h11v9.5"/><path d="M13.5 10h4l3 3.5v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    download: '<path d="M12 4v11"/><path d="m7 10.5 5 5 5-5"/><path d="M4.5 19.5h15"/>',
    play: '<path d="M7 5v14l12-7Z"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5v4h4"/>',
    leaf: '<path d="M5 19c0-8 5-13.5 14-14-.3 9-5.8 14-14 14Z"/><path d="M5 19 13 11"/>',
    print: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7Z"/>',
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'
  };
  IZ.icon = function (name, cls) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.8');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = P[name] || P.info; // static, trusted markup
    return s;
  };

  IZ.btn = function (label, opts) {
    opts = opts || {};
    return el('button', { type: 'button', class: 'btn ' + (opts.kind || '') + (opts.sm ? ' sm' : ''), onclick: opts.onclick, title: opts.title, disabled: opts.disabled }, [opts.icon ? IZ.icon(opts.icon) : null, label]);
  };

  IZ.card = function (title, sub, body, actions) {
    return el('section', { class: 'card' }, [
      el('div', { class: 'card-h' }, [el('div', { class: 'grow' }, [el('h3', { text: title }), sub ? el('p', { text: sub }) : null]), actions || null]),
      body
    ]);
  };

  /* KPI tile. delta: fraction vs comparison; goodUp=false flips the colour (e.g. costs). */
  IZ.kpi = function (label, value, opts) {
    opts = opts || {};
    const sub = [];
    if (opts.delta !== undefined && opts.delta !== null && isFinite(opts.delta)) {
      const d = opts.delta;
      const dir = Math.abs(d) < 0.005 ? 'flat' : (d > 0) === (opts.goodUp !== false) ? 'up' : 'down';
      const arrow = d > 0.005 ? '▲ ' : d < -0.005 ? '▼ ' : '';
      sub.push(el('span', { class: 'delta ' + dir, title: t('vsPrev') }, arrow + IZ.f.pct(Math.abs(d))));
      sub.push(el('span', { text: opts.deltaLabel || t('vsLY') }));
    } else if (opts.delta === null) {
      sub.push(el('span', { class: 'delta flat' }, '–'));
      sub.push(el('span', { text: t('noComparison') }));
    }
    if (opts.sub) sub.push(el('span', { text: opts.sub }));
    return el('div', { class: 'kpi', title: opts.title || null }, [
      el('div', { class: 'lbl' }, [opts.icon ? IZ.icon(opts.icon) : null, label]),
      el('div', { class: 'val', text: value }),
      sub.length ? el('div', { class: 'sub' }, sub) : null
    ]);
  };

  IZ.pill = function (kind, text, icon) {
    return el('span', { class: 'pill ' + kind }, [icon ? IZ.icon(icon) : null, text]);
  };
  IZ.statusPill = function (status) {
    if (status === 'out') return IZ.pill('out', t('st_out'), 'x');
    if (status === 'low') return IZ.pill('low', t('st_low'), 'alert');
    if (status === 'over') return IZ.pill('info', t('st_over'), 'info');
    return IZ.pill('ok', t('st_ok'), 'check');
  };

  /* Sortable, searchable, paginated table.
     columns: [{key, label, fmt(v,row) -> string|Node, num:true, sort:false, wrap:true}] */
  IZ.table = function (cfg) {
    const state = { sort: cfg.sort || null, dir: cfg.dir || 'desc', page: 0, query: '' };
    const pageSize = cfg.pageSize || 12;
    const wrap = el('div');
    const tblWrap = el('div', { class: 'tbl-wrap' + (cfg.maxHeight ? ' res-tbl' : '') });
    const foot = el('div', { class: 'tbl-foot' });
    let searchBox = null;
    if (cfg.search) {
      searchBox = el('input', { class: 'inp', type: 'search', placeholder: cfg.searchPlaceholder || t('search'), 'aria-label': t('search'), style: { minWidth: '240px' } });
      searchBox.addEventListener('input', IZ.debounce(() => { state.query = searchBox.value.trim().toLowerCase(); state.page = 0; render(); }, 150));
      wrap.appendChild(el('div', { class: 'toolbar', style: { marginBottom: '10px' } }, [searchBox, cfg.tools || null]));
    } else if (cfg.tools) wrap.appendChild(el('div', { class: 'toolbar', style: { marginBottom: '10px' } }, cfg.tools));
    wrap.appendChild(tblWrap);
    wrap.appendChild(foot);

    function rows() {
      let rs = cfg.rows;
      if (state.query) {
        const keys = cfg.searchKeys || cfg.columns.map((c) => c.key);
        rs = rs.filter((r) => keys.some((k) => String(r[k] == null ? '' : r[k]).toLowerCase().includes(state.query)));
      }
      if (state.sort) {
        const col = cfg.columns.find((c) => c.key === state.sort);
        const k = (col && col.sortKey) || state.sort, m = state.dir === 'asc' ? 1 : -1;
        rs = rs.slice().sort((a, b) => {
          const x = a[k], y = b[k];
          if (x == null && y == null) return 0;
          if (x == null) return 1;
          if (y == null) return -1;
          return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), IZ.lang)) * m;
        });
      }
      return rs;
    }
    function render() {
      const rs = rows();
      const pages = Math.max(1, Math.ceil(rs.length / pageSize));
      state.page = Math.min(state.page, pages - 1);
      const slice = cfg.paginate === false ? rs : rs.slice(state.page * pageSize, state.page * pageSize + pageSize);
      const thead = el('thead', null, el('tr', null, cfg.columns.map((c) => {
        const sortable = c.sort !== false;
        const th = el('th', { class: (c.num ? 'num ' : '') + (sortable ? 'sortable' : ''), scope: 'col', 'aria-sort': state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : null }, [c.label, state.sort === c.key ? el('span', { class: 'arr', text: state.dir === 'asc' ? '▲' : '▼' }) : null]);
        if (sortable) th.addEventListener('click', () => { if (state.sort === c.key) state.dir = state.dir === 'asc' ? 'desc' : 'asc'; else { state.sort = c.key; state.dir = c.num ? 'desc' : 'asc'; } render(); });
        return th;
      })));
      const tbody = el('tbody');
      if (!slice.length) tbody.appendChild(el('tr', null, el('td', { colspan: cfg.columns.length, class: 'empty', text: cfg.empty || t('noData') })));
      slice.forEach((r) => {
        const tr = el('tr', { class: cfg.onRow ? 'click' : null });
        if (cfg.onRow) { tr.addEventListener('click', (e) => { if (e.target.closest('button')) return; cfg.onRow(r); }); tr.tabIndex = 0; tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') cfg.onRow(r); }); }
        cfg.columns.forEach((c) => {
          const v = c.fmt ? c.fmt(r[c.key], r) : r[c.key];
          tr.appendChild(el('td', { class: (c.num ? 'num' : '') + (c.wrap ? ' wrap' : '') }, v instanceof Node ? v : (v == null ? '' : String(v))));
        });
        tbody.appendChild(tr);
      });
      IZ.clear(tblWrap).appendChild(el('table', { class: 'tbl' }, [thead, tbody]));
      IZ.clear(foot);
      foot.appendChild(el('span', { text: t('rowsCount', { n: IZ.f.num(rs.length) }) }));
      if (cfg.paginate !== false && pages > 1) {
        foot.appendChild(el('span', { class: 'toolbar' }, [
          IZ.btn('‹', { sm: true, disabled: state.page === 0, onclick: () => { state.page--; render(); } }),
          el('span', { text: t('pageOf', { p: state.page + 1, n: pages }) }),
          IZ.btn('›', { sm: true, disabled: state.page >= pages - 1, onclick: () => { state.page++; render(); } })
        ]));
      }
    }
    render();
    wrap.refresh = (newRows) => { if (newRows) cfg.rows = newRows; render(); };
    return wrap;
  };

  /* Modal / drawer. Returns {close, body, foot}. */
  IZ.modal = function (title, opts) {
    opts = opts || {};
    const prev = document.activeElement;
    const body = el('div', { class: 'modal-b' });
    const foot = el('div', { class: 'modal-f' });
    const closeBtn = el('button', { class: 'x', type: 'button', 'aria-label': t('close') }, IZ.icon('x'));
    const box = el('div', { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      el('div', { class: 'modal-h' }, [el('h3', { text: title }), closeBtn]), body, opts.noFoot ? null : foot
    ]);
    const ov = el('div', { class: 'overlay' + (opts.drawer ? ' drawer' : '') }, box);
    function close() { ov.remove(); document.removeEventListener('keydown', onKey); IZ.charts.disposeIn(ov); if (prev && prev.focus) prev.focus(); opts.onClose && opts.onClose(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    closeBtn.addEventListener('click', close);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    setTimeout(() => { const f = box.querySelector('input, select, textarea, button.btn'); (f || closeBtn).focus(); }, 30);
    return { close, body, foot, box };
  };

  IZ.toast = function (msg, bad) {
    const n = el('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, [IZ.icon(bad ? 'alert' : 'check'), msg]);
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 3200);
  };

  IZ.field = function (label, input, hint) {
    return el('div', { class: 'field' + (input.dataset && input.dataset.full ? ' full' : '') }, [el('label', { text: label }), input, hint ? el('span', { class: 'hint', text: hint }) : null]);
  };
  IZ.select = function (options, value, attrs) {
    const s = el('select', Object.assign({ class: 'sel' }, attrs || {}));
    options.forEach((o) => { const opt = el('option', { value: o[0] }, o[1]); if (String(o[0]) === String(value)) opt.selected = true; s.appendChild(opt); });
    return s;
  };

  /* Simple event bus */
  const subs = {};
  IZ.on = (ev, fn) => { (subs[ev] = subs[ev] || []).push(fn); };
  IZ.emit = (ev, data) => { (subs[ev] || []).forEach((fn) => fn(data)); };

  IZ.downloadCSV = function (filename, columns, rows) {
    const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const sep = ';';
    const lines = [columns.map(esc).join(sep)].concat(rows.map((r) => r.map(esc).join(sep)));
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
})(typeof window !== 'undefined' ? window : globalThis);
