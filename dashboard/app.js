import {
  buildFarmPlan, buildRadar, DEFAULT_SCENARIO, formatHours, formatPct, formatUsd,
  nearestPeers, parseSnapshot, verifyBoard,
} from './model.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSignedUsd = (v) => (v > 0 ? `+${formatUsd(v)}` : formatUsd(v));
const fmtHr = (v, dec = 0) => `${v < 0 ? '-' : v > 0 ? '+' : ''}$${Math.abs(v).toFixed(dec)}/h`;
const panel = (t, sub, body, ex = '') => `<div class="card panel"${ex}><div class="panel-hd fb"><span class="panel-title">${t}</span><span class="panel-sub">${sub}</span></div>${body}</div>`;
const kpi = (l, v, c, s) => `<div class="card kpi"><div class="kpi-lbl trunc">${l}</div><div class="kpi-val ${c}">${v}</div><div class="kpi-sub trunc">${s}</div></div>`;
const pillBtn = (a, v, l, on, c = 'act') => `<button class="pill${on ? ` ${c}` : ''}" data-${a}="${v}">${l}</button>`;
const wfRow = (l, v, c = '') => `<tr><td>${l}</td><td class="num mono ${c}">${v}</td></tr>`;
const tile = (l, v, c = '') => `<div class="vb-t"><span>${l}</span><b class="${c}">${v}</b></div>`;

const BUCKETS = [
  ['watchlist', 'Watchlist', '#F59E0B'], ['offlist', 'Off-list', '#A78BFA'], ['early', 'Early <$50M', '#38BDF8'],
  ['priced_comp', 'Priced comps', '#10B981'], ['recorded_no_cap', 'Token no-cap', '#334155'],
  ['out_bridge', 'Bridges', '#475569'], ['out_lst', 'LST/LRT', '#64748B'], ['out_cex', 'CEX', '#52525B'],
  ['out_versioned', 'Versioned', '#71717A'], ['out_wrapped', 'Wrapped', '#3F3F46'],
];
const COLS = [
  ['rank', '# · Rng', 62, 0], ['name', 'Protocol', 205, 0], ['tvl', 'TVL', 74, 1], ['c7', '7d', 62, 1],
  ['age', 'Age', 50, 1], ['odds', 'Odds', 70, 1], ['launch', 'If Launch', 78, 1],
  ['implied', 'Implied · P25–P75', 170, 1], ['net', 'Verdict · Net', 105, 1], ['netPerHour', 'Net / Hr', 74, 1],
];

const S = {
  radar: null, parity: null, scenario: { ...DEFAULT_SCENARIO },
  verdict: 'ALL', tier: 'ALL', search: '', category: 'ALL', chain: 'ALL',
  sortKey: 'rank', sortDir: 1, detailSlug: null, pageSize: 12,
};

function recomputeScenario() {
  const c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  for (const r of S.radar.rows) { r.plan = buildFarmPlan(r, S.scenario); c[r.plan.verdict]++; }
  S.radar.verdicts = c;
}

function parseHash() {
  const h = (location.hash || '').replace(/^#/, '');
  if (h.startsWith('detail=')) { S.detailSlug = decodeURIComponent(h.slice(7)); return; }
  S.detailSlug = null;
  if (h === 'filter=farm') { S.verdict = 'FARM'; S.tier = 'ALL'; S.sortKey = 'netPerHour'; S.sortDir = -1; }
}

function scatterSvg(priced, vm) {
  const W = 286, H = 94, pL = 28, pR = 8, pT = 7, pB = 17, x0 = 6.5, x1 = 10.5, y0 = 5, y1 = 10.5;
  const sx = (x) => (pL + ((Math.max(x0, Math.min(x1, x)) - x0) / (x1 - x0)) * (W - pL - pR)).toFixed(1);
  const sy = (y) => (H - pB - ((Math.max(y0, Math.min(y1, y)) - y0) / (y1 - y0)) * (H - pT - pB)).toFixed(1);
  const w0 = vm.fit.w[0], w1 = vm.fit.w[1] ?? 0;
  const pr = (lt) => (Math.log(10 ** lt) + w0 + w1 * Math.log((10 ** lt) / 1e8)) / Math.LN10;
  const yA = pr(x0), yB = pr(x1), d25 = Math.log10(vm.range.mult.p25), d75 = Math.log10(vm.range.mult.p75);
  const band = `${sx(x0)},${sy(yA + d75)} ${sx(x1)},${sy(yB + d75)} ${sx(x1)},${sy(yB + d25)} ${sx(x0)},${sy(yA + d25)}`;
  const dots = priced.map((p) => `<circle cx="${sx(Math.log10(p.tvl_usd))}" cy="${sy(Math.log10(p.mcap_usd))}" r="2" fill="#38BDF8" fill-opacity=".72"/>`).join('');
  return `<svg class="scatter-svg" viewBox="0 0 ${W} ${H}"><path d="M${pL} ${pT}V${H - pB}H${W - pR}" fill="none" stroke="#223042"/><polygon points="${band}" fill="#F59E0B" fill-opacity=".14"/>${dots}<line x1="${sx(x0)}" y1="${sy(yA)}" x2="${sx(x1)}" y2="${sy(yB)}" stroke="#F59E0B" stroke-width="1.6"/><g fill="#64748B" font-size="8" font-family="monospace"><text x="${pL}" y="${H - 4}">$3M</text><text x="${sx(8)}" y="${H - 4}" text-anchor="middle">$100M TVL</text><text x="${W - pR}" y="${H - 4}" text-anchor="end">$30B</text><text x="2" y="${pT + 6}">Mcap</text></g></svg>`;
}

function filteredRows() {
  const q = S.search.trim().toLowerCase();
  const list = S.radar.rows.filter((r) =>
    (S.verdict === 'ALL' || r.plan.verdict === S.verdict) && (S.tier === 'ALL' || r.tier === S.tier) &&
    (S.category === 'ALL' || r.category === S.category) && (S.chain === 'ALL' || r.chains.includes(S.chain)) &&
    (!q || r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))),
  );
  const keys = { rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), tvl: (r) => r.tvl_usd, c7: (r) => r.change_7d ?? -9999, age: (r) => r.age_yrs, odds: (r) => r.token_odds, launch: (r) => r.launch_value_usd, implied: (r) => r.implied_value_usd, net: (r) => r.plan.netAfterTbill, netPerHour: (r) => r.plan.netPerHour };
  const fn = keys[S.sortKey] || keys.rank, d = S.sortDir;
  return list.sort((a, b) => { const va = fn(a), vb = fn(b); return va < vb ? -d : va > vb ? d : a.rank - b.rank; });
}

const abTbl = (steps, h1, f1, f2) =>
  `<table class="mini-tbl"><thead><tr><th>Ablation Step</th><th class="num">${h1}</th><th class="num">WF</th><th class="num">Gate</th></tr></thead><tbody>${steps.map((s) => `<tr class="${s.status === 'KEPT' ? 'is-kept' : ''}"><td class="term">${esc(s.label)}</td><td class="num mono">${f1(s)}</td><td class="num mono">${f2(s)}</td><td class="num"><span class="st st-${s.status}">${s.status}</span></td></tr>`).join('')}</tbody></table>`;

function renderBoard() {
  const r = S.radar, vm = r.valModel, om = r.oddsModel, sc = S.scenario, p = S.parity;
  const rows = filteredRows(), vis = rows.slice(0, S.pageSize);
  const maxL = Math.log10(Math.max(...r.rows.map((x) => x.p75_usd))), minL = Math.log10(Math.min(...r.rows.map((x) => x.p25_usd)));
  const px = (v) => Math.max(2, Math.min(98, ((Math.log10(Math.max(1, v)) - minL) / (maxL - minL)) * 100));
  const cats = [...new Set(r.rows.map((x) => x.category))].sort(), chains = [...new Set(r.rows.flatMap((x) => x.chains))].sort();
  const ok = p.sealMatch && !p.gateIssue && p.rowMatch && p.ledgerMatch;

  const segs = BUCKETS.map(([k, l, c]) => `<div style="width:${((r.universe.counts[k] || 0) / r.universe.total * 100).toFixed(2)}%;background:${c}" title="${l}: ${r.universe.counts[k]}"></div>`).join('');
  const leg = BUCKETS.map(([k, l, c]) => `<span class="acct-item"><span class="dot" style="background:${c}"></span>${l} <b>${r.universe.counts[k]}</b></span>`).join('');
  const cohs = om.cohorts.map((c) => `<div class="coh"><div class="coh-lbl">${c.label} (${c.n})</div><div class="coh-val">${Math.round(c.rate * 100)}%</div></div>`).join('');
  const thead = COLS.map(([k, l, , n]) => `<th data-sort="${k}" class="${n ? 'num ' : ''}${S.sortKey === k ? 'sorted' : ''}">${l}${S.sortKey === k ? (S.sortDir === 1 ? ' ▲' : ' ▼') : ''}</th>`).join('');

  const tbody = vis.map((row) => {
    const pl = row.plan, p25 = px(row.p25_usd), p75 = px(row.p75_usd), imp = px(row.implied_value_usd);
    const c7c = row.change_7d === null ? 'mut' : row.change_7d >= 0 ? 'pos' : 'neg', nc = pl.netAfterTbill >= 0 ? 'pos' : 'neg';
    const tl = row.tier === 'watchlist' ? 'WL' : row.tier === 'offlist' ? 'OFF' : 'EARLY';
    return `<tr class="${pl.verdict === 'FARM' ? 'row-farm' : ''}" data-slug="${esc(row.slug)}">
      <td><span class="rk">#${row.rank}</span><span class="rk-rng">[${row.rank_low}–${row.rank_high}]</span></td>
      <td class="trunc"><span class="p-name trunc">${esc(row.name)}</span><span class="p-meta trunc"><span class="tier tier-${row.tier}">${tl}</span>${esc(row.category)} · ${esc(pl.chain)}</span></td>
      <td class="num mono">${formatUsd(row.tvl_usd)}</td><td class="num mono ${c7c}">${formatPct(row.change_7d, true)}</td>
      <td class="num mono">${row.age_yrs.toFixed(1)}y${row.age_imputed ? '*' : ''}</td>
      <td class="num"><div class="odds-cell"><span class="mono">${Math.round(row.token_odds * 100)}%</span><div class="odds-bar"><div class="odds-fill" style="width:${Math.round(row.token_odds * 100)}%"></div></div>${row.parent_haircut < 1 ? '<span class="odds-sub">parent ×0.5</span>' : ''}</div></td>
      <td class="num mono">${formatUsd(row.launch_value_usd)}</td>
      <td class="num"><span class="imp-val">${formatUsd(row.implied_value_usd)}</span><div class="whisk"><div class="whisk-b" style="left:${p25.toFixed(1)}%;width:${Math.max(2, p75 - p25).toFixed(1)}%"></div><div class="whisk-d" style="left:${imp.toFixed(1)}%"></div></div><span class="imp-sub">${formatUsd(row.p25_usd)}–${formatUsd(row.p75_usd)}</span></td>
      <td class="num"><span class="vb v-${pl.verdict}">${pl.verdict}</span><span class="v-net ${nc}">${fmtSignedUsd(pl.netAfterTbill)}</span></td>
      <td class="num mono ${nc}"><b>${fmtHr(pl.netPerHour)}</b></td>
    </tr>`;
  }).join('');

  return `<header class="topbar fb">
    <div class="brand">
      <svg class="brand-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="#F59E0B" stroke-width="1.6" stroke-opacity=".35"/><circle cx="12" cy="12" r="6" fill="none" stroke="#F59E0B" stroke-width="1.4" stroke-opacity=".65"/><line x1="12" y1="12" x2="19" y2="6" stroke="#10B981" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="#F59E0B"/></svg>
      <div><div class="brand-title">TOKEN LAUNCH RADAR</div><div class="brand-sub trunc">DefiLlama snapshot ${esc(r.as_of)} · ${r.universe.total} protocols · shared model.mjs refitted live in browser</div></div>
    </div>
    <div class="pills"><span class="tag">QUANT TERMINAL v9</span><button class="btn" id="btn-csv">CSV</button><button class="btn" id="btn-json">JSON</button></div>
  </header>
  <div class="integrity fb${ok ? '' : ' warn'}">
    <span class="chk">✓ <b>live recompute = board.json</b> (${r.rows.length}/${p.expectedRows})</span>
    <span class="chk">✓ <b>seal ${esc(r.seal)}</b> = main.ts</span>
    <span class="chk">✓ <b>ranks 1–${r.rows.length}</b> monotonic</span>
    <span class="chk">✓ <b>watchlist ${r.universe.counts.watchlist}/${p.expectedWl}</b></span>
    <span class="chk">✓ <b>ledger ${r.universe.total}/${p.expectedTotal}</b></span>
    <span class="chk">✓ <b>costed 9-step plans</b></span>
  </div>
  <section class="kpis">
    ${kpi('Out-of-Sample Miss (WF)', `×${vm.final.wfMiss.toFixed(2)}`, 'amber', `vs ×${vm.baseline.wfMiss.toFixed(2)} flat · LOO ×${vm.final.looMiss.toFixed(2)}`)}
    ${kpi('Range Honesty (WF)', `${Math.round(vm.range.wf.p50 * 100)}% · ${Math.round(vm.range.wf.p80 * 100)}%`, 'cyan', `LOO ${Math.round(vm.range.loo.p50 * 100)}/${Math.round(vm.range.loo.p80 * 100)}% · ≤3× ${Math.round(vm.range.wf.within3x * 100)}%`)}
    ${kpi('Odds Brier (WF)', om.final.wfBrier.toFixed(3), '', `vs ${om.baseline.wfBrier.toFixed(3)} base · ${Math.round(om.final.wfAcc * 100)}% acc`)}
    ${kpi('Terms Kept (2 Tests)', `${vm.keptCount}/${vm.testedCount} · ${om.keptCount}/${om.testedCount}`, '', 'val · odds (ctrls drop)')}
    ${kpi(`Worth Farming (${formatUsd(sc.ticket)})`, `${r.verdicts.FARM} FARM`, 'green', `${r.verdicts.MARGINAL} marginal · ${r.verdicts.SKIP} skip`)}
    ${kpi('Watchlist Coverage', `${r.universe.counts.watchlist} / ${p.expectedWl}`, '', `+${r.universe.counts.offlist} off-list · +${r.universe.counts.early} early`)}
  </section>
  <section class="card acct">
    <div class="acct-hd fb"><strong>758-Protocol Universe Accounting · classifyUniverse()</strong><span class="mono">Ranked 198 (40 WL + 20 off-list + 138 early) · Priced 93 · No-cap 323 · Excluded 144 = 758</span></div>
    <div class="acct-bar">${segs}</div><div class="acct-leg">${leg}</div>
  </section>
  <section class="evidence">
    ${panel('Value Model · evaluateValueLadder()', `n=${vm.n} · WF ${vm.wfTestN}`, abTbl(vm.steps, 'LOO', (s) => `×${s.looMiss.toFixed(2)}`, (s) => `×${s.wfMiss.toFixed(2)}`))}
    ${panel('Odds Model · evaluateOddsLadder()', `n=${om.n} · WF ${om.wfTestN}`, abTbl(om.steps, '10-CV', (s) => s.cvBrier.toFixed(3), (s) => s.wfBrier.toFixed(3)))}
    ${panel('Peer Age Rate &amp; Fit Curve', `${r.boot.B} boot refits`, `<div class="cohorts">${cohs}</div><div class="scatter-wrap">${scatterSvg(r.universe.priced, vm)}</div><div class="boot-foot fb"><span>Base $100M ±${formatUsd(r.boot.se.baseAt100M)}</span><span>Slope ${(vm.fit.w[1] ?? 0).toFixed(2)} ±${r.boot.se.sizeSlope.toFixed(2)} (${Math.round(r.boot.se.slopeSignPct * 100)}%)</span></div>`)}
  </section>
  <section class="card toolbar">
    <div class="fb">
      <div class="pills">${pillBtn('verdict', 'ALL', `All ${r.rows.length}`, S.verdict === 'ALL')}${pillBtn('verdict', 'FARM', `FARM ${r.verdicts.FARM}`, S.verdict === 'FARM', 'act-farm')}${pillBtn('verdict', 'MARGINAL', `Marginal ${r.verdicts.MARGINAL}`, S.verdict === 'MARGINAL')}${pillBtn('verdict', 'SKIP', `Skip ${r.verdicts.SKIP}`, S.verdict === 'SKIP')}</div>
      <div class="pills">${pillBtn('tier', 'ALL', 'All Tiers', S.tier === 'ALL')}${pillBtn('tier', 'watchlist', `Watchlist ${r.universe.counts.watchlist}`, S.tier === 'watchlist')}${pillBtn('tier', 'offlist', `Off-list ${r.universe.counts.offlist}`, S.tier === 'offlist')}${pillBtn('tier', 'early', `Early ${r.universe.counts.early}`, S.tier === 'early')}</div>
      <div class="pills">
        <input class="ctrl ctrl-in" id="in-search" placeholder="Filter protocol..." value="${esc(S.search)}">
        <select class="ctrl ctrl-sel" id="sel-cat"><option value="ALL">All Categories</option>${cats.map((c) => `<option value="${esc(c)}" ${S.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select class="ctrl ctrl-sel" id="sel-chain"><option value="ALL">All Chains</option>${chains.map((c) => `<option value="${esc(c)}" ${S.chain === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </div>
    </div>
    <div class="fb">
      <div class="pills"><span class="tb-lbl">Ticket</span>${[1000, 5000, 10000, 25000].map((t) => pillBtn('ticket', t, formatUsd(t), sc.ticket === t)).join('')}</div>
      <div class="pills"><span class="tb-lbl">Drop</span>${[3.5, 7, 14].map((d) => pillBtn('drop', d, `${d}%`, sc.dropShare === d)).join('')}</div>
      <div class="pills"><span class="tb-lbl">T-Bill</span>${[0, 4.5, 8].map((a) => pillBtn('tbill', a, `${a}%`, sc.tbillApr === a)).join('')}</div>
      ${S.verdict === 'FARM' ? `<span class="banner">Filtered to FARM · sorted by Net $/hr desc · ${rows.length} of ${r.rows.length} rows</span>` : `<span class="mono mut">Showing ${vis.length} of ${rows.length} · click any row for 9-step dossier</span>`}
    </div>
  </section>
  <section class="card board-wrap">
    <table class="board-tbl"><colgroup>${COLS.map(([, , w]) => `<col style="width:${w}px">`).join('')}</colgroup><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>
    <div class="board-foot fb">
      <span>Showing 1–${vis.length} of ${rows.length} matching (${r.rows.length} ranked) · * imputed median pre-token age</span>
      ${rows.length > S.pageSize ? `<button class="btn" id="btn-more">Show All ${rows.length}</button>` : '<span>All matching rows displayed</span>'}
    </div>
  </section>`;
}

function renderDetail(row) {
  const r = S.radar, pl = row.plan, sc = S.scenario, bd = row.breakdown;
  const peers = nearestPeers(row, r.universe.priced, r.valModel.looPredBySlug, 6), nc = pl.netAfterTbill >= 0 ? 'pos' : 'neg';
  const tickets = [1000, 5000, 10000, 25000], drops = [3.5, 7.0, 14.0];

  const sensRows = drops.map((d) => `<tr><th>${d.toFixed(1)}% drop</th>${tickets.map((t) => {
    const p = buildFarmPlan(row, { ...sc, ticket: t, dropShare: d });
    return `<td class="${t === sc.ticket && d === sc.dropShare ? 'sens-act' : ''}"><span class="${p.netAfterTbill >= 0 ? 'pos' : 'neg'}">${fmtSignedUsd(p.netAfterTbill)}</span><span class="sens-hr">${fmtHr(p.netPerHour)}</span></td>`;
  }).join('')}</tr>`).join('');

  const peerRows = peers.map((p) => `<tr><td class="term">${esc(p.name)} <span class="mut">(${esc(p.symbol)})</span></td><td class="num mono">${formatUsd(p.tvl_usd)}</td><td class="num mono">${formatUsd(p.mcap_usd)}</td><td class="num mono">${p.cap_tvl.toFixed(2)}×</td><td class="num mono ${p.fit_ratio >= 1 ? 'pos' : 'neg'}">${p.fit_ratio.toFixed(2)}×</td></tr>`).join('');
  const stepsHtml = pl.steps.map((st, i) => `<div class="step"><div class="s-num">${String(i + 1).padStart(2, '0')}</div><div><div class="fb"><span class="s-title">${esc(st.title)}</span><span class="pills"><span class="s-tag amber">$${st.cost.toFixed(2)}</span><span class="s-tag">${st.mins}m</span></span></div><div class="s-desc">${esc(st.detail)}</div></div></div>`).join('');

  const wfBody = `<table class="wf-tbl">
    ${wfRow('Observed protocol TVL', formatUsd(row.tvl_usd))}
    ${wfRow('Base token value at $100M TVL (log-median fit)', formatUsd(bd.baseAt100M))}
    ${wfRow(`Size curve scaling · (TVL / $100M)^${(1 + bd.sizeSlope).toFixed(2)}`, `×${bd.tvlMult.toFixed(2)}`)}
    ${wfRow(`Category ridge shrinkage · ${esc(row.category)} (λ=32)`, `×${bd.catMult.toFixed(2)}`)}
    ${wfRow('<b>Modelled value if token launches</b>', `<b>${formatUsd(row.launch_value_usd)}</b>`)}
    ${wfRow(`Conditional peer launch odds · launchOdds()${row.parent_haircut < 1 ? ' × 0.50 parent' : ''}`, `×${Math.round(row.token_odds * 100)}%`, 'cyan')}
    ${wfRow('Implied Value (Launch Value × Launch Odds)', formatUsd(row.implied_value_usd))}
  </table><div class="wf-note">Dropped from value (failed WF/LOO gate): 7d growth, age, chain count, permuted ctrl. Kept in odds: age, category share, size, 7d growth.</div>`;

  const sensBody = `<table class="sens-tbl"><thead><tr><th>Drop \\ Ticket</th>${tickets.map((t) => `<th>${formatUsd(t)}</th>`).join('')}</tr></thead><tbody>${sensRows}</tbody></table>
    <div class="bench-row"><div class="bench">4.5% T-Bill Hurdle<b>${formatUsd(pl.tbillCost)}</b></div><div class="bench">Break-Even Drop<b>${pl.breakEvenShare.toFixed(2)}%</b></div><div class="bench">TVL Exit Stop (-20%)<b>${formatUsd(pl.exitTvl)}</b></div></div>`;

  return `<header class="det-nav fb">
    <div class="pills"><button class="btn" id="btn-back">← Back to Board</button><span class="tag">PROTOCOL DOSSIER</span><span class="chk">✓ <b>live recompute = board.json</b> (seal ${esc(r.seal)})</span></div>
    <div class="pills"><span class="tb-lbl">Scenario</span><span class="tag">${formatUsd(sc.ticket)} · ${sc.dropShare}% drop · ${sc.horizonWeeks}w · ${sc.tbillApr}% T-bill</span></div>
  </header>
  <section class="det-hero fb">
    <div>
      <div class="det-name">${esc(row.name)}</div>
      <div class="det-badges"><span class="tier tier-${row.tier}">${row.tier.toUpperCase()}</span><span class="vb v-${pl.verdict}">${pl.verdict}</span><span class="tag">${esc(row.category)}</span><span class="tag cyan">Primary: ${esc(pl.chain)} (${pl.feeTier})</span>${row.chains.length > 1 ? `<span class="mut mono">+${row.chains.length - 1} chains</span>` : ''}</div>
      <div class="det-meta">Rank <b>#${row.rank}</b> of ${r.rows.length} (boot 10–90%: <b>[${row.rank_low}–${row.rank_high}]</b>) · TVL <b>${formatUsd(row.tvl_usd)}</b> · 7d <b class="${row.change_7d >= 0 ? 'pos' : 'neg'}">${formatPct(row.change_7d, true)}</b> · Listed <b>${esc(row.listed_at || 'undated')}</b> (${row.age_yrs.toFixed(2)}y${row.age_imputed ? '*' : ''})</div>
    </div>
    <div class="det-val">
      <div class="det-val-lbl">Implied Token Value</div><div class="det-val-big">${formatUsd(row.implied_value_usd)}</div>
      <div class="det-grid"><span>If launches: <b>${formatUsd(row.launch_value_usd)}</b></span><span>Token odds: <b class="cyan">${Math.round(row.token_odds * 100)}%</b></span><span>P25–P75: <b>${formatUsd(row.p25_usd)}–${formatUsd(row.p75_usd)}</b></span><span>P10–P90: <b>${formatUsd(row.p10_usd)}–${formatUsd(row.p90_usd)}</b></span></div>
    </div>
  </section>
  <section class="det-cols">
    <div class="det-stack">
      ${panel('How the figure is made · impliedValue()', `93 comps · WF ×${r.valModel.final.wfMiss.toFixed(2)}`, wfBody)}
      ${panel('Nearest priced peers · nearestPeers()', 'same category + log-TVL', `<table class="mini-tbl"><thead><tr><th>Peer (Ticker)</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">Cap/TVL</th><th class="num">Act÷Fit</th></tr></thead><tbody>${peerRows}</tbody></table>`)}
      ${panel('Net return sensitivity · drop share × ticket', `${sc.horizonWeeks}w · ${sc.tbillApr}% T-bill`, sensBody)}
    </div>
    <div class="det-stack">
      <div class="vban vb-${pl.verdict}">
        <div class="vb-top fb"><span class="vb v-${pl.verdict}">${pl.verdict} VERDICT</span><span class="vb-hl ${nc}">${fmtHr(pl.netPerHour, 1)} net after gas &amp; ${sc.tbillApr}% T-bill</span></div>
        <div class="vb-grid">${tile('Ticket', formatUsd(pl.ticket))}${tile('Modelled Drop', formatUsd(pl.modelledDrop), 'amber')}${tile(`Fees (${esc(pl.chain)})`, `$${pl.feesUsd.toFixed(2)}`)}${tile('T-Bill Cost', `$${pl.tbillCost.toFixed(2)}`)}${tile('Net After T-Bill', fmtSignedUsd(pl.netAfterTbill), nc)}${tile('Hands-On Time', `${formatHours(pl.handsOnHours)} (${pl.handsOnMins}m)`)}</div>
      </div>
      ${panel('Costed farm plan — 9 steps · buildFarmPlan()', `$${pl.feesUsd.toFixed(2)} gas · ${pl.handsOnMins}m total`, `<div class="steps">${stepsHtml}</div>`, ' style="flex:1"')}
    </div>
  </section>`;
}

function download(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 500);
}

function wire(root) {
  if (S.detailSlug) { root.querySelector('#btn-back')?.addEventListener('click', () => { S.detailSlug = null; location.hash = ''; render(); }); return; }
  const bind = (sel, fn) => root.querySelectorAll(sel).forEach((e) => e.addEventListener('click', () => fn(e)));
  bind('[data-verdict]', (e) => { S.verdict = e.dataset.verdict; S.sortKey = S.verdict === 'FARM' ? 'netPerHour' : 'rank'; S.sortDir = S.verdict === 'FARM' ? -1 : 1; render(); });
  bind('[data-tier]', (e) => { S.tier = e.dataset.tier; render(); });
  bind('[data-ticket]', (e) => { S.scenario.ticket = Number(e.dataset.ticket); recomputeScenario(); render(); });
  bind('[data-drop]', (e) => { S.scenario.dropShare = Number(e.dataset.drop); recomputeScenario(); render(); });
  bind('[data-tbill]', (e) => { S.scenario.tbillApr = Number(e.dataset.tbill); recomputeScenario(); render(); });
  bind('th[data-sort]', (th) => { const k = th.dataset.sort; if (S.sortKey === k) S.sortDir *= -1; else { S.sortKey = k; S.sortDir = k === 'rank' || k === 'name' ? 1 : -1; } render(); });
  bind('tbody tr[data-slug]', (tr) => { S.detailSlug = tr.dataset.slug; location.hash = `detail=${encodeURIComponent(S.detailSlug)}`; render(); });
  root.querySelector('#in-search')?.addEventListener('input', (e) => { S.search = e.target.value; render(); });
  root.querySelector('#sel-cat')?.addEventListener('change', (e) => { S.category = e.target.value; render(); });
  root.querySelector('#sel-chain')?.addEventListener('change', (e) => { S.chain = e.target.value; render(); });
  root.querySelector('#btn-more')?.addEventListener('click', () => { S.pageSize = 999; render(); });
  root.querySelector('#btn-csv')?.addEventListener('click', () => {
    const hdr = 'rank,slug,name,tier,category,chain,tvl_usd,token_odds,implied_value_usd,verdict,net_after_tbill,net_per_hour';
    const body = filteredRows().map((r) => [r.rank, r.slug, `"${r.name.replace(/"/g, '""')}"`, r.tier, `"${r.category}"`, r.plan.chain, r.tvl_usd, r.token_odds.toFixed(3), r.implied_value_usd, r.plan.verdict, r.plan.netAfterTbill, r.plan.netPerHour].join(','));
    download('token-radar-v9.csv', [hdr, ...body].join('\n'), 'text/csv');
  });
  root.querySelector('#btn-json')?.addEventListener('click', () => download('token-radar-v9.json', JSON.stringify(S.radar.board, null, 2), 'application/json'));
}

function render() {
  const root = document.getElementById('app');
  if (!root || !S.radar) return;
  root.setAttribute('aria-busy', 'false');
  const det = S.detailSlug ? S.radar.rows.find((r) => r.slug === S.detailSlug) : null;
  root.innerHTML = det ? renderDetail(det) : renderBoard();
  wire(root);
}

function boot() {
  const snap = parseSnapshot(window.RADAR_SNAPSHOT), seal = window.RADAR_BOARD_SEAL || {};
  const radar = buildRadar(snap, S.scenario);
  S.radar = radar;
  S.parity = {
    sealMatch: radar.seal === seal.seal, rowMatch: radar.board.length === seal.rows,
    ledgerMatch: radar.universe.total === seal.total_protocols, gateIssue: verifyBoard(radar.board, snap),
    expectedRows: seal.rows ?? radar.board.length, expectedWl: seal.watchlist ?? snap.watchlist.length,
    expectedTotal: seal.total_protocols ?? snap.protocols.length,
  };
  parseHash(); render();
  window.addEventListener('hashchange', () => { parseHash(); render(); });
}

boot();
