/* Hive Gestión · Pregúntale a tu tienda: chat over the shop's data. The view only talks to IZ.assistant.ask(); the engine can be swapped. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t;
  const KEY = 'izadi_ask';
  let msgs = [];          // [{ q, a }] for this session, in memory (answers keep their action callbacks)
  let msgLang = null, ctx = {}, busy = false, restoring = false;

  const store = () => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.map((m) => m.q))); } catch (e) { /* ignore */ } };
  const stored = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };

  /* "**bold**" → <b>, everything else as text */
  function rich(s) {
    const p = el('p');
    String(s || '').split(/\*\*(.+?)\*\*/).forEach((part, i) => p.appendChild(i % 2 ? el('b', { text: part }) : document.createTextNode(part)));
    return p;
  }
  function chips(list, onPick) {
    return el('div', { class: 'ask-chips' }, list.map((s) => el('button', { type: 'button', class: 'chip', onclick: () => onPick(s) }, s)));
  }
  function tableNode(T) {
    const head = el('tr', null, T.columns.map((c) => el('th', { class: c.num ? 'num' : '', text: c.label })));
    const body = T.rows.map((r, i) => {
      const tr = el('tr', T.onRow ? { class: 'click', tabindex: '0', onclick: () => T.onRow(i), onkeydown: (e) => { if (e.key === 'Enter') T.onRow(i); } } : null,
        r.map((v, j) => el('td', { class: (T.columns[j] && T.columns[j].num ? 'num' : '') + (j === 0 || (T.columns[j] && /product|producto|customer|cliente|supplier|proveedor/i.test(T.columns[j].label)) ? ' wrap' : ''), text: v })));
      return tr;
    });
    return el('div', { class: 'tbl-wrap ask-tbl' }, el('table', { class: 'tbl' }, [el('thead', null, head), el('tbody', null, body)]));
  }

  function answerNode(a, ask) {
    const box = el('div', { class: 'msg bot' + (a.ok === false ? ' miss' : '') });
    box.appendChild(el('div', { class: 'who' }, [el('img', { src: 'assets/hive-mark.svg', alt: '' }), t('askBot')]));
    const body = el('div', { class: 'bubble' });
    body.appendChild(rich(a.text));
    if (a.tableTitle && a.table && a.table.rows.length) body.appendChild(el('div', { class: 'small muted', style: { margin: '10px 0 4px', fontWeight: '700' }, text: a.tableTitle }));
    if (a.table && a.table.rows.length) body.appendChild(tableNode(a.table));
    let chartNode = null;
    if (a.chart) { chartNode = IZ.charts.node('ask-chart'); body.appendChild(chartNode); }
    if (a.note) body.appendChild(el('p', { class: 'small muted', style: { marginTop: '8px' }, text: a.note }));
    if (a.suggest && a.suggest.length) body.appendChild(chips(a.suggest, ask));
    const acts = (a.actions || []).map((x) => IZ.btn(x.label, { sm: true, icon: x.icon, onclick: x.run }));
    if (a.link) acts.push(IZ.btn(a.link.label, { sm: true, icon: 'arrow', onclick: () => { location.hash = '#/' + a.link.view; } }));
    if (acts.length) body.appendChild(el('div', { class: 'ask-acts' }, acts));
    if (a.sql && a.sql.length) {
      const text = a.sql.map((s) => IZ.assistant.inlineSql(s.sql, s.params)).join(';\n\n') + ';';
      const det = el('details', { class: 'ask-sql' }, [el('summary', { text: t('askSql') }), el('pre', { text: text }),
        IZ.btn(t('askOpenSql'), { sm: true, icon: 'sql', onclick: () => IZ.sqlOpen(a.sql.map((s) => IZ.assistant.inlineSql(s.sql, s.params)).join(';\n\n')) })]);
      body.appendChild(det);
    }
    box.appendChild(body);
    if (chartNode) requestAnimationFrame(() => {
      const c = a.chart.cfg;
      if (a.chart.type === 'hbar') IZ.charts.hbar(chartNode, Object.assign({ right: 70, rowH: 26, minHeight: 120 }, c));
      else { chartNode.style.height = '220px'; IZ.charts[a.chart.type](chartNode, c); }
    });
    return box;
  }
  const qNode = (q) => el('div', { class: 'msg me' }, el('div', { class: 'bubble' }, q));

  IZ.views.ask = {
    filters: false,
    sub: () => t('askSub'),
    render(box) {
      const shop = IZ.BRAND.tenant;
      if (msgLang && msgLang !== IZ.lang && msgs.length) { const qs = msgs.map((m) => m.q); msgs = []; ctx = {}; restore(qs); }
      if (!msgs.length && !restoring && stored().length) restore(stored());
      msgLang = IZ.lang;
      const list = el('div', { class: 'ask-list', 'aria-live': 'polite' });
      const input = el('input', { class: 'inp', type: 'text', maxlength: '200', placeholder: t(window.innerWidth < 560 ? 'askPhShort' : 'askPh'), 'aria-label': t('askPh'), autocomplete: 'off' });
      const send = el('button', { type: 'submit', class: 'btn primary', 'aria-label': t('askSend') }, [IZ.icon('send'), el('span', { text: t('askSend') })]);
      const form = el('form', { class: 'ask-form' }, [input, send]);

      async function ask(q) {
        q = String(q || '').trim();
        if (!q || busy) return;
        busy = true; input.value = '';
        list.appendChild(qNode(q));
        const wait = el('div', { class: 'msg bot wait' }, el('div', { class: 'bubble' }, t('askThinking')));
        list.appendChild(wait); scroll();
        await new Promise((r) => setTimeout(r, 30));
        const a = await IZ.assistant.ask(q, ctx);
        ctx = a.ctx || {};
        msgs.push({ q, a }); store();
        wait.replaceWith(answerNode(a, ask));
        busy = false; scroll(); setTimeout(scroll, 80); setTimeout(scroll, 300); input.focus();
      }
      function scroll() { list.scrollTop = list.scrollHeight; }
      form.addEventListener('submit', (e) => { e.preventDefault(); ask(input.value); });

      // welcome + suggestions
      const hello = { ok: true, text: t('askHello', { s: shop }), suggest: ['aq_stock_product', 'aq_stock_low', 'aq_sales', 'aq_top', 'aq_topcust', 'aq_late', 'aq_campaigns', 'aq_profit'].map((k) => t(k)) };
      list.appendChild(answerNode(hello, ask));
      msgs.forEach((m) => { list.appendChild(qNode(m.q)); list.appendChild(answerNode(m.a, ask)); });

      const clear = IZ.btn(t('askClear'), { sm: true, icon: 'reset', onclick: () => { msgs = []; ctx = {}; store(); IZ.refresh(); } });
      const head = el('div', { class: 'ask-head' }, [el('div', { class: 'ask-shop' }, [el('img', { src: 'assets/logo-mark.svg', alt: '' }), el('div', null, [el('h3', { text: t('askTitle', { s: shop }) }), el('p', { class: 'muted small', text: t('askEngine') })])]), msgs.length ? clear : null]);
      box.appendChild(el('div', { class: 'card ask-card' }, [head, list, form]));
      requestAnimationFrame(scroll); setTimeout(scroll, 300);
      if (!('ontouchstart' in window)) input.focus();
      IZ.askNow = ask; // for tests
    }
  };

  /* Re-ask the questions of this session (after a reload or a language change) so answers use fresh data */
  async function restore(qs) {
    restoring = true;
    msgs = []; ctx = {};
    for (const q of qs) { const a = await IZ.assistant.ask(q, ctx); ctx = a.ctx || {}; msgs.push({ q, a }); }
    restoring = false;
    if (IZ.state.view === 'ask') IZ.refresh();
  }
})(window);
