/* ═══════════════════════════════════════════════════════════
   PhonePe Analytics Dashboard — OLAP Cube Engine
   Filters + Aggregates + Renders 10 Charts + 7 KPIs + Insights
   ═══════════════════════════════════════════════════════════ */

// ── Chart.js Global Config ──
Chart.defaults.color = '#9a94b8';
Chart.defaults.borderColor = 'rgba(255,255,255,0.04)';
Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.labels.usePointStyle = true;
Chart.defaults.plugins.legend.labels.pointStyleWidth = 10;
Chart.defaults.plugins.legend.labels.padding = 12;
Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(20,12,45,0.95)';
Chart.defaults.plugins.tooltip.borderColor = 'rgba(124,58,237,0.3)';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 12;
Chart.defaults.plugins.tooltip.cornerRadius = 10;
Chart.defaults.plugins.tooltip.titleFont = { weight: '600', size: 12 };
Chart.defaults.animation.duration = 600;
Chart.defaults.animation.easing = 'easeOutQuart';

// ── Palettes ──
const SVC_COLORS = { 'Money_Transfer': '#7c3aed', 'Recharge_Bills': '#06b6d4', 'Insurance': '#10b981', 'Loans': '#f59e0b' };
const SVC_LABELS = { 'Money_Transfer': 'Money Transfer', 'Recharge_Bills': 'Recharge & Bills', 'Insurance': 'Insurance', 'Loans': 'Loans' };
const STATUS_COLORS = { 'Successful': '#10b981', 'Failed': '#ef4444', 'Wrong PIN': '#ec4899', 'Server error': '#f97316', 'Insufficient amount': '#f59e0b' };
const SEG_COLORS = { 'Gen Z': '#06b6d4', 'Millennials': '#7c3aed', 'Gen X': '#f59e0b', 'Boomers': '#10b981' };
const Q_COLORS = ['#7c3aed', '#06b6d4', '#10b981', '#f59e0b'];
const TREEMAP_COLORS = ['#7c3aed','#6366f1','#3b82f6','#06b6d4','#14b8a6','#10b981','#84cc16','#f59e0b','#f97316','#ec4899','#8b5cf6','#a855f7','#0ea5e9','#22c55e','#eab308','#ef4444'];

// ── Helpers ──
function fmt(n) {
    if (n == null || isNaN(n)) return '—';
    if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e7) return (n / 1e7).toFixed(2) + ' Cr';
    if (Math.abs(n) >= 1e5) return (n / 1e5).toFixed(2) + ' L';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return n.toLocaleString('en-IN');
}
function fmtPct(n) { return n == null || isNaN(n) ? '—' : n.toFixed(1) + '%'; }
function monthName(m) {
    if (!m) return '—';
    const d = new Date(m + '-01');
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
function groupBy(arr, keyFn) {
    const map = {};
    arr.forEach(r => { const k = keyFn(r); (map[k] = map[k] || []).push(r); });
    return map;
}
function sumN(arr) { return arr.reduce((s, r) => s + r.n, 0); }
function sumAmt(arr) { return arr.reduce((s, r) => s + r.amt, 0); }
function sumU(arr) { return arr.reduce((s, r) => s + r.u, 0); }

// ── State ──
let DATA = null;
let charts = {};

function destroyCharts() {
    Object.values(charts).forEach(c => { if (c && c.destroy) c.destroy(); });
    charts = {};
}

// ═══════════════════════════════════════
//  INITIALIZATION
// ═══════════════════════════════════════
fetch('report_data.json')
    .then(r => r.json())
    .then(data => {
        DATA = data;
        populateFilters();
        attachFilterListeners();
        document.getElementById('loading-screen').classList.add('hidden');
        applyFilters();
    })
    .catch(err => {
        document.getElementById('loading-screen').innerHTML =
            '<div class="loader-container"><p style="color:#ef4444">Error loading data: ' + err.message + '</p></div>';
    });

// ── Populate Dropdowns ──
function populateFilters() {
    const m = DATA.meta;
    fillSelect('filter-month', m.months, v => monthName(v));
    fillSelect('filter-quarter', m.quarters);
    fillSelect('filter-status', m.statuses);
    fillSelect('filter-service', m.services, v => SVC_LABELS[v] || v);
    fillSelect('filter-stype', m.serviceTypes);
}

function fillSelect(id, values, labelFn) {
    const sel = document.getElementById(id);
    values.forEach(v => {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = labelFn ? labelFn(v) : v;
        sel.appendChild(opt);
    });
}

// ── Filter Event Listeners ──
function attachFilterListeners() {
    ['filter-month', 'filter-quarter', 'filter-status', 'filter-service', 'filter-stype'].forEach(id => {
        document.getElementById(id).addEventListener('change', () => {
            // Cascade: service -> service type
            if (id === 'filter-service') {
                updateServiceTypeOptions();
            }
            applyFilters();
        });
    });
}

function updateServiceTypeOptions() {
    const svc = document.getElementById('filter-service').value;
    const stSel = document.getElementById('filter-stype');
    const current = stSel.value;
    stSel.innerHTML = '<option value="all">All Types</option>';
    const types = svc === 'all' ? DATA.meta.serviceTypes : (DATA.meta.serviceTypeMap[svc] || []);
    types.forEach(t => {
        const opt = document.createElement('option');
        opt.value = t; opt.textContent = t;
        stSel.appendChild(opt);
    });
    // Restore selection if still valid
    if (types.includes(current)) stSel.value = current;
    else stSel.value = 'all';
}

// ═══════════════════════════════════════
//  CORE: Filter cube + Re-render
// ═══════════════════════════════════════
function getFilters() {
    return {
        month: document.getElementById('filter-month').value,
        quarter: document.getElementById('filter-quarter').value,
        status: document.getElementById('filter-status').value,
        service: document.getElementById('filter-service').value,
        stype: document.getElementById('filter-stype').value,
    };
}

function filterCube(cube, f) {
    return cube.filter(r => {
        if (f.month !== 'all' && r.m !== f.month) return false;
        if (f.quarter !== 'all' && r.q !== f.quarter) return false;
        if (f.status !== 'all' && r.st !== f.status) return false;
        if (f.service !== 'all' && r.sv !== f.service) return false;
        if (f.stype !== 'all' && r.svt !== f.stype) return false;
        return true;
    });
}

function applyFilters() {
    const f = getFilters();
    const filtered = filterCube(DATA.cube, f);
    const filteredReasons = DATA.reasons.filter(r => {
        if (f.month !== 'all' && r.m !== f.month) return false;
        if (f.quarter !== 'all' && r.q !== f.quarter) return false;
        if (f.status !== 'all' && r.st !== f.status) return false;
        if (f.service !== 'all' && r.sv !== f.service) return false;
        return true;
    });

    destroyCharts();
    renderKPIs(filtered, f);
    renderCharts(filtered, f);
    renderInsights(filtered, f);
    renderTreemap(filtered);
    renderFailReasons(filteredReasons);
}

// ═══════════════════════════════════════
//  KPIs
// ═══════════════════════════════════════
function renderKPIs(filtered, f) {
    const totalTxns = sumN(filtered);
    const totalAmt = sumAmt(filtered);
    const totalUsers = sumU(filtered);
    const successTxns = sumN(filtered.filter(r => r.st === 'Successful'));
    const rate = totalTxns > 0 ? (successTxns / totalTxns * 100) : 0;

    document.getElementById('kpi-txns').textContent = fmt(totalTxns);
    document.getElementById('kpi-value').textContent = fmt(totalAmt);
    document.getElementById('kpi-users').textContent = fmt(totalUsers);
    document.getElementById('kpi-success').textContent = fmt(successTxns);
    document.getElementById('kpi-rate').textContent = fmtPct(rate);

    // MOM Growth: compare latest two months within filtered data
    const byMonth = groupBy(filtered, r => r.m);
    const months = Object.keys(byMonth).sort();
    if (months.length >= 2) {
        const currM = f.month !== 'all' ? f.month : months[months.length - 1];
        const currIdx = months.indexOf(currM);
        const prevM = currIdx > 0 ? months[currIdx - 1] : null;

        if (prevM && byMonth[currM] && byMonth[prevM]) {
            const currTxn = sumN(byMonth[currM]);
            const prevTxn = sumN(byMonth[prevM]);
            const currVal = sumAmt(byMonth[currM]);
            const prevVal = sumAmt(byMonth[prevM]);
            const momTxn = prevTxn > 0 ? ((currTxn - prevTxn) / prevTxn * 100) : 0;
            const momVal = prevVal > 0 ? ((currVal - prevVal) / prevVal * 100) : 0;
            document.getElementById('kpi-mom-txn').textContent = (momTxn >= 0 ? '+' : '') + momTxn.toFixed(1) + '%';
            document.getElementById('kpi-mom-txn').style.color = momTxn >= 0 ? '#10b981' : '#ef4444';
            document.getElementById('kpi-mom-val').textContent = (momVal >= 0 ? '+' : '') + momVal.toFixed(1) + '%';
            document.getElementById('kpi-mom-val').style.color = momVal >= 0 ? '#10b981' : '#ef4444';
        } else {
            document.getElementById('kpi-mom-txn').textContent = 'N/A';
            document.getElementById('kpi-mom-val').textContent = 'N/A';
        }
    } else {
        document.getElementById('kpi-mom-txn').textContent = 'N/A';
        document.getElementById('kpi-mom-val').textContent = 'N/A';
    }
}

// ═══════════════════════════════════════
//  CHARTS
// ═══════════════════════════════════════
function renderCharts(filtered, f) {
    const months = DATA.meta.months;
    const byMonth = groupBy(filtered, r => r.m);

    // 1. Transactions Over Time (Line)
    const txnByMonth = months.map(m => sumN(byMonth[m] || []));
    charts.txnTime = new Chart(document.getElementById('chart-txn-time'), {
        type: 'line',
        data: {
            labels: months.map(monthName),
            datasets: [{
                label: 'Transactions', data: txnByMonth,
                borderColor: '#7c3aed', backgroundColor: makeGradient('chart-txn-time', '#7c3aed', 0.3, 0),
                fill: true, tension: 0.4, pointRadius: 4, pointHoverRadius: 7,
                pointBackgroundColor: '#7c3aed', pointBorderColor: '#0a0618', pointBorderWidth: 2, borderWidth: 2.5,
            }]
        },
        options: lineOpts(v => fmt(v))
    });

    // 2. Transaction Value Trend (Area)
    const valByMonth = months.map(m => sumAmt(byMonth[m] || []));
    charts.valTrend = new Chart(document.getElementById('chart-val-trend'), {
        type: 'line',
        data: {
            labels: months.map(monthName),
            datasets: [{
                label: 'Value', data: valByMonth,
                borderColor: '#06b6d4', backgroundColor: makeGradient('chart-val-trend', '#06b6d4', 0.25, 0),
                fill: true, tension: 0.4, pointRadius: 4, pointHoverRadius: 7,
                pointBackgroundColor: '#06b6d4', pointBorderColor: '#0a0618', pointBorderWidth: 2, borderWidth: 2.5,
            }]
        },
        options: lineOpts(v => fmt(v))
    });

    // 3. Service-wise Transaction Value (Horizontal Bar)
    const bySvc = groupBy(filtered, r => r.sv);
    const svcKeys = DATA.meta.services;
    charts.svcBar = new Chart(document.getElementById('chart-service-bar'), {
        type: 'bar',
        data: {
            labels: svcKeys.map(s => SVC_LABELS[s] || s),
            datasets: [{
                data: svcKeys.map(s => sumAmt(bySvc[s] || [])),
                backgroundColor: svcKeys.map(s => (SVC_COLORS[s] || '#6366f1') + 'bb'),
                borderColor: svcKeys.map(s => SVC_COLORS[s] || '#6366f1'),
                borderWidth: 1.5, borderRadius: 6,
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false, indexAxis: 'y',
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' ' + fmt(ctx.parsed.x) } } },
            scales: {
                x: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: v => fmt(v), font: { size: 10 } } },
                y: { grid: { display: false }, ticks: { font: { size: 11 } } }
            }
        }
    });

    // 5. Payment Status Distribution (Donut)
    const byStatus = groupBy(filtered, r => r.st);
    const stKeys = Object.keys(byStatus).sort((a, b) => sumN(byStatus[b]) - sumN(byStatus[a]));
    charts.statusDonut = new Chart(document.getElementById('chart-status-donut'), {
        type: 'doughnut',
        data: {
            labels: stKeys,
            datasets: [{ data: stKeys.map(s => sumN(byStatus[s])), backgroundColor: stKeys.map(s => STATUS_COLORS[s] || '#64748b'), borderWidth: 0, hoverOffset: 10 }]
        },
        options: donutOpts()
    });

    // 7. Age Segment Contribution (Donut)
    const bySeg = groupBy(filtered, r => r.seg);
    const segKeys = DATA.meta.segments.filter(s => bySeg[s]);
    charts.ageDonut = new Chart(document.getElementById('chart-age-donut'), {
        type: 'doughnut',
        data: {
            labels: segKeys,
            datasets: [{ data: segKeys.map(s => sumN(bySeg[s] || [])), backgroundColor: segKeys.map(s => SEG_COLORS[s] || '#6366f1'), borderWidth: 0, hoverOffset: 10 }]
        },
        options: donutOpts()
    });

    // 8. Monthly Transaction Analysis (Clustered Column)
    const successByMonth = months.map(m => sumN((byMonth[m] || []).filter(r => r.st === 'Successful')));
    const failByMonth = months.map(m => sumN((byMonth[m] || []).filter(r => r.st !== 'Successful')));
    charts.monthlyBar = new Chart(document.getElementById('chart-monthly-bar'), {
        type: 'bar',
        data: {
            labels: months.map(monthName),
            datasets: [
                { label: 'Successful', data: successByMonth, backgroundColor: '#10b981aa', borderColor: '#10b981', borderWidth: 1, borderRadius: 4 },
                { label: 'Failed', data: failByMonth, backgroundColor: '#ef4444aa', borderColor: '#ef4444', borderWidth: 1, borderRadius: 4 },
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 9 }, maxRotation: 45 } },
                y: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: v => fmt(v), font: { size: 9 } } }
            }
        }
    });

    // 9. Weekday vs Weekend (Stacked Bar by month)
    const wdByMonth = months.map(m => sumN((byMonth[m] || []).filter(r => r.wd === 'Weekday')));
    const weByMonth = months.map(m => sumN((byMonth[m] || []).filter(r => r.wd === 'Weekend')));
    charts.weekend = new Chart(document.getElementById('chart-weekend'), {
        type: 'bar',
        data: {
            labels: months.map(monthName),
            datasets: [
                { label: 'Weekday', data: wdByMonth, backgroundColor: '#6366f1aa', borderColor: '#6366f1', borderWidth: 1, borderRadius: 3 },
                { label: 'Weekend', data: weByMonth, backgroundColor: '#10b981aa', borderColor: '#10b981', borderWidth: 1, borderRadius: 3 },
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { font: { size: 10 } } } },
            scales: {
                x: { stacked: true, grid: { display: false }, ticks: { font: { size: 9 }, maxRotation: 45 } },
                y: { stacked: true, grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: v => fmt(v), font: { size: 9 } } }
            }
        }
    });

    // 10. Quarterly Performance (Column)
    const byQ = groupBy(filtered, r => r.q);
    const qKeys = DATA.meta.quarters;
    charts.quarterly = new Chart(document.getElementById('chart-quarterly'), {
        type: 'bar',
        data: {
            labels: qKeys,
            datasets: [{
                label: 'Transaction Value',
                data: qKeys.map(q => sumAmt(byQ[q] || [])),
                backgroundColor: qKeys.map((_, i) => Q_COLORS[i] + 'aa'),
                borderColor: Q_COLORS, borderWidth: 1.5, borderRadius: 6,
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' Value: ' + fmt(ctx.parsed.y) } } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 12, weight: '600' } } },
                y: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: v => fmt(v), font: { size: 10 } } }
            }
        }
    });
}

// ── Treemap (Custom HTML) ──
function renderTreemap(filtered) {
    const container = document.getElementById('treemap');
    container.innerHTML = '';

    const byType = groupBy(filtered, r => r.svt);
    const items = Object.entries(byType)
        .map(([type, rows]) => ({ type, value: sumAmt(rows), count: sumN(rows) }))
        .sort((a, b) => b.value - a.value);

    const total = items.reduce((s, i) => s + i.value, 0);
    if (total === 0) return;

    items.forEach((item, idx) => {
        const pct = (item.value / total) * 100;
        if (pct < 1) return; // skip tiny slices
        const div = document.createElement('div');
        div.className = 'treemap-item';
        const color = TREEMAP_COLORS[idx % TREEMAP_COLORS.length];
        div.style.background = 'linear-gradient(135deg, ' + color + 'dd, ' + color + '88)';
        div.style.flexBasis = Math.max(pct * 2.5, 8) + '%';
        div.style.flexGrow = pct;
        div.style.height = Math.max(40, Math.min(pct * 4, 100)) + '%';
        div.innerHTML = '<span class="treemap-label">' + item.type + '</span><span class="treemap-val">' + fmt(item.value) + '</span>';
        div.title = item.type + '\nValue: ' + fmt(item.value) + '\nTxns: ' + fmt(item.count) + '\nShare: ' + pct.toFixed(1) + '%';
        container.appendChild(div);
    });
}

// ── Failure Reason Analysis ──
function renderFailReasons(filteredReasons) {
    const nonSuccess = filteredReasons.filter(r => r.r !== 'Successful');
    const byReason = {};
    nonSuccess.forEach(r => { byReason[r.r] = (byReason[r.r] || 0) + r.n; });
    const sorted = Object.entries(byReason).sort((a, b) => b[1] - a[1]);
    const labels = sorted.map(s => s[0]);
    const values = sorted.map(s => s[1]);
    const colors = ['#ef4444', '#f59e0b', '#f97316', '#ec4899', '#64748b', '#6366f1'];

    charts.failReason = new Chart(document.getElementById('chart-fail-reason'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                data: values,
                backgroundColor: labels.map((_, i) => (colors[i % colors.length]) + 'aa'),
                borderColor: labels.map((_, i) => colors[i % colors.length]),
                borderWidth: 1.5, borderRadius: 6,
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false, indexAxis: 'y',
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' ' + fmt(ctx.parsed.x) + ' transactions' } } },
            scales: {
                x: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: v => fmt(v), font: { size: 10 } } },
                y: { grid: { display: false }, ticks: { font: { size: 11 } } }
            }
        }
    });
}

// ═══════════════════════════════════════
//  INSIGHTS PANEL
// ═══════════════════════════════════════
function renderInsights(filtered, f) {
    const byMonth = groupBy(filtered, r => r.m);
    const months = Object.keys(byMonth).sort();

    // Highest Transaction Month
    let maxTxnMonth = '', maxTxn = 0;
    months.forEach(m => { const n = sumN(byMonth[m]); if (n > maxTxn) { maxTxn = n; maxTxnMonth = m; } });
    setInsight('ins-high-txn-month', monthName(maxTxnMonth), fmt(maxTxn) + ' transactions');

    // Highest Revenue Month
    let maxRevMonth = '', maxRev = 0;
    months.forEach(m => { const a = sumAmt(byMonth[m]); if (a > maxRev) { maxRev = a; maxRevMonth = m; } });
    setInsight('ins-high-rev-month', monthName(maxRevMonth), fmt(maxRev));

    // Most Used Service
    const bySvc = groupBy(filtered, r => r.sv);
    let maxSvc = '', maxSvcN = 0;
    Object.entries(bySvc).forEach(([s, rows]) => { const n = sumN(rows); if (n > maxSvcN) { maxSvcN = n; maxSvc = s; } });
    setInsight('ins-most-service', SVC_LABELS[maxSvc] || maxSvc, fmt(maxSvcN) + ' transactions');

    // Success Rate
    const totalN = sumN(filtered);
    const successN = sumN(filtered.filter(r => r.st === 'Successful'));
    const rate = totalN > 0 ? (successN / totalN * 100) : 0;
    setInsight('ins-success-rate', fmtPct(rate), fmt(successN) + ' / ' + fmt(totalN));

    // Total Failed
    const failN = sumN(filtered.filter(r => r.st !== 'Successful'));
    setInsight('ins-failed', fmt(failN), fmtPct(totalN > 0 ? failN / totalN * 100 : 0) + ' failure rate');

    // Fastest Growing Month (MOM%)
    let bestMOM = -Infinity, bestMOMMonth = '';
    for (let i = 1; i < months.length; i++) {
        const prev = sumN(byMonth[months[i - 1]]);
        const curr = sumN(byMonth[months[i]]);
        if (prev > 0) {
            const mom = (curr - prev) / prev * 100;
            if (mom > bestMOM) { bestMOM = mom; bestMOMMonth = months[i]; }
        }
    }
    setInsight('ins-fastest-growth', bestMOMMonth ? monthName(bestMOMMonth) : '—', bestMOM !== -Infinity ? (bestMOM >= 0 ? '+' : '') + bestMOM.toFixed(1) + '% MOM' : '');

    // Best Performing Quarter
    const byQ = groupBy(filtered, r => r.q);
    let bestQ = '', bestQVal = 0;
    Object.entries(byQ).forEach(([q, rows]) => { const a = sumAmt(rows); if (a > bestQVal) { bestQVal = a; bestQ = q; } });
    setInsight('ins-best-quarter', bestQ || '—', fmt(bestQVal) + ' revenue');
}

function setInsight(id, value, subtitle) {
    const card = document.getElementById(id);
    if (!card) return;
    card.querySelector('.insight-value').textContent = value || '—';
    // Add or update subtitle
    let sub = card.querySelector('.insight-sub');
    if (!sub) {
        sub = document.createElement('div');
        sub.className = 'insight-sub';
        card.appendChild(sub);
    }
    sub.textContent = subtitle || '';
}

// ═══════════════════════════════════════
//  UTILITY: Chart option presets
// ═══════════════════════════════════════
function lineOpts(tickFmt) {
    return {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' ' + fmt(ctx.parsed.y) } } },
        scales: {
            x: { grid: { display: false }, ticks: { font: { size: 9 }, maxRotation: 45 } },
            y: { grid: { color: 'rgba(255,255,255,0.03)' }, ticks: { callback: tickFmt, font: { size: 9 } } }
        },
        interaction: { intersect: false, mode: 'index' }
    };
}

function donutOpts() {
    return {
        responsive: true, maintainAspectRatio: false, cutout: '60%',
        plugins: {
            legend: { position: 'bottom', labels: { font: { size: 10 }, padding: 10 } },
            tooltip: { callbacks: { label: ctx => {
                const ds = ctx.dataset.data;
                const total = ds.reduce((a, b) => a + b, 0);
                return ' ' + ctx.label + ': ' + fmt(ctx.parsed) + ' (' + (total > 0 ? (ctx.parsed / total * 100).toFixed(1) : 0) + '%)';
            }}}
        }
    };
}

function makeGradient(canvasId, hex, opFrom, opTo) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return hex;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height || 270);
    const [r, gn, b] = hex.replace('#', '').match(/.{2}/g).map(x => parseInt(x, 16));
    g.addColorStop(0, 'rgba(' + r + ',' + gn + ',' + b + ',' + opFrom + ')');
    g.addColorStop(1, 'rgba(' + r + ',' + gn + ',' + b + ',' + opTo + ')');
    return g;
}
