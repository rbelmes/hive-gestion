/* Hive Gestión · chart helpers on top of ECharts.
   Categorical palette validated with the dataviz validator (light surface, 8 slots, fixed order):
   CVD worst adjacent ΔE 15.5, normal-vision ΔE ≥ 15. Ochre (slot 5) is below 3:1 contrast, so
   it is only used with direct labels or a tooltip. Prior-year series always use neutral grey. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const PAL = ['#2e8b57', '#3b7dd8', '#e07a2e', '#b4588f', '#c99a06', '#00a3a3', '#7a5cd6', '#d64545'];
  const C = {
    ink: '#1d2a23', ink2: '#56635c', grid: '#ece8de', axis: '#cfc8b8',
    prior: '#b9b3a6', store: PAL[0], online: PAL[1], good: '#0aac23', warn: '#fbb315', bad: '#dc3c3d',
    seq: ['#e4f1e9', '#b9dcc6', '#86c29e', '#53a777', '#2e8b57', '#1f6b42', '#154d30']
  };
  const live = new Set();
  let ro = null;
  if (root.ResizeObserver) {
    ro = new ResizeObserver((entries) => entries.forEach((e) => { const c = root.echarts.getInstanceByDom(e.target); if (c) c.resize(); }));
  }

  const font = "Nunito, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const tooltipBase = {
    backgroundColor: '#fff', borderColor: '#e5e0d4', borderWidth: 1, padding: [8, 11],
    textStyle: { color: C.ink, fontFamily: font, fontSize: 12 }, extraCssText: 'box-shadow:0 6px 24px rgba(23,59,45,.12);border-radius:10px;'
  };
  const axisCommon = {
    axisLine: { lineStyle: { color: C.axis } }, axisTick: { show: false },
    axisLabel: { color: C.ink2, fontFamily: font, fontSize: 11, hideOverlap: true },
    splitLine: { lineStyle: { color: C.grid } }
  };
  const legendBase = { top: 0, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 8, itemGap: 16, textStyle: { color: C.ink2, fontFamily: font, fontSize: 12 }, type: 'scroll' };

  function make(node, option) {
    const old = root.echarts.getInstanceByDom(node);
    if (old) old.dispose();
    const c = root.echarts.init(node, null, { renderer: 'canvas' });
    option.textStyle = { fontFamily: font };
    option.animationDuration = 450;
    c.setOption(option);
    live.add(node);
    if (ro) ro.observe(node);
    return c;
  }
  function dot(color) { return '<span style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:' + color + '"></span>'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

  IZ.charts = {
    PAL, C,
    disposeIn(container) {
      container.querySelectorAll('.chart').forEach((n) => { const c = root.echarts.getInstanceByDom(n); if (c) c.dispose(); if (ro) ro.unobserve(n); live.delete(n); });
    },
    disposeAll() { live.forEach((n) => { const c = root.echarts.getInstanceByDom(n); if (c) c.dispose(); if (ro) ro.unobserve(n); }); live.clear(); },
    node(cls) { return IZ.el('div', { class: 'chart' + (cls ? ' ' + cls : ''), role: 'img' }); },

    /* Lines over a category axis (months, days). series: [{name, data, color, prior:true, area:true}] */
    line(node, cfg) {
      const fmt = cfg.fmt || IZ.f.eur;
      const many = cfg.series.length > 1;
      node.setAttribute('aria-label', cfg.aria || cfg.series.map((s) => s.name).join(', '));
      return make(node, {
        color: cfg.series.map((s, i) => s.color || (s.prior ? C.prior : PAL[i])),
        legend: many ? Object.assign({}, legendBase) : undefined,
        grid: { left: 8, right: 16, top: many ? 34 : 14, bottom: 6, containLabel: true },
        tooltip: Object.assign({}, tooltipBase, {
          trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: C.axis } },
          formatter: (ps) => '<b>' + esc(cfg.tipLabel ? cfg.tipLabel(ps[0].dataIndex) : ps[0].axisValueLabel) + '</b><br>' + ps.map((p) => dot(p.color) + esc(p.seriesName) + ': <b>' + esc(p.value == null ? '–' : fmt(p.value)) + '</b>').join('<br>')
        }),
        xAxis: Object.assign({}, axisCommon, { type: 'category', data: cfg.x, boundaryGap: false, splitLine: { show: false }, axisLabel: Object.assign({}, axisCommon.axisLabel, { formatter: cfg.xFmt || undefined }) }),
        yAxis: Object.assign({}, axisCommon, { type: 'value', axisLine: { show: false }, axisLabel: Object.assign({}, axisCommon.axisLabel, { formatter: (v) => (cfg.yFmt || IZ.f.eurK)(v) }) }),
        series: cfg.series.map((s, i) => ({
          name: s.name, type: 'line', data: s.data, smooth: 0.25, symbol: 'circle', symbolSize: 6, showSymbol: cfg.x.length <= 18,
          lineStyle: { width: 2 }, z: s.prior ? 1 : 3,
          areaStyle: s.area ? { opacity: 0.1 } : undefined,
          endLabel: cfg.endLabels ? { show: true, formatter: (p) => fmt(p.value), color: C.ink2, fontSize: 11 } : undefined,
          emphasis: { focus: 'series' }
        }))
      });
    },

    /* Vertical bars; stack:true stacks series; 2 px gap between stacked segments. */
    bar(node, cfg) {
      const fmt = cfg.fmt || IZ.f.eur;
      const many = cfg.series.length > 1;
      node.setAttribute('aria-label', cfg.aria || cfg.series.map((s) => s.name).join(', '));
      return make(node, {
        color: cfg.series.map((s, i) => s.color || (s.prior ? C.prior : PAL[i])),
        legend: many ? Object.assign({}, legendBase) : undefined,
        grid: { left: 8, right: 12, top: many ? 34 : 14, bottom: 6, containLabel: true },
        tooltip: Object.assign({}, tooltipBase, {
          trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(46,139,87,.06)' } },
          formatter: (ps) => '<b>' + esc(ps[0].axisValueLabel) + '</b><br>' + ps.map((p) => dot(p.color) + esc(p.seriesName) + ': <b>' + esc(fmt(p.value)) + '</b>').join('<br>') + (cfg.stack && ps.length > 1 ? '<br>' + esc(IZ.t('total')) + ': <b>' + esc(fmt(ps.reduce((a, p) => a + (p.value || 0), 0))) + '</b>' : '')
        }),
        xAxis: Object.assign({}, axisCommon, { type: 'category', data: cfg.x, splitLine: { show: false }, axisLabel: Object.assign({}, axisCommon.axisLabel, { interval: cfg.interval, formatter: cfg.xFmt || undefined }) }),
        yAxis: Object.assign({}, axisCommon, { type: 'value', axisLine: { show: false }, axisLabel: Object.assign({}, axisCommon.axisLabel, { formatter: (v) => (cfg.yFmt || IZ.f.eurK)(v) }) }),
        series: cfg.series.map((s) => ({
          name: s.name, type: 'bar', data: s.data, stack: cfg.stack ? 'a' : undefined, barMaxWidth: 26, barGap: '12%',
          itemStyle: { borderRadius: cfg.stack ? 0 : [4, 4, 0, 0], borderColor: '#fff', borderWidth: cfg.stack ? 1 : 0 },
          emphasis: { focus: 'series' }
        }))
      });
    },

    /* Horizontal ranking: names left, value at the end of the bar; height grows with rows so labels never overlap. */
    hbar(node, cfg) {
      const n = cfg.labels.length;
      node.style.height = Math.max(cfg.minHeight || 220, n * (cfg.rowH || 30) + 30) + 'px';
      node.setAttribute('aria-label', cfg.aria || '');
      const fmt = cfg.fmt || IZ.f.eur;
      const narrow = (node.clientWidth || 600) < 480;
      const maxLabel = narrow ? Math.min(cfg.maxLabel || 34, 16) : (cfg.maxLabel || 34);
      const labels = cfg.labels.slice().reverse();
      const values = cfg.values.slice().reverse();
      const extra = cfg.extra ? cfg.extra.slice().reverse() : null;
      return make(node, {
        grid: { left: 6, right: narrow ? Math.min(cfg.right || 90, 56) : (cfg.right || 90), top: 4, bottom: 4, containLabel: true },
        tooltip: Object.assign({}, tooltipBase, {
          trigger: 'item',
          formatter: (p) => '<b>' + esc(labels[p.dataIndex]) + '</b><br>' + esc(fmt(p.value)) + (extra ? '<br><span style="color:#56635c">' + esc(extra[p.dataIndex]) + '</span>' : '')
        }),
        xAxis: { type: 'value', show: false, max: (v) => v.max * 1.02 },
        yAxis: Object.assign({}, axisCommon, {
          type: 'category', data: labels, axisLine: { show: false }, splitLine: { show: false },
          axisLabel: Object.assign({}, axisCommon.axisLabel, { hideOverlap: false, color: C.ink, fontSize: 12, formatter: (v) => (v.length > maxLabel ? v.slice(0, maxLabel - 1) + '…' : v) })
        }),
        series: [{
          type: 'bar', data: values.map((v, i) => ({ value: v, itemStyle: { color: cfg.colors ? cfg.colors.slice().reverse()[i] : (cfg.color || PAL[0]) } })),
          barMaxWidth: 16, itemStyle: { borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: 'right', color: C.ink2, fontSize: 11, fontFamily: font, formatter: (p) => (cfg.labelFmt || fmt)(p.value, n - 1 - p.dataIndex) },
          emphasis: { itemStyle: { opacity: 0.85 } }
        }]
      });
    },

    /* Weekday × hour heatmap with a single-hue sequential ramp. */
    heat(node, cfg) {
      node.setAttribute('aria-label', cfg.aria || '');
      const max = Math.max(1, ...cfg.data.map((d) => d[2]));
      return make(node, {
        grid: { left: 6, right: 10, top: 6, bottom: 46, containLabel: true },
        tooltip: Object.assign({}, tooltipBase, { formatter: (p) => '<b>' + esc(cfg.y[p.value[1]]) + ' · ' + esc(cfg.x[p.value[0]]) + '</b><br>' + esc((cfg.fmt || IZ.f.num)(p.value[2])) }),
        xAxis: Object.assign({}, axisCommon, { type: 'category', data: cfg.x, splitArea: { show: false }, axisLine: { show: false } }),
        yAxis: Object.assign({}, axisCommon, { type: 'category', data: cfg.y, axisLine: { show: false } }),
        visualMap: { min: 0, max, calculable: false, text: [(cfg.fmtShort || IZ.f.num)(max), '0'], textGap: 6, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 140, itemWidth: 10, inRange: { color: C.seq }, textStyle: { color: C.ink2, fontSize: 11 }, formatter: (v) => (cfg.fmt || IZ.f.num)(v) },
        series: [{ type: 'heatmap', data: cfg.data, itemStyle: { borderColor: '#fff', borderWidth: 2, borderRadius: 3 }, emphasis: { itemStyle: { borderColor: C.ink, borderWidth: 1 } } }]
      });
    },

    /* Part-to-whole with ≤ 5 parts: a single 100 % stacked horizontal bar with direct labels. */
    share(node, cfg) {
      node.style.height = (cfg.height || 92) + 'px';
      node.setAttribute('aria-label', cfg.aria || '');
      const total = cfg.values.reduce((a, b) => a + b, 0) || 1;
      return make(node, {
        grid: { left: 0, right: 0, top: 30, bottom: 0, containLabel: false },
        legend: Object.assign({}, legendBase, { data: cfg.labels }),
        tooltip: Object.assign({}, tooltipBase, { trigger: 'item', formatter: (p) => '<b>' + esc(p.seriesName) + '</b><br>' + esc((cfg.fmt || IZ.f.eur)(p.value)) + ' · ' + esc(IZ.f.pct(p.value / total)) }),
        xAxis: { type: 'value', show: false, max: total },
        yAxis: { type: 'category', show: false, data: [''] },
        series: cfg.labels.map((l, i) => ({
          name: l, type: 'bar', stack: 's', data: [cfg.values[i]], barWidth: 30, color: (cfg.colors || PAL)[i],
          itemStyle: { borderColor: '#fff', borderWidth: 2, borderRadius: i === 0 ? [6, 0, 0, 6] : i === cfg.labels.length - 1 ? [0, 6, 6, 0] : 0 },
          label: { show: cfg.values[i] / total > 0.07, color: (cfg.colors || PAL)[i] === PAL[4] ? '#0b0b0b' : '#fff', fontWeight: 700, fontSize: 12, formatter: () => IZ.f.pct(cfg.values[i] / total, 0) }
        }))
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
