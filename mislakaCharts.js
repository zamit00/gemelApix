/*
 * mislakaCharts.js — לוח תובנות ויזואלי לתוצאות המסלקה.
 *
 * מציג: כרטיסי מדדים (KPI), התפלגות הצבירה לפי מוצר, היום מול גיל פרישה,
 * ופיזור לפי סוג מסלול השקעה. דורש Chart.js 4.
 *
 * עקרונות: עמודות אופקיות ממוינות (קל להשוות), גוון אחד לסדרה אחת,
 * תוויות ערך ישירות על כל עמודה, ציר אחד בלבד, תמיכה מלאה ב-RTL,
 * ו-tooltip בריחוף. הטבלאות הקיימות בדף משמשות כתצוגת הטבלה של הנתונים.
 */
(function (root) {
  'use strict';

  const COLORS = {
    series1: '#257de0',   // "היום" / סדרה יחידה
    series2: '#f47230',   // "בגיל פרישה"
    text: '#1f2937',
    textMuted: '#6b7280',
    grid: '#e5e7eb',
  };
  const FONT = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";
  const MAX_TRACK_ROWS = 7;
  const charts = [];

  const ils = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 });
  const pct = v => (v > 0 && v < 0.1 ? '<0.1%' : `${v.toLocaleString('he-IL', { maximumFractionDigits: 1 })}%`);

  /** "1.28 מיליון" / "512 אלף" — לתוויות קצרות על העמודות ובציר (הסכומים בש"ח) */
  function compactIls(v) {
    const abs = Math.abs(v);
    if (abs >= 1e6) return `${(v / 1e6).toLocaleString('he-IL', { maximumFractionDigits: 2 })} מיליון`;
    if (abs >= 1e3) return `${Math.round(v / 1e3).toLocaleString('he-IL')} אלף`;
    return Math.round(v).toLocaleString('he-IL');
  }

  const isNarrow = () => (root.innerWidth || 1024) < 600;

  /** קיצור למסכים צרים: "1.3 מ׳" / "700 א׳" */
  function shortIls(v) {
    const abs = Math.abs(v);
    if (abs >= 1e6) return `${(v / 1e6).toLocaleString('he-IL', { maximumFractionDigits: 1 })} מ׳`;
    if (abs >= 1e3) return `${Math.round(v / 1e3).toLocaleString('he-IL')} א׳`;
    return Math.round(v).toLocaleString('he-IL');
  }
  const barLabel = v => (isNarrow() ? shortIls(v) : compactIls(v));

  function truncate(label, max) {
    const s = String(label);
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function prefersReducedMotion() {
    return root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ---------------- הכנת נתונים ---------------- */

  function productRows(sums, names) {
    return Object.keys(sums)
      .map(key => ({ key, name: names[key] || key, values: sums[key].map(Number) }))
      .filter(r => r.values[0] > 0)
      .sort((a, b) => b.values[0] - a.values[0]);
  }

  function trackRows(pathwaySummary, classify) {
    const totals = new Map();
    for (const item of pathwaySummary || []) {
      let type = 'אחר';
      try {
        const t = classify ? classify(item.shemMaslulHashkaa || '') : '';
        if (t && t !== 'לא ידוע') type = t;
      } catch (e) { /* סיווג לא קריטי */ }
      totals.set(type, (totals.get(type) || 0) + (Number(item.totalSchumTzvira) || 0));
    }
    let rows = Array.from(totals, ([name, value]) => ({ name, value })).filter(r => r.value > 0)
      .sort((a, b) => b.value - a.value);
    if (rows.length > MAX_TRACK_ROWS) {
      const rest = rows.slice(MAX_TRACK_ROWS - 1).reduce((s, r) => s + r.value, 0);
      rows = rows.slice(0, MAX_TRACK_ROWS - 1).filter(r => r.name !== 'אחר').concat({ name: 'אחר', value: rest });
    }
    return rows;
  }

  /* ---------------- Chart.js ---------------- */

  /** תוויות ערך בקצה כל עמודה (לא על כל נקודה — רק ערך העמודה). */
  const barValueLabels = {
    id: 'barValueLabels',
    afterDatasetsDraw(chart, _args, opts) {
      const { ctx } = chart;
      ctx.save();
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = COLORS.text;
      ctx.textBaseline = 'middle';
      const left = chart.chartArea.left;
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di);
        if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          const value = ds.data[i];
          if (!value) return;
          const label = opts.format ? opts.format(value, i, di) : barLabel(value);
          const width = ctx.measureText(label).width;
          const barLength = Math.abs(bar.base - bar.x);
          // RTL: העמודה גדלה שמאלה; התווית בקצה העמודה, ואם אין מקום — בתוך העמודה
          if (bar.x - 6 - width >= left || barLength < width + 12) {
            ctx.fillStyle = COLORS.text;
            ctx.textAlign = 'right';
            ctx.fillText(label, Math.max(bar.x - 6, left + width), bar.y);
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'left';
            ctx.fillText(label, bar.x + 6, bar.y);
          }
        });
      });
      ctx.restore();
    },
  };

  function baseOptions(extra) {
    const animate = !prefersReducedMotion();
    return Object.assign({
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      animation: animate ? { duration: 600, easing: 'easeOutQuart' } : false,
      layout: { padding: { left: 8, right: 4 } },
      interaction: { mode: 'nearest', axis: 'y', intersect: false },
      scales: {
        x: {
          reverse: true,                       // RTL
          beginAtZero: true,
          grace: (root.innerWidth || 1024) < 600 ? '45%' : '28%',   // מקום לתוויות הערך
          grid: { color: COLORS.grid, drawTicks: false },
          border: { display: false },
          ticks: { color: COLORS.textMuted, font: { family: FONT, size: 11 }, maxTicksLimit: isNarrow() ? 3 : 5, callback: v => barLabel(v) },
        },
        y: {
          position: 'right',
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: COLORS.text,
            font: { family: FONT, size: isNarrow() ? 11 : 13 },
            crossAlign: 'far',
            // במסך צר: שם מקוצר (השם המלא מופיע ב-tooltip)
            callback(value) { const l = this.getLabelForValue(value); return isNarrow() ? truncate(l, 14) : l; },
          },
          afterFit(scale) { if (isNarrow()) scale.width = Math.min(scale.width, scale.chart.width * 0.4); },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          rtl: true,
          textDirection: 'rtl',
          backgroundColor: 'rgba(17,24,39,0.92)',
          padding: 10,
          titleFont: { family: FONT, size: 13 },
          bodyFont: { family: FONT, size: 13 },
          boxPadding: 6,
        },
      },
    }, extra);
  }

  function makeBarDataset(label, data, color) {
    return {
      label,
      data,
      backgroundColor: color,
      hoverBackgroundColor: color,
      borderRadius: 4,
      borderSkipped: 'start',
      barThickness: 18,
      maxBarThickness: 22,
      categoryPercentage: 0.8,
      barPercentage: 0.9,
    };
  }

  function createChart(canvas, config) {
    if (!root.Chart || !canvas) return null;
    const existing = root.Chart.getChart(canvas);
    if (existing) existing.destroy();
    const chart = new root.Chart(canvas.getContext('2d'), config);
    charts.push(chart);
    return chart;
  }

  /* ---------------- DOM ---------------- */

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children || [])) if (c) node.appendChild(c);
    return node;
  }

  function kpiTile(label, value, note, tone) {
    return el('div', { class: 'mi-kpi' + (tone ? ' mi-kpi--' + tone : '') }, [
      el('span', { class: 'mi-kpi__label', text: label }),
      el('span', { class: 'mi-kpi__value', text: value }),
      note ? el('span', { class: 'mi-kpi__note', text: note }) : null,
    ]);
  }

  function chartCard(title, subtitle, rows, ariaLabel, legendItems) {
    const height = Math.max(160, rows * 44 + 40);
    const canvas = el('canvas', { role: 'img', 'aria-label': ariaLabel });
    const legend = legendItems ? el('ul', { class: 'mi-legend', 'aria-hidden': 'true' },
      legendItems.map(([name, color]) => {
        const swatch = el('span', { class: 'mi-legend__swatch' });
        swatch.style.background = color;
        return el('li', {}, [swatch, el('span', { text: name })]);
      })) : null;
    const wrap = el('div', { class: 'mi-chart' }, [canvas]);
    wrap.style.height = height + 'px';
    const card = el('section', { class: 'mi-card' }, [
      el('header', { class: 'mi-card__header' }, [
        el('h3', { class: 'mi-card__title', text: title }),
        subtitle ? el('p', { class: 'mi-card__subtitle', text: subtitle }) : null,
      ]),
      legend,
      wrap,
    ]);
    return { card, canvas };
  }

  /* ---------------- API ---------------- */

  /**
   * @param {{kpiHost:HTMLElement, chartsHost:HTMLElement}} hosts — מקומות ההצגה (התוכן הקודם יוחלף)
   * @param {{sums:Object, names:Object, pathwaySummary:Array, classifyTrack?:Function, accountsCount?:number}} data
   */
  function render(hosts, data) {
    destroy();
    const kpiHost = hosts.kpiHost;
    const host = hosts.chartsHost;
    kpiHost.innerHTML = '';
    host.innerHTML = '';
    const products = productRows(data.sums, data.names);
    const total = products.reduce((s, r) => s + r.values[0], 0);
    if (!total) {
      kpiHost.appendChild(el('p', { class: 'mi-empty', text: 'לא נמצאו יתרות להצגה בקבצים שהועלו.' }));
      return;
    }

    const projectedTotal = products.reduce((s, r) => s + (r.values[2] || 0), 0);
    const pensionTotal = products.reduce((s, r) => s + (r.values[3] || 0), 0);

    /* KPI */
    const kpis = el('div', { class: 'mi-kpis' }, [
      kpiTile('סך הצבירה היום', ils.format(total), `${products.length} סוגי מוצרים`, 'primary'),
      projectedTotal > 0 ? kpiTile('צבירה צפויה בגיל פרישה - מוצרי קצבה', ils.format(projectedTotal), 'לפי דיווח הגופים המנהלים') : null,
      pensionTotal > 0 ? kpiTile('קצבה חודשית צפויה', ils.format(pensionTotal), 'פנסיה וביטוח מנהלים') : null,
      data.accountsCount ? kpiTile('חשבונות פעילים עם יתרה', String(data.accountsCount), null) : null,
    ]);
    kpiHost.appendChild(kpis);

    const grid = el('div', { class: 'mi-grid' });
    host.appendChild(grid);

    /* 1. התפלגות לפי מוצר */
    {
      const { card, canvas } = chartCard('התפלגות הצבירה לפי מוצר', `סה"כ ${ils.format(total)} · סכומים בש"ח`, products.length,
        'התפלגות הצבירה לפי מוצר: ' + products.map(p => `${p.name} ${ils.format(p.values[0])}`).join(', '));
      grid.appendChild(card);
      createChart(canvas, {
        type: 'bar',
        data: { labels: products.map(p => p.name), datasets: [makeBarDataset('יתרה', products.map(p => p.values[0]), COLORS.series1)] },
        options: baseOptions({
          plugins: Object.assign(baseOptions().plugins, {
            barValueLabels: { format: v => isNarrow() ? pct((v / total) * 100) : `${compactIls(v)} · ${pct((v / total) * 100)}` },
            tooltip: Object.assign(baseOptions().plugins.tooltip, {
              callbacks: { label: c => ` ${ils.format(c.parsed.x)} (${pct((c.parsed.x / total) * 100)})` },
            }),
          }),
        }),
        plugins: [barValueLabels],
      });
    }

    /* 2. היום מול גיל פרישה */
    const projected = products.filter(p => p.values[2] > 0);
    if (projected.length) {
      const { card, canvas } = chartCard('היום מול גיל פרישה', 'צבירה נוכחית לעומת הצבירה הצפויה (כולל הפקדות עתידיות), בש"ח', projected.length * 1.6,
        'השוואת צבירה היום מול גיל פרישה: ' + projected.map(p => `${p.name}: היום ${ils.format(p.values[0])}, בפרישה ${ils.format(p.values[2])}`).join('; '),
        [['היום', COLORS.series1], ['בגיל פרישה', COLORS.series2]]);
      grid.appendChild(card);
      createChart(canvas, {
        type: 'bar',
        data: {
          labels: projected.map(p => p.name),
          datasets: [
            makeBarDataset('היום', projected.map(p => p.values[0]), COLORS.series1),
            makeBarDataset('בגיל פרישה', projected.map(p => p.values[2]), COLORS.series2),
          ],
        },
        options: baseOptions({
          plugins: Object.assign(baseOptions().plugins, {
            barValueLabels: {},
            tooltip: Object.assign(baseOptions().plugins.tooltip, {
              callbacks: { label: c => ` ${c.dataset.label}: ${ils.format(c.parsed.x)}` },
            }),
          }),
        }),
        plugins: [barValueLabels],
      });
    }

    /* 3. סוגי מסלולי השקעה */
    const tracks = trackRows(data.pathwaySummary, data.classifyTrack);
    const tracksTotal = tracks.reduce((s, r) => s + r.value, 0);
    if (tracks.length) {
      const { card, canvas } = chartCard('פיזור לפי סוג מסלול השקעה', 'הסכום המושקע בכל סוג מסלול, בכל המוצרים יחד', tracks.length,
        'פיזור לפי סוג מסלול השקעה: ' + tracks.map(t => `${t.name} ${ils.format(t.value)}`).join(', '));
      grid.appendChild(card);
      createChart(canvas, {
        type: 'bar',
        data: { labels: tracks.map(t => t.name), datasets: [makeBarDataset('צבירה במסלול', tracks.map(t => t.value), COLORS.series1)] },
        options: baseOptions({
          plugins: Object.assign(baseOptions().plugins, {
            barValueLabels: { format: v => pct((v / tracksTotal) * 100) },
            tooltip: Object.assign(baseOptions().plugins.tooltip, {
              callbacks: { label: c => ` ${ils.format(c.parsed.x)} (${pct((c.parsed.x / tracksTotal) * 100)})` },
            }),
          }),
        }),
        plugins: [barValueLabels],
      });
    }
  }

  function destroy() {
    while (charts.length) {
      const c = charts.pop();
      try { c.destroy(); } catch (e) { /* כבר הושמד */ }
    }
  }

  const api = { render, destroy, _test: { productRows, trackRows, compactIls } };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MislakaCharts = api;
})(typeof window !== 'undefined' ? window : globalThis);
