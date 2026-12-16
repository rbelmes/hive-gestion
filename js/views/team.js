/* Hive Gestión · Empleados: headcount, labour cost, store productivity, absences and workload by hour. */
(function (root) {
  'use strict';
  const IZ = root.IZ;
  const el = IZ.el, t = IZ.t, f = IZ.f, D = IZ.date;
  const SS = 0.319; // approximate employer social security rate (Spain)
  let showFormer = false;

  IZ.views.team = {
    channel: false,
    render(box) {
      const p = IZ.period();
      const lang = IZ.lang;
      const emps = IZ.q(`SELECT e.*, (SELECT COUNT(*) FROM sales s WHERE s.employee_id = e.id AND s.day BETWEEN ? AND ?) AS tickets,
          (SELECT COALESCE(SUM(net),0) FROM sales s WHERE s.employee_id = e.id AND s.day BETWEEN ? AND ?) AS net,
          (SELECT COALESCE(SUM(MIN(julianday(a.end_date), julianday(?)) - MAX(julianday(a.start_date), julianday(?)) + 1), 0) FROM absences a
             WHERE a.employee_id = e.id AND a.end_date >= ? AND a.start_date <= ? AND a.type != 'vacation') AS abs_days
        FROM employees e ORDER BY e.end_date IS NOT NULL, e.department, e.hire_date`, [p.from, p.to, p.from, p.to, p.to, p.from, p.from, p.to])
        .map((e) => Object.assign(e, {
          name: e.first_name + ' ' + e.last_name, role_t: lang === 'en' ? e.role_en : e.role_es,
          tenure: D.diff(e.hire_date, e.end_date || IZ.ctx.asOf) / 365.25, cost: e.gross_salary_year * (1 + SS), active: !e.end_date || e.end_date >= IZ.ctx.asOf
        }));
      const act = emps.filter((e) => e.active);
      const fte = act.reduce((a, e) => a + e.weekly_hours / 40, 0);
      const cost = act.reduce((a, e) => a + e.cost, 0);
      const pay = IZ.val("SELECT SUM(net) FROM expenses WHERE category IN ('payroll','social_security') AND day BETWEEN ? AND ?", [p.from, p.to]);
      const sales = IZ.val('SELECT SUM(net) FROM sales WHERE day BETWEEN ? AND ?', [p.from, p.to]);
      const sellers = act.filter((e) => e.sells_in_store);
      const storeNet = IZ.val("SELECT SUM(net) FROM sales WHERE channel = 'store' AND day BETWEEN ? AND ?", [p.from, p.to]);
      const absTotal = emps.reduce((a, e) => a + e.abs_days, 0);
      const ratio = sales ? pay / sales : null;

      box.appendChild(el('div', { class: 'kpis' }, [
        IZ.kpi(t('k_headcount'), f.num(act.length), { sub: t('fteN', { n: f.num(fte, 1) }), icon: 'team' }),
        IZ.kpi(t('k_labourCost'), f.eur(cost), { sub: t('labourCostHint') }),
        IZ.kpi(t('k_staffRatio'), f.pct(ratio), { sub: t('staffRatioHint', { m: f.pct(IZ.RULES.staffCostMax, 0) }), title: t('staffRatioTitle') }),
        IZ.kpi(t('k_salesPerSeller'), f.eur(sellers.length ? storeNet / sellers.reduce((a, e) => a + e.weekly_hours / 40, 0) : null), { sub: t('perStoreFte') }),
        IZ.kpi(t('k_absence'), f.num(absTotal) + ' ' + t('days'), { sub: t('absenceHint') }),
        IZ.kpi(t('k_tenure'), f.num(act.reduce((a, e) => a + e.tenure, 0) / (act.length || 1), 1) + ' ' + t('years'), { sub: t('avgTenure') })
      ]));

      /* Sellers ranking */
      const sNode = IZ.charts.node();
      const sRows = emps.filter((e) => e.sells_in_store && e.tickets > 0).sort((a, b) => b.net - a.net);
      /* Workload: average store tickets per hour, weekdays vs Saturday */
      const hours = [10, 11, 12, 13, 17, 18, 19, 20];
      const wl = IZ.q(`SELECT CASE WHEN strftime('%w', day) = '6' THEN 'sat' ELSE 'wk' END AS g, hour, COUNT(*) AS n, COUNT(DISTINCT day) AS d
        FROM sales WHERE channel = 'store' AND day BETWEEN ? AND ? GROUP BY 1, 2`, [p.from, p.to]);
      const days = IZ.q(`SELECT CASE WHEN strftime('%w', day) = '6' THEN 'sat' ELSE 'wk' END AS g, COUNT(DISTINCT day) AS d FROM sales WHERE channel = 'store' AND day BETWEEN ? AND ? GROUP BY 1`, [p.from, p.to]);
      const dm = {}; days.forEach((r) => { dm[r.g] = r.d; });
      const wm = { sat: {}, wk: {} }; wl.forEach((r) => { wm[r.g][r.hour] = r.n / (dm[r.g] || 1); });
      const wNode = IZ.charts.node();
      box.appendChild(el('div', { class: 'grid g2' }, [
        IZ.card(t('salesBySeller'), t('salesBySellerSub'), sNode),
        IZ.card(t('workload'), t('workloadSub'), el('div', null, [wNode, el('p', { class: 'muted small', text: t('workloadHint') })]))
      ]));

      /* Labour cost by month */
      const months = IZ.buckets(p.from, p.to, 'month');
      const lc = IZ.q(`SELECT substr(day, 1, 7) AS k, SUM(CASE WHEN category = 'payroll' THEN net ELSE 0 END) AS pay, SUM(CASE WHEN category = 'social_security' THEN net ELSE 0 END) AS ss
        FROM expenses WHERE category IN ('payroll','social_security') AND day BETWEEN ? AND ? GROUP BY 1`, [p.from, p.to]);
      const lm = {}; lc.forEach((r) => { lm[r.k] = r; });
      const lNode = IZ.charts.node();
      /* Upcoming absences */
      const up = IZ.q(`SELECT a.start_date, a.end_date, a.type, a.days, e.first_name || ' ' || e.last_name AS name FROM absences a JOIN employees e ON e.id = a.employee_id
        WHERE a.end_date >= ? AND a.start_date <= ? ORDER BY a.start_date LIMIT 40`, [IZ.ctx.asOf, D.add(IZ.ctx.asOf, 60)]);
      box.appendChild(el('div', { class: 'grid g2' }, [
        IZ.card(t('labourByMonth'), t('labourByMonthSub'), lNode),
        IZ.card(t('upcomingAbsences'), t('next60'), IZ.table({ rows: up, pageSize: 7, sort: 'start_date', dir: 'asc', columns: [
          { key: 'name', label: t('employee') }, { key: 'type', label: t('type'), fmt: (v) => IZ.pill(v === 'sick_leave' ? 'warn' : v === 'vacation' ? 'good' : 'info', t('abs_' + v)) },
          { key: 'start_date', label: t('from'), fmt: (v) => f.date(v) }, { key: 'end_date', label: t('to'), fmt: (v) => f.date(v) }, { key: 'days', label: t('workdays'), num: true }
        ] }))
      ]));

      const toggle = IZ.btn(showFormer ? t('hideFormer') : t('showFormer'), { sm: true, onclick: () => { showFormer = !showFormer; IZ.refresh(); } });
      box.appendChild(IZ.card(t('staff'), t('staffSub'), IZ.table({
        rows: showFormer ? emps : act, search: true, searchKeys: ['name', 'role_t', 'department'], pageSize: 20, sort: 'department', dir: 'asc', tools: [toggle],
        columns: [
          { key: 'name', label: t('employee'), fmt: (v, r) => el('span', null, [v + ' ', !r.active ? IZ.pill('neutral', t('former')) : null]) },
          { key: 'role_t', label: t('role'), wrap: true }, { key: 'department', label: t('department'), fmt: (v) => t('dep_' + v) },
          { key: 'hire_date', label: t('hireDate'), fmt: (v) => f.date(v) }, { key: 'tenure', label: t('tenure'), num: true, fmt: (v) => f.num(v, 1) + ' ' + t('yearsShort') },
          { key: 'contract', label: t('contract'), fmt: (v) => t('ct_' + v) }, { key: 'weekly_hours', label: t('hoursWeek'), num: true },
          { key: 'gross_salary_year', label: t('grossSalary'), num: true, fmt: (v) => f.eur(v) }, { key: 'cost', label: t('companyCost'), num: true, fmt: (v) => f.eur(v) },
          { key: 'tickets', label: t('ticketsServed'), num: true, fmt: (v, r) => (r.sells_in_store ? f.num(v) : '–') },
          { key: 'abs_days', label: t('absenceDays'), num: true, fmt: (v) => f.num(v) }
        ]
      })));
      box.appendChild(el('p', { class: 'muted small', text: t('teamNote') }));

      IZ.charts.hbar(sNode, { labels: sRows.map((e) => e.name), values: sRows.map((e) => e.net), fmt: f.eur, labelFmt: f.eurK, extra: sRows.map((e) => t('ticketsN', { n: f.num(e.tickets) }) + ' · ' + t('avgTicketNet') + ' ' + f.eur2(e.tickets ? e.net / e.tickets : 0)), right: 60 });
      IZ.charts.bar(wNode, { x: hours.map((h) => h + ':00'), fmt: (v) => t('ticketsPerHour', { n: f.num(v, 1) }), yFmt: (v) => f.num(v), series: [
        { name: t('monFri'), data: hours.map((h) => Math.round((wm.wk[h] || 0) * 10) / 10), color: IZ.charts.PAL[0] },
        { name: t('saturday'), data: hours.map((h) => Math.round((wm.sat[h] || 0) * 10) / 10), color: IZ.charts.PAL[2] }
      ] });
      IZ.charts.bar(lNode, { x: months.map((k) => f.month(k)), stack: true, series: [
        { name: t('payroll'), data: months.map((k) => (lm[k] ? lm[k].pay : 0)), color: IZ.charts.PAL[0] },
        { name: t('socialSecurity'), data: months.map((k) => (lm[k] ? lm[k].ss : 0)), color: IZ.charts.PAL[1] }
      ] });
    }
  };
})(window);
