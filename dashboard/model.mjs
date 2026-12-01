// Token Launch Radar v9 — shared isomorphic empirical model (Node 22 + browser ES module).
// Single source of truth: main.ts builds board.json & data.js; app.js re-fits live in browser.

export const DEFAULT_SCENARIO = Object.freeze({ ticket: 5000, dropShare: 7.0, horizonWeeks: 12, tbillApr: 4.5 });

const EXCL_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const VER_RE = /\s+(v\d+(\.\d+)*|\d+\.\d+)$/i;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
const YEAR_MS = 365.25 * 86400 * 1000, TVL_REF = 1e8;

const hasToken = (p) => p.gecko_id !== null || p.symbol !== null;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const stdDev = (a) => (a.length < 2 ? 0 : Math.sqrt(a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1)));
const ageYears = (p, ms) => (p.listed_at ? Math.max(0, (ms - Date.parse(`${p.listed_at}T00:00:00Z`)) / YEAR_MS) : null);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function permute7d(rows, seed) {
  const rng = mulberry32(seed), v = rows.map((p) => clamp((p.change_7d ?? 0) / 100, -0.5, 1));
  for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; }
  return new Map(rows.map((p, i) => [p.slug, v[i]]));
}

function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b), p = (s.length - 1) * q, lo = Math.floor(p);
  return s[lo] + (s[Math.ceil(p)] - s[lo]) * (p - lo);
}
const median = (a) => quantile(a, 0.5);

function solveLinear(A, b) {
  const d = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < d; c++) {
    let p = c;
    for (let r = c + 1; r < d; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const div = M[c][c] || 1e-12;
    for (let k = c; k <= d; k++) M[c][k] /= div;
    for (let r = 0; r < d; r++) if (r !== c) { const f = M[r][c]; for (let k = c; k <= d; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r) => r[d]);
}

function solveRidge(X, y, lam) {
  const n = X.length, d = X[0].length, A = Array.from({ length: d }, () => new Float64Array(d)), b = new Float64Array(d);
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) { b[j] += X[i][j] * y[i]; for (let k = j; k < d; k++) A[j][k] += X[i][j] * X[i][k]; }
  for (let j = 0; j < d; j++) { A[j][j] += lam[j] || 0; for (let k = 0; k < j; k++) A[j][k] = A[k][j]; }
  return solveLinear(A, b);
}

export function formatUsd(v) {
  if (!Number.isFinite(v)) return '--';
  const s = v < 0 ? '-' : '', a = Math.abs(v);
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return a >= 100 ? `${s}$${Math.round(a)}` : `${s}$${a.toFixed(a < 10 ? 2 : 0)}`;
}
export const formatPct = (v, signed = false) =>
  v == null || !Number.isFinite(v) ? '--' : `${signed && v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 100 ? 0 : 1)}%`;
export const formatHours = (h) => `${h.toFixed(1)}h`;

/** Deterministic 8-hex integrity seal of canonical board rows (Node + browser). */
export function boardSeal(rows) {
  const s = JSON.stringify({ rows });
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((c + i) & 0xff), 0x85ebca6b) >>> 0;
  }
  return ((h1 ^ h2) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function parseSnapshot(raw) {
  const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!s || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('Invalid snapshot');
  return s;
}

/** 1. Partition all 758 protocols into 10 strictly disjoint accounting buckets. */
export function classifyUniverse(snap) {
  const wl = new Set(snap.watchlist), floor = snap.floor_usd ?? 5e7;
  const B = { watchlist: [], offlist: [], early: [], priced_comp: [], recorded_no_cap: [], out_bridge: [], out_lst: [], out_cex: [], out_versioned: [], out_wrapped: [] };
  for (const p of snap.protocols) {
    if (hasToken(p)) {
      const ok = p.mcap_usd > 0 && p.tvl_usd > 0 && !EXCL_CATS.has(p.category) && !EXCH_RE.test(p.name) && !WRAP_RE.test(p.name);
      (ok ? B.priced_comp : B.recorded_no_cap).push(p);
      continue;
    }
    if (wl.has(p.slug)) B.watchlist.push(p);
    else if (p.category === 'Bridge' || p.category === 'Canonical Bridge') B.out_bridge.push(p);
    else if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') B.out_lst.push(p);
    else if (p.category === 'CEX' || EXCH_RE.test(p.name)) B.out_cex.push(p);
    else if (VER_RE.test(p.name)) B.out_versioned.push(p);
    else if (WRAP_RE.test(p.name)) B.out_wrapped.push(p);
    else (p.tvl_usd >= floor ? B.offlist : B.early).push(p);
  }
  const counts = Object.fromEntries(Object.entries(B).map(([k, v]) => [k, v.length]));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const eligible = snap.protocols.filter((p) => !EXCL_CATS.has(p.category) && !EXCH_RE.test(p.name) && !WRAP_RE.test(p.name) && !VER_RE.test(p.name));
  const tag = (a, tier) => a.map((p) => ({ ...p, tier }));
  const candidates = [...tag(B.watchlist, 'watchlist'), ...tag(B.offlist, 'offlist'), ...tag(B.early, 'early')];
  return { buckets: B, counts, total, candidates, priced: B.priced_comp, eligible, datedEligible: eligible.filter((p) => p.listed_at !== null) };
}

function runStepwise(cands, evalSpec, improves) {
  let active = {}, best = evalSpec({});
  const steps = [];
  for (const [key, label, ctrl] of cands) {
    if (!key) { steps.push({ key: 'base', label, ...best, status: 'BASE' }); continue; }
    const trial = { ...active, [key]: 1 }, res = evalSpec(trial), keep = !ctrl && improves(res, best);
    if (keep) { active = trial; best = res; }
    steps.push({ key, label, ...res, status: ctrl ? 'CTRL' : keep ? 'KEPT' : 'DROP' });
  }
  return { activeFlags: active, best, steps, keptCount: steps.filter((s) => s.status === 'KEPT').length, testedCount: steps.length - 1 };
}

function buildFeats(p, fl, ms, perm, medAge, catFn, ageOvr = null) {
  const f = [1];
  if (fl.ageLog) f.push(Math.log(1 + (ageOvr ?? ageYears(p, ms) ?? 1.2)));
  if (fl.catRate) f.push(catFn(p.category || 'Other'));
  if (fl.size) f.push(Math.log(Math.max(1e6, p.tvl_usd) / TVL_REF));
  if (fl.g7) f.push(clamp((p.change_7d ?? 0) / 100, -0.5, 1));
  if (fl.age) f.push(ageYears(p, ms) ?? medAge);
  if (fl.chains) f.push(Math.log(Math.max(1, p.chains.length)));
  if (fl.perm) f.push(perm.get(p.slug) ?? 0);
  return f;
}

function fitValueCore(train, fl, ms, perm, catLam = 32) {
  const y = train.map((p) => Math.log(p.mcap_usd / p.tvl_usd));
  if (!Object.keys(fl).length) { const m = median(y); return { w: [m], catEffects: new Map(), predict: () => m }; }
  const ages = train.map((p) => ageYears(p, ms)).filter((v) => v !== null), medAge = ages.length ? median(ages) : 2;
  const X = train.map((p) => buildFeats(p, fl, ms, perm, medAge, null)), d = X[0].length;
  const lam = new Array(d).fill(1e-6); lam[0] = 0;
  const w = solveRidge(X, y, lam), catEffects = new Map();
  if (fl.cat) {
    const sums = new Map(), cnts = new Map();
    for (let i = 0; i < train.length; i++) {
      let pr = 0; for (let j = 0; j < d; j++) pr += X[i][j] * w[j];
      const c = train[i].category || 'Other';
      sums.set(c, (sums.get(c) || 0) + (y[i] - pr)); cnts.set(c, (cnts.get(c) || 0) + 1);
    }
    for (const [c, s] of sums) catEffects.set(c, s / (cnts.get(c) + catLam));
  }
  return {
    w, catEffects,
    predict(p) { const f = buildFeats(p, fl, ms, perm, medAge, null); let v = 0; for (let j = 0; j < f.length; j++) v += f[j] * w[j]; return v + (fl.cat ? (catEffects.get(p.category || 'Other') || 0) : 0); },
  };
}

/** 2. Stepwise value-if-launches ablation ladder on n=93 priced comps (LOO + Walk-Forward). */
export function evaluateValueLadder(priced, ms) {
  const perm = permute7d(priced, 20261114);
  const ord = [...priced].sort((a, b) => (a.listed_at || '1970-01-01').localeCompare(b.listed_at || '1970-01-01') || a.slug.localeCompare(b.slug));
  const sp = Math.round(ord.length * 0.7), wfTr = ord.slice(0, sp), wfTe = ord.slice(sp);
  const evalSpec = (fl) => {
    const looRes = priced.map((p, i) => Math.log(p.mcap_usd / p.tvl_usd) - fitValueCore(priced.filter((_, j) => j !== i), fl, ms, perm).predict(p));
    const mWf = fitValueCore(wfTr, fl, ms, perm), wfRes = wfTe.map((p) => Math.log(p.mcap_usd / p.tvl_usd) - mWf.predict(p));
    return { looMiss: Math.exp(median(looRes.map(Math.abs))), wfMiss: Math.exp(median(wfRes.map(Math.abs))), looRes, wfRes };
  };
  const sw = runStepwise([
    [null, 'Flat cap/TVL median', 0], ['size', '+ Size curve, ln(TVL/$100M)', 0], ['cat', '+ Category effect (ridge λ=32)', 0],
    ['g7', '+ 7-day TVL growth', 0], ['age', '+ Age, years listed', 0], ['chains', '+ Chain count, ln', 0], ['perm', '+ Control: permuted 7d growth', 1],
  ], evalSpec, (r, b) => r.looMiss < b.looMiss - 0.005 && r.wfMiss < b.wfMiss - 0.005);
  const fit = fitValueCore(priced, sw.activeFlags, ms, perm);
  const range = rangeCheck(wfTr, sw.activeFlags, ms, perm, sw.best.looRes, sw.best.wfRes);
  const looPredBySlug = new Map(priced.map((p, i) => [p.slug, Math.exp(Math.log(p.mcap_usd) - sw.best.looRes[i])]));
  return {
    n: priced.length, wfTrainN: wfTr.length, wfTestN: wfTe.length, ...sw,
    baseline: { looMiss: sw.steps[0].looMiss, wfMiss: sw.steps[0].wfMiss },
    final: { looMiss: sw.best.looMiss, wfMiss: sw.best.wfMiss }, fit, range, looPredBySlug,
  };
}

/** Empirical residual quantiles -> honest P25–P75 and P10–P90 calibration on LOO & WF-28. */
export function rangeCheck(wfTr, act, ms, perm, looRes, wfRes) {
  const qs = (a) => [0.1, 0.25, 0.75, 0.9].map((q) => quantile(a, q));
  const [q10, q25, q75, q90] = qs(looRes);
  const [w10, w25, w75, w90] = qs(wfTr.map((p, i) => Math.log(p.mcap_usd / p.tvl_usd) - fitValueCore(wfTr.filter((_, j) => j !== i), act, ms, perm).predict(p)));
  const cov = (a, lo, hi) => a.filter((e) => e >= lo && e <= hi).length / a.length, ln3 = Math.log(3);
  return {
    mult: { p10: Math.exp(q10), p25: Math.exp(q25), p75: Math.exp(q75), p90: Math.exp(q90) },
    loo: { p50: cov(looRes, q25, q75), p80: cov(looRes, q10, q90), within3x: cov(looRes, -ln3, ln3) },
    wf: { p50: cov(wfRes, w25, w75), p80: cov(wfRes, w10, w90), within3x: cov(wfRes, -ln3, ln3) },
  };
}

function fitOddsCore(train, fl, ms, perm, warm = null, iters = 20) {
  const y = train.map((p) => (hasToken(p) ? 1 : 0)), base = clamp(mean(y), 0.05, 0.95);
  if (!Object.keys(fl).length) return { w: [Math.log(base / (1 - base))], baseRate: base, predict: () => base };
  const cTok = new Map(), cTot = new Map();
  for (let i = 0; i < train.length; i++) { const c = train[i].category || 'Other'; cTok.set(c, (cTok.get(c) || 0) + y[i]); cTot.set(c, (cTot.get(c) || 0) + 1); }
  const catFn = (c) => ((cTok.get(c) || 0) + 8 * base) / ((cTot.get(c) || 0) + 8) - base;
  const X = train.map((p) => buildFeats(p, fl, ms, perm, 1.2, catFn)), d = X[0].length;
  const w = warm && warm.length === d ? [...warm] : new Array(d).fill(0);
  if (!warm) w[0] = Math.log(base / (1 - base));
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: d }, () => new Float64Array(d)), g = new Float64Array(d);
    for (let i = 0; i < X.length; i++) {
      let z = 0; for (let j = 0; j < d; j++) z += X[i][j] * w[j];
      const pr = sigmoid(z), wt = Math.max(1e-6, pr * (1 - pr)), df = y[i] - pr;
      for (let j = 0; j < d; j++) { g[j] += X[i][j] * df; for (let k = j; k < d; k++) H[j][k] += X[i][j] * X[i][k] * wt; }
    }
    for (let j = 0; j < d; j++) { if (j > 0) { g[j] -= w[j]; H[j][j] += 1; } H[j][j] += 1e-6; for (let k = 0; k < j; k++) H[j][k] = H[k][j]; }
    const st = solveLinear(H, g);
    let mx = 0; for (let j = 0; j < d; j++) { w[j] += st[j]; if (Math.abs(st[j]) > mx) mx = Math.abs(st[j]); }
    if (mx < 1e-6) break;
  }
  return { w, baseRate: base, predict(p, ageOvr = null) { const f = buildFeats(p, fl, ms, perm, 1.2, catFn, ageOvr); let z = 0; for (let j = 0; j < f.length; j++) z += f[j] * w[j]; return sigmoid(z); } };
}

/** 3. Stepwise empirical token-launch odds ladder on n=383 dated eligible peers (10-CV + WF). */
export function evaluateOddsLadder(dated, ms) {
  const perm = permute7d(dated, 20261115);
  const ord = [...dated].sort((a, b) => a.listed_at.localeCompare(b.listed_at) || a.slug.localeCompare(b.slug));
  const sp = Math.floor(ord.length * 0.7), wfTr = ord.slice(0, sp), wfTe = ord.slice(sp);
  const score = (m, rows) => {
    let br = 0, ac = 0;
    for (const p of rows) { const y = hasToken(p) ? 1 : 0, pr = m.predict(p); br += (pr - y) ** 2; if ((pr >= 0.5 ? 1 : 0) === y) ac++; }
    return { brier: br / rows.length, acc: ac / rows.length };
  };
  const evalSpec = (fl) => {
    let cvB = 0, cvA = 0;
    for (let f = 0; f < 10; f++) {
      const m = fitOddsCore(ord.filter((_, i) => i % 10 !== f), fl, ms, perm), te = ord.filter((_, i) => i % 10 === f), s = score(m, te);
      cvB += s.brier * te.length; cvA += s.acc * te.length;
    }
    const wf = score(fitOddsCore(wfTr, fl, ms, perm), wfTe);
    return { cvBrier: cvB / ord.length, cvAcc: cvA / ord.length, wfBrier: wf.brier, wfAcc: wf.acc };
  };
  const sw = runStepwise([
    [null, 'Base rate of peers', 0], ['ageLog', '+ Age, ln(1 + years)', 0], ['catRate', '+ Category token share (λ=8)', 0],
    ['size', '+ Size curve, ln(TVL/$100M)', 0], ['g7', '+ 7-day TVL growth', 0], ['chains', '+ Chain count, ln', 0], ['perm', '+ Control: permuted 7d growth', 1],
  ], evalSpec, (r, b) => r.cvBrier < b.cvBrier - 1e-4 && r.wfBrier < b.wfBrier - 1e-4);
  const cohorts = [[0, 1, '0–1y'], [1, 2, '1–2y'], [2, 3, '2–3y'], [3, 99, '3+y']].map(([lo, hi, label]) => {
    const sub = dated.filter((p) => { const y = ageYears(p, ms); return y >= lo && y < hi; });
    return { label, n: sub.length, rate: sub.length ? sub.filter(hasToken).length / sub.length : 0 };
  });
  return {
    n: dated.length, wfTrainN: wfTr.length, wfTestN: wfTe.length, ...sw, cohorts,
    baseline: { cvBrier: sw.steps[0].cvBrier, wfBrier: sw.steps[0].wfBrier, wfAcc: sw.steps[0].wfAcc },
    final: sw.best, fit: fitOddsCore(dated, sw.activeFlags, ms, perm),
  };
}

/** Conditional peer-survival launch odds with parent-token haircut (x0.50) for off-list rows. */
export function launchOdds(p, oddsFit, ms, medAge) {
  const raw = ageYears(p, ms), age = raw ?? medAge;
  const pNow = oddsFit.predict(p, age), pFut = oddsFit.predict(p, Math.max(age + 2.5, 4.5));
  const rawCond = clamp((pFut - pNow) / Math.max(0.08, 1 - pNow), 0.14, 0.88);
  const parentHaircut = p.tier === 'offlist' ? 0.5 : 1;
  return { age, ageImputed: raw === null, parentHaircut, odds: clamp(rawCond * parentHaircut, 0.08, 0.88) };
}

/** Combine value-if-launches curve, category shrinkage, and conditional odds into implied value. */
export function impliedValue(p, vm, om, ms, medAge) {
  const lr = vm.fit.predict(p), baseAt100M = Math.exp(vm.fit.w[0]) * TVL_REF, sizeSlope = vm.fit.w[1] ?? 0;
  const catShift = vm.fit.catEffects.get(p.category || 'Other') || 0;
  const lv = Math.max(1e5, Math.round(p.tvl_usd * Math.exp(lr)));
  const od = launchOdds(p, om.fit, ms, medAge), imp = Math.max(5e4, Math.round(lv * od.odds)), m = vm.range.mult;
  return {
    launch_value_usd: lv, implied_value_usd: imp,
    p10_usd: Math.max(25e3, Math.round(imp * m.p10)), p25_usd: Math.max(25e3, Math.round(imp * m.p25)),
    p75_usd: Math.round(imp * m.p75), p90_usd: Math.round(imp * m.p90),
    token_odds: od.odds, parent_haircut: od.parentHaircut, age_yrs: od.age, age_imputed: od.ageImputed,
    breakdown: { baseAt100M, sizeSlope, tvlMult: Math.pow(p.tvl_usd / TVL_REF, 1 + sizeSlope), catMult: Math.exp(catShift) },
  };
}

/** 4. 150 deterministic bootstrap refits for coefficient s.e. and per-row 10th–90th rank ranges. */
export function bootstrapUncertainty(priced, dated, cands, vm, om, ms, medAge, B = 150) {
  const rng = mulberry32(20261114), emp = new Map(), nP = priced.length, nD = dated.length, nC = cands.length;
  const baseS = [], slopeS = [], ranks = Array.from({ length: nC }, () => new Int16Array(B));
  for (let b = 0; b < B; b++) {
    const vf = fitValueCore(Array.from({ length: nP }, () => priced[Math.floor(rng() * nP)]), vm.activeFlags, ms, emp);
    const of = fitOddsCore(Array.from({ length: nD }, () => dated[Math.floor(rng() * nD)]), om.activeFlags, ms, emp, om.fit.w, 8);
    baseS.push(Math.exp(vf.w[0]) * TVL_REF); slopeS.push(vf.w[1] ?? 0);
    const sc = cands.map((p, i) => ({ i, v: p.tvl_usd * Math.exp(vf.predict(p)) * launchOdds(p, of, ms, medAge).odds }));
    sc.sort((a, b2) => b2.v - a.v || a.i - b2.i);
    for (let r = 0; r < nC; r++) ranks[sc[r].i][b] = r + 1;
  }
  const rankRanges = new Map(cands.map((c, i) => {
    const a = Array.from(ranks[i]);
    return [c.slug, { rank_low: Math.round(quantile(a, 0.1)), rank_high: Math.round(quantile(a, 0.9)) }];
  }));
  return { B, rankRanges, se: { baseAt100M: stdDev(baseS), sizeSlope: stdDev(slopeS), slopeSignPct: slopeS.filter((s) => s < 0).length / B } };
}

/** Nearest traded priced peers (same category first, then closest log-TVL). */
export function nearestPeers(row, priced, looPred, limit = 6) {
  const lnT = Math.log(Math.max(1, row.tvl_usd));
  return priced.map((p) => ({
    slug: p.slug, name: p.name, symbol: p.symbol || '--', category: p.category || 'Other',
    tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, cap_tvl: p.mcap_usd / p.tvl_usd,
    fit_ratio: p.mcap_usd / (looPred.get(p.slug) || p.mcap_usd),
    sameCat: p.category === row.category ? 0 : 1, dist: Math.abs(Math.log(p.tvl_usd) - lnT),
  })).sort((a, b) => a.sameCat - b.sameCat || a.dist - b.dist || a.slug.localeCompare(b.slug)).slice(0, limit);
}

const HIGH_FEE = new Set(['Ethereum', 'Bitcoin', 'Bitlayer', 'BOB']);
const ALT_L1 = new Set(['Solana', 'Sui', 'Aptos', 'Stellar', 'Flare', 'Ton', 'Tron', 'Near', 'Algorand', 'Canton', 'Bittensor', 'Hyperliquid L1', 'Stacks', 'Avalanche', 'Sei', 'Binance', 'BSC']);

function chainFees(ch) {
  if (ch === 'Ethereum') return { tier: 'L1', fund: 6, approve: 4.5, enter: 9, weekly: 2.5, claim: 5.5, exit: 7.5, revoke: 3 };
  if (HIGH_FEE.has(ch)) return { tier: 'BTC', fund: 4, approve: 1, enter: 3, weekly: 0.4, claim: 2, exit: 3, revoke: 0.5 };
  return { tier: ALT_L1.has(ch) ? 'Alt-L1' : 'L2', fund: 1.2, approve: 0.2, enter: 0.45, weekly: 0.15, claim: 0.35, exit: 0.45, revoke: 0.2 };
}

function catAction(cat) {
  const c = (cat || '').toLowerCase();
  if (/lend|cdp|collateral/.test(c)) return ['supply blue-chip collateral and hold <55% LTV', 'rebalance health factor & harvest points'];
  if (/dex|liquidity|farm/.test(c)) return ['provide concentrated liquidity in the top stable/major pool', 're-center LP range & execute 2 organic swaps'];
  if (/deriv|perp|basis/.test(c)) return ['deposit margin into the liquidity vault for delta-neutral basis', 'roll funding exposure & log weekly volume'];
  if (c.includes('predict')) return ['post maker limit orders on liquid near-expiry markets', 'settle resolved markets & rotate to fresh books'];
  if (/curator|allocator|yield|rwa/.test(c)) return ['deposit stablecoins into the flagship curated yield vault', 'verify curator allocation & compound yield'];
  return ['deposit liquid collateral into the core protocol pool', 'check position health & log weekly on-chain activity'];
}

/** 5. Realistic, costed, timed 9-step farming plan + verdict for any scenario. */
export function buildFarmPlan(row, sc = DEFAULT_SCENARIO) {
  const ticket = Number(sc.ticket) || 5000, dropShare = Number(sc.dropShare) || 7;
  const weeks = Number(sc.horizonWeeks) || 12, tbillApr = Number(sc.tbillApr ?? 4.5);
  const chain = (row.chains || []).find((c) => !HIGH_FEE.has(c)) || row.chains?.[0] || 'Ethereum';
  const f = chainFees(chain), [verb, maint] = catAction(row.category);
  const checks = Math.max(4, Math.round(weeks / 2)), wCost = +(f.weekly * checks).toFixed(2);
  const exitTvl = Math.round(row.tvl_usd * 0.8), t = formatUsd(ticket), n = row.name;

  const steps = [
    ['Verify contracts & points rules', 0, 15, `Audit ${n} (${row.category || 'DeFi'}) docs, ${chain} router addresses, and snapshot or lockup rules.`],
    [`Fund dedicated ${chain} wallet`, f.fund, 10, `Withdraw ${t} + gas directly to ${chain} from a CEX (skipping L1 bridges) into an isolated wallet.`],
    ['Exact-amount token approval', f.approve, 5, `Approve only the exact ${t} cap on ${n}'s verified ${chain} contract—never unlimited spend.`],
    ['Core protocol deposit', f.enter, 15, `On ${n} (${chain}), ${verb} with ${t} (sized vs ${formatUsd(row.tvl_usd)} current TVL).`],
    ['Organic activity cadence', wCost, checks * 12, `Over ${weeks}w (${checks} bi-weekly checks), ${maint} on ${n} to clear single-tx sybil filters.`],
    ['TVL & risk stop-rule watch', 0, 20, `Track ${n} TVL weekly; unwind immediately if TVL falls >20% below ${formatUsd(exitTvl)} or utilization >92%.`],
    ['Claim TGE allocation', f.claim, 15, `Verify official ${n} claim portal on ${chain} at TGE, claim tokens, and check DEX depth before selling.`],
    ['Unwind principal to wallet', f.exit, 10, `Withdraw ${t} principal plus base yield from ${n} on ${chain} once snapshot finality is confirmed.`],
    ['Revoke allowances & log PnL', f.revoke, 10, `Revoke all ${n} approvals on ${chain}, record net USD after fees & T-bill hurdle, and archive tx hashes.`],
  ].map(([title, cost, mins, detail]) => ({ title, cost, mins, detail }));

  const feesUsd = +steps.reduce((s, x) => s + x.cost, 0).toFixed(2);
  const handsOnMins = steps.reduce((s, x) => s + x.mins, 0), handsOnHours = +(handsOnMins / 60).toFixed(2);
  const tbillCost = +(ticket * (tbillApr / 100) * (weeks / 52)).toFixed(2);
  const modelledDrop = +(row.implied_value_usd * (dropShare / 100) * (ticket / (row.tvl_usd + ticket))).toFixed(2);
  const netOfFees = +(modelledDrop - feesUsd).toFixed(2), netAfterTbill = +(modelledDrop - feesUsd - tbillCost).toFixed(2);
  const netPerHour = +(netAfterTbill / Math.max(0.5, handsOnHours)).toFixed(2);
  const breakEvenShare = row.implied_value_usd > 0 ? +(((feesUsd + tbillCost) * (row.tvl_usd + ticket)) / (row.implied_value_usd * ticket) * 100).toFixed(2) : 999;
  const verdict = netAfterTbill > 0 && netPerHour >= 25 ? 'FARM' : netOfFees > 0 && netAfterTbill > -20 ? 'MARGINAL' : 'SKIP';
  const farm_steps = steps.map((x, i) => `Step ${i + 1} (${x.title} · $${x.cost.toFixed(2)}, ${x.mins}m): ${x.detail}`);
  return { chain, feeTier: f.tier, ticket, dropShare, horizonWeeks: weeks, tbillApr, feesUsd, tbillCost, handsOnMins, handsOnHours, modelledDrop, netOfFees, netAfterTbill, netPerHour, breakEvenShare, exitTvl, verdict, steps, farm_steps };
}

/** Master pipeline: classification, both held-out ladders, 150-refit bootstrap, ranking, and plans. */
export function buildRadar(snap, sc = DEFAULT_SCENARIO) {
  const ms = Date.parse(`${snap.as_of}T00:00:00Z`), u = classifyUniverse(snap);
  const vm = evaluateValueLadder(u.priced, ms), om = evaluateOddsLadder(u.datedEligible, ms);
  const ages = u.candidates.map((p) => ageYears(p, ms)).filter((v) => v !== null), medAge = ages.length ? median(ages) : 1.2;
  const boot = bootstrapUncertainty(u.priced, u.datedEligible, u.candidates, vm, om, ms, medAge, 150);

  const rows = u.candidates.map((p) => {
    const val = impliedValue(p, vm, om, ms, medAge), rr = boot.rankRanges.get(p.slug) || { rank_low: 1, rank_high: u.candidates.length };
    const row = { slug: p.slug, name: p.name, tier: p.tier, category: p.category || 'Other', chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, ...val, ...rr };
    const plan = buildFarmPlan(row, sc);
    return { ...row, plan, farm_steps: plan.farm_steps };
  });
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });

  const board = rows.map((r) => ({ slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps }));
  const verdicts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  for (const r of rows) verdicts[r.plan.verdict]++;
  return { as_of: snap.as_of, floor_usd: snap.floor_usd, seal: boardSeal(board), verdicts, universe: { counts: u.counts, total: u.total, priced: u.priced }, valModel: vm, oddsModel: om, boot: { B: boot.B, se: boot.se }, rows, board };
}

/** Verify all gate invariants on board rows against the input snapshot. */
export function verifyBoard(rows, snap) {
  if (!Array.isArray(rows) || rows.length < 100 || rows.length > 4000) return `Row count ${rows?.length}`;
  const valid = new Set(snap.protocols.map((p) => p.slug)), seen = new Set();
  let prev = Infinity, same = true, first = rows[0]?.implied_value_usd;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!valid.has(r.slug) || seen.has(r.slug)) return `Bad slug ${r.slug}`;
    seen.add(r.slug);
    if (!r.name || r.rank !== i + 1 || !Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14 || r.implied_value_usd > prev) return `Bad rank/val ${r.slug}`;
    if (r.implied_value_usd !== first) same = false;
    prev = r.implied_value_usd;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) return `Bad steps ${r.slug}`;
    for (const s of r.farm_steps) if (typeof s !== 'string' || s.trim().length < 20 || s.trim().length > 600) return `Bad step len ${r.slug}`;
  }
  if (same) return 'All values identical';
  for (const w of snap.watchlist) if (!seen.has(w)) return `Missing watchlist ${w}`;
  return null;
}

/** Serialize snapshot + board seal into /output/data.js for live browser re-fit & parity check. */
export function dataScript(snap, radar) {
  const seal = { seal: radar.seal, rows: radar.board.length, watchlist: snap.watchlist.length, total_protocols: snap.protocols.length, as_of: snap.as_of };
  return `window.RADAR_SNAPSHOT = ${JSON.stringify(snap)};\nwindow.RADAR_BOARD_SEAL = ${JSON.stringify(seal)};\n`;
}
