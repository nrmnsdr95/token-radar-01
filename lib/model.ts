export interface Protocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface PeerRef {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface TermValidation {
  key: string;
  label: string;
  kept: boolean;
  walkRmse: number;
  looRmse: number;
  walkDelta: number;
  looDelta: number;
  coef: number;
}

export interface ValidationSummary {
  peerCount: number;
  walkTrainCount: number;
  walkTestCount: number;
  baselineWalkRmse: number;
  baselineLooRmse: number;
  finalWalkRmse: number;
  finalLooRmse: number;
  medianMcapTvlRatio: number;
  residualQuantiles: { p25: number; p50: number; p75: number };
  terms: TermValidation[];
}

export interface Reconciliation {
  total: number;
  tokenizedPeers: number;
  symbolWithoutMcap: number;
  excludedWrappedBridge: number;
  watchlistCovered: number;
  earlyPool: number;
  earlyRanked: number;
  earlyDropped: number;
  boardRows: number;
}

export interface Attribution {
  tvlBaseUsd: number;
  catEffectPct: number;
  ageEffectPct: number;
  momentumEffectPct: number;
  chainEffectPct: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  bucket: 'watchlist' | 'early';
  category: string;
  chains: string[];
  primary_chain: string;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_years: number;
  low_usd: number;
  implied_value_usd: number;
  high_usd: number;
  token_odds_pct: number;
  gas_usd: number;
  capital_tier_usd: number;
  hours_est: number;
  net_hourly_usd: number;
  verdict: 'HIGH CONVICTION' | 'POSITIVE EV' | 'CAPITAL HEAVY' | 'MONITOR';
  attribution: Attribution;
  peers: PeerRef[];
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  reconciliation: Reconciliation;
  validation: ValidationSummary;
  categories: string[];
  rows: BoardRow[];
}

const EXCLUDED_CATEGORIES = new Set<string>([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Stablecoin Wrapper',
  'Wrapped',
  'Liquid Staking',
  'Anchor BTC',
  'Decentralized BTC',
  'Restaked BTC',
]);

const CHAIN_GAS_USD: Record<string, number> = {
  Ethereum: 8.5,
  Arbitrum: 0.35,
  Base: 0.18,
  Optimism: 0.22,
  Solana: 0.04,
  BSC: 0.15,
  BNB: 0.15,
  Polygon: 0.08,
  Avalanche: 0.25,
  Hyperliquid: 0.05,
  Mantle: 0.12,
  Scroll: 0.4,
  Linea: 0.35,
  Sui: 0.04,
  Aptos: 0.05,
  Berachain: 0.15,
  Monad: 0.1,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function quantile(vals: number[], q: number): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo]!;
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

function rmse(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const d = yTrue[i]! - yPred[i]!;
    sum += d * d;
  }
  return Math.sqrt(sum / yTrue.length);
}

function parseDateMs(dateStr: string | null, fallbackMs: number): number {
  if (!dateStr) return fallbackMs;
  const t = Date.parse(dateStr);
  return Number.isFinite(t) ? t : fallbackMs;
}

function ageYears(listedAt: string | null, asOfMs: number): number {
  const ms = parseDateMs(listedAt, asOfMs);
  return clamp((asOfMs - ms) / (365.25 * 86400 * 1000), 0, 10);
}

/** Ridge-regularized OLS solver via Gaussian elimination with partial pivoting. */
function fitRidge(X: number[][], y: number[], ridge = 1e-4): number[] {
  const n = X.length;
  const p = X[0]!.length;
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    const yi = y[i]!;
    for (let j = 0; j < p; j++) {
      b[j]! += xi[j]! * yi;
      for (let k = 0; k < p; k++) {
        A[j]![k]! += xi[j]! * xi[k]!;
      }
    }
  }
  for (let j = 1; j < p; j++) {
    A[j]![j]! += j === 1 ? ridge : 0.05;
  }

  for (let col = 0; col < p; col++) {
    let pivot = col;
    for (let r = col + 1; r < p; r++) {
      if (Math.abs(A[r]![col]!) > Math.abs(A[pivot]![col]!)) pivot = r;
    }
    if (pivot !== col) {
      const tmp = A[col]!;
      A[col] = A[pivot]!;
      A[pivot] = tmp;
      const tb = b[col]!;
      b[col] = b[pivot]!;
      b[pivot] = tb;
    }
    const diag = A[col]![col]!;
    if (Math.abs(diag) < 1e-12) continue;
    for (let r = col + 1; r < p; r++) {
      const factor = A[r]![col]! / diag;
      b[r]! -= factor * b[col]!;
      for (let c = col; c < p; c++) {
        A[r]![c]! -= factor * A[col]![c]!;
      }
    }
  }

  const w = new Array<number>(p).fill(0);
  for (let r = p - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let c = r + 1; c < p; c++) s -= A[r]![c]! * w[c]!;
    w[r] = Math.abs(A[r]![r]!) > 1e-12 ? s / A[r]![r]! : 0;
  }
  return w;
}

function predictRow(x: number[], w: number[]): number {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += x[i]! * w[i]!;
  return s;
}

interface PeerObs {
  protocol: Protocol;
  y: number;
  logTvl: number;
  change7d: number;
  ageYrs: number;
  multiChain: number;
  listedMs: number;
}

function buildCatRatioMap(trainPeers: PeerObs[], priorWeight = 12): { globalMed: number; byCat: Map<string, number> } {
  const allRatios = trainPeers.map((p) => p.y - p.logTvl);
  const globalMed = median(allRatios);
  const grouped = new Map<string, number[]>();
  for (const p of trainPeers) {
    const arr = grouped.get(p.protocol.category) ?? [];
    arr.push(p.y - p.logTvl);
    grouped.set(p.protocol.category, arr);
  }
  const byCat = new Map<string, number>();
  for (const [cat, vals] of grouped.entries()) {
    const catMed = median(vals);
    const shrunk = (vals.length * catMed + priorWeight * globalMed) / (vals.length + priorWeight);
    byCat.set(cat, shrunk);
  }
  return { globalMed, byCat };
}

type FeatureKey = 'cat_ratio' | 'change_7d' | 'age_years' | 'multi_chain';

function featureVec(
  p: { category: string; logTvl: number; change7d: number; ageYrs: number; multiChain: number },
  activeKeys: FeatureKey[],
  catStats: { globalMed: number; byCat: Map<string, number> }
): number[] {
  const v = [1, p.logTvl];
  for (const k of activeKeys) {
    if (k === 'cat_ratio') v.push(catStats.byCat.get(p.category) ?? catStats.globalMed);
    else if (k === 'change_7d') v.push(p.change7d);
    else if (k === 'age_years') v.push(p.ageYrs);
    else if (k === 'multi_chain') v.push(p.multiChain);
  }
  return v;
}

function evalActiveFeatures(
  peersSortedByAge: PeerObs[],
  activeKeys: FeatureKey[]
): { walkRmse: number; looRmse: number; looResiduals: number[]; fullCoefs: number[] } {
  const n = peersSortedByAge.length;
  const split = Math.floor(n * 0.7);
  const walkTrain = peersSortedByAge.slice(0, split);
  const walkTest = peersSortedByAge.slice(split);

  const walkCat = buildCatRatioMap(walkTrain);
  const walkX = walkTrain.map((p) =>
    featureVec({ category: p.protocol.category, logTvl: p.logTvl, change7d: p.change7d, ageYrs: p.ageYrs, multiChain: p.multiChain }, activeKeys, walkCat)
  );
  const walkW = fitRidge(walkX, walkTrain.map((p) => p.y));
  const walkPreds = walkTest.map((p) =>
    predictRow(
      featureVec({ category: p.protocol.category, logTvl: p.logTvl, change7d: p.change7d, ageYrs: p.ageYrs, multiChain: p.multiChain }, activeKeys, walkCat),
      walkW
    )
  );
  const walkRmseVal = rmse(walkTest.map((p) => p.y), walkPreds);

  const looPreds: number[] = [];
  const looResiduals: number[] = [];
  for (let i = 0; i < n; i++) {
    const train = peersSortedByAge.filter((_, idx) => idx !== i);
    const test = peersSortedByAge[i]!;
    const cat = buildCatRatioMap(train);
    const X = train.map((p) =>
      featureVec({ category: p.protocol.category, logTvl: p.logTvl, change7d: p.change7d, ageYrs: p.ageYrs, multiChain: p.multiChain }, activeKeys, cat)
    );
    const w = fitRidge(X, train.map((p) => p.y));
    const pred = predictRow(
      featureVec({ category: test.protocol.category, logTvl: test.logTvl, change7d: test.change7d, ageYrs: test.ageYrs, multiChain: test.multiChain }, activeKeys, cat),
      w
    );
    looPreds.push(pred);
    looResiduals.push(test.y - pred);
  }
  const looRmseVal = rmse(peersSortedByAge.map((p) => p.y), looPreds);

  const fullCat = buildCatRatioMap(peersSortedByAge);
  const fullX = peersSortedByAge.map((p) =>
    featureVec({ category: p.protocol.category, logTvl: p.logTvl, change7d: p.change7d, ageYrs: p.ageYrs, multiChain: p.multiChain }, activeKeys, fullCat)
  );
  const fullCoefs = fitRidge(fullX, peersSortedByAge.map((p) => p.y));

  return { walkRmse: walkRmseVal, looRmse: looRmseVal, looResiduals, fullCoefs };
}

function fmtCompactUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
}

function clampStep(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (t.length >= 20 && t.length <= 600) return t;
  if (t.length < 20) return `${t} (verify on-chain)`.slice(0, 600);
  return `${t.slice(0, 597)}...`;
}

function buildFarmPlan(
  p: Protocol,
  primaryChain: string,
  impliedUsd: number,
  tokenOddsPct: number,
  isWatchlist: boolean
): {
  gasUsd: number;
  capitalTierUsd: number;
  hoursEst: number;
  netHourlyUsd: number;
  verdict: BoardRow['verdict'];
  steps: string[];
} {
  const baseGas = CHAIN_GAS_USD[primaryChain] ?? 0.5;
  const txCount = p.category === 'Dexs' || p.category === 'Derivatives' ? 6 : 4;
  const gasUsd = Math.round(baseGas * txCount * 100) / 100;
  const capitalTierUsd = p.tvl_usd >= 250e6 ? 5000 : p.tvl_usd >= 50e6 ? 2500 : 1000;
  const hoursEst = p.category === 'Derivatives' || p.category === 'Dexs' ? 2.5 : 1.5;

  // Conservative expected airdrop allocation share for a tier-2 active wallet
  const walletShare = p.tvl_usd > 0 ? clamp((capitalTierUsd / p.tvl_usd) * 0.28, 3.5e-6, 9e-5) : 1.5e-5;
  const grossEvUsd = impliedUsd * (tokenOddsPct / 100) * walletShare * (isWatchlist ? 0.85 : 0.65);
  const netEvUsd = Math.max(0, grossEvUsd - gasUsd);
  const netHourlyUsd = Math.round((netEvUsd / hoursEst) * 10) / 10;

  let verdict: BoardRow['verdict'] = 'MONITOR';
  if ((isWatchlist && netHourlyUsd >= 18) || netHourlyUsd >= 28) verdict = 'HIGH CONVICTION';
  else if (netHourlyUsd >= 9) verdict = 'POSITIVE EV';
  else if (primaryChain === 'Ethereum' && p.tvl_usd >= 150e6) verdict = 'CAPITAL HEAVY';

  const cat = p.category;
  const tvlStr = fmtCompactUsd(p.tvl_usd);
  const impStr = fmtCompactUsd(impliedUsd);

  let step1 = `Bridge $${capitalTierUsd.toLocaleString('en-US')} into ${primaryChain} (~$${baseGas.toFixed(2)}/tx gas) and verify ${p.name} official contract endpoints.`;
  let step2 = `Deploy core ${cat} position on ${p.name} (${tvlStr} TVL) using split tranches to establish early active-wallet history.`;
  let step3 = `Maintain weekly cadence over 4 epochs (${hoursEst}h total effort) to qualify for loyalty multipliers without over-paying gas ($${gasUsd.toFixed(2)} est).`;
  let step4 = `Monitor governance/points snapshots and hedge directional exposure; implied ${impStr} FDV yields ~$${netHourlyUsd.toFixed(1)}/hr risk-adjusted EV.`;

  if (cat === 'Dexs' || cat === 'Derivatives') {
    step2 = `Execute 5–8 organic swaps or perp trades on ${p.name} (${primaryChain}) plus narrow-range LP near mid-price to build volume & fee-tier score.`;
  } else if (cat === 'Lending' || cat === 'Risk Curators' || cat === 'Onchain Capital Allocator') {
    step2 = `Supply $${capitalTierUsd.toLocaleString('en-US')} in blue-chip collateral or curated ${cat} vaults on ${p.name} and keep health factor > 1.8.`;
  } else if (cat === 'Restaking' || cat === 'Liquid Staking' || cat === 'Staking Pool') {
    step2 = `Stake or restake into ${p.name}'s primary ${primaryChain} vault to accrue native points + underlying staking yield simultaneously.`;
  } else if (cat === 'Yield' || cat === 'Yield Aggregator' || cat === 'Basis Trading') {
    step2 = `Deposit into ${p.name}'s flagship ${primaryChain} delta-neutral or yield vault and claim/compound rewards bi-weekly.`;
  } else if (cat === 'RWA' || cat === 'CDP' || cat === 'CeDeFi') {
    step2 = `Mint or hold ${p.name}'s yield-bearing receipt token on ${primaryChain} (${tvlStr} TVL) and pair in approved ecosystem pools.`;
  }

  return {
    gasUsd,
    capitalTierUsd,
    hoursEst,
    netHourlyUsd,
    verdict,
    steps: [clampStep(step1), clampStep(step2), clampStep(step3), clampStep(step4)],
  };
}

export function buildRadar(snapshot: Snapshot): RadarData {
  const asOfMs = parseDateMs(snapshot.as_of, Date.now());
  const watchlistSet = new Set<string>(snapshot.watchlist);

  const tokenizedPeersRaw = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0
  );
  const symbolWithoutMcap = snapshot.protocols.filter(
    (p) => !(p.mcap_usd !== null && p.mcap_usd > 0) && !(p.gecko_id === null && p.symbol === null)
  );
  const preTokenAll = snapshot.protocols.filter((p) => p.gecko_id === null && p.symbol === null);

  const watchlistProtocols = preTokenAll.filter((p) => watchlistSet.has(p.slug));
  const excludedWrappedBridge = preTokenAll.filter(
    (p) => !watchlistSet.has(p.slug) && EXCLUDED_CATEGORIES.has(p.category)
  );
  const earlyPool = preTokenAll.filter(
    (p) => !watchlistSet.has(p.slug) && !EXCLUDED_CATEGORIES.has(p.category)
  );

  // Build peer observations sorted by listed_at ascending for walk-forward validation
  const peerObs: PeerObs[] = tokenizedPeersRaw
    .map((p) => ({
      protocol: p,
      y: Math.log10(p.mcap_usd!),
      logTvl: Math.log10(Math.max(1, p.tvl_usd)),
      change7d: Math.asinh((p.change_7d ?? 0) / 100),
      ageYrs: ageYears(p.listed_at, asOfMs),
      multiChain: Math.log1p(p.chains.length),
      listedMs: parseDateMs(p.listed_at, asOfMs),
    }))
    .sort((a, b) => a.listedMs - b.listedMs);

  const baseline = evalActiveFeatures(peerObs, []);
  const candidateTerms: Array<{ key: FeatureKey; label: string }> = [
    { key: 'cat_ratio', label: 'Category Mcap/TVL Ratio' },
    { key: 'age_years', label: 'Protocol Age (Years)' },
    { key: 'change_7d', label: '7d TVL Momentum' },
    { key: 'multi_chain', label: 'Multi-Chain Breadth' },
  ];

  const activeKeys: FeatureKey[] = [];
  let bestWalk = baseline.walkRmse;
  let bestLoo = baseline.looRmse;
  const termResults: TermValidation[] = [];

  for (const term of candidateTerms) {
    const trialKeys = [...activeKeys, term.key];
    const res = evalActiveFeatures(peerObs, trialKeys);
    const walkDelta = res.walkRmse - bestWalk;
    const looDelta = res.looRmse - bestLoo;
    const kept = res.walkRmse < bestWalk && res.looRmse < bestLoo;
    if (kept) {
      activeKeys.push(term.key);
      bestWalk = res.walkRmse;
      bestLoo = res.looRmse;
    }
    termResults.push({
      key: term.key,
      label: term.label,
      kept,
      walkRmse: Number(res.walkRmse.toFixed(4)),
      looRmse: Number(res.looRmse.toFixed(4)),
      walkDelta: Number(walkDelta.toFixed(4)),
      looDelta: Number(looDelta.toFixed(4)),
      coef: Number((res.fullCoefs[res.fullCoefs.length - 1] ?? 0).toFixed(4)),
    });
  }

  const finalEval = evalActiveFeatures(peerObs, activeKeys);
  const fullCat = buildCatRatioMap(peerObs);
  const q25 = quantile(finalEval.looResiduals, 0.25);
  const q50 = quantile(finalEval.looResiduals, 0.5);
  const q75 = quantile(finalEval.looResiduals, 0.75);
  const medianMcapTvlRatio = Number(Math.pow(10, fullCat.globalMed).toFixed(3));

  // Empirical token odds by category (among non-excluded protocols)
  const catTokCounts = new Map<string, { tok: number; total: number }>();
  let globalTok = 0;
  let globalEligible = 0;
  for (const p of snapshot.protocols) {
    if (EXCLUDED_CATEGORIES.has(p.category) && !watchlistSet.has(p.slug)) continue;
    const isTok = p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0;
    globalTok += isTok;
    globalEligible += 1;
    const cur = catTokCounts.get(p.category) ?? { tok: 0, total: 0 };
    cur.tok += isTok;
    cur.total += 1;
    catTokCounts.set(p.category, cur);
  }
  const globalRate = globalEligible > 0 ? globalTok / globalEligible : 0.25;

  const scoreCandidate = (p: Protocol, bucket: 'watchlist' | 'early'): BoardRow => {
    const logTvl = Math.log10(Math.max(1, p.tvl_usd));
    const c7d = Math.asinh((p.change_7d ?? 0) / 100);
    const ageYrs = ageYears(p.listed_at, asOfMs);
    const multiChain = Math.log1p(p.chains.length);
    const fv = featureVec(
      { category: p.category, logTvl, change7d: c7d, ageYrs, multiChain },
      activeKeys,
      fullCat
    );
    const predLog = predictRow(fv, finalEval.fullCoefs);
    const impliedUsd = Math.max(1, Math.round(Math.pow(10, predLog + q50)));
    const lowUsd = Math.max(1, Math.round(Math.pow(10, predLog + q25)));
    const highUsd = Math.max(impliedUsd, Math.round(Math.pow(10, predLog + q75)));

    // Term attribution
    const baseLog = finalEval.fullCoefs[0]! + finalEval.fullCoefs[1]! * logTvl + q50;
    const tvlBaseUsd = Math.max(1, Math.round(Math.pow(10, baseLog)));
    const effectPct = (key: FeatureKey, val: number): number => {
      const idx = activeKeys.indexOf(key);
      if (idx === -1) return 0;
      const w = finalEval.fullCoefs[2 + idx]!;
      return Math.round((Math.pow(10, w * val) - 1) * 1000) / 10;
    };
    const catVal = fullCat.byCat.get(p.category) ?? fullCat.globalMed;

    // Empirical token odds
    const catStat = catTokCounts.get(p.category) ?? { tok: 0, total: 0 };
    const catRate = (catStat.tok + 8 * globalRate) / (catStat.total + 8);
    const tvlBoost = p.tvl_usd >= 100e6 ? 0.14 : p.tvl_usd >= 25e6 ? 0.07 : 0;
    const ageBoost = ageYrs >= 1.5 ? 0.08 : 0;
    const wlBoost = bucket === 'watchlist' ? 0.12 : 0;
    const tokenOddsPct = Math.round(clamp((catRate + tvlBoost + ageBoost + wlBoost) * 100, 12, 92));

    // Top 3 empirical tokenized peers (same category prioritized, then logTvl proximity)
    const peers: PeerRef[] = tokenizedPeersRaw
      .filter((tp) => !EXCLUDED_CATEGORIES.has(tp.category))
      .map((tp) => {
        const sameCat = tp.category === p.category ? 0 : 1;
        const dist = Math.abs(Math.log10(Math.max(1, tp.tvl_usd)) - logTvl) + sameCat * 3.5;
        return {
          dist,
          ref: {
            slug: tp.slug,
            name: tp.name,
            category: tp.category,
            tvl_usd: tp.tvl_usd,
            mcap_usd: tp.mcap_usd!,
            ratio: Number((tp.mcap_usd! / Math.max(1, tp.tvl_usd)).toFixed(2)),
          },
        };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3)
      .map((x) => x.ref);

    const primaryChain = p.chains[0] ?? 'Ethereum';
    const farm = buildFarmPlan(p, primaryChain, impliedUsd, tokenOddsPct, bucket === 'watchlist');

    return {
      rank: 0,
      slug: p.slug,
      name: p.name,
      bucket,
      category: p.category,
      chains: p.chains,
      primary_chain: primaryChain,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_years: Number(ageYrs.toFixed(2)),
      low_usd: lowUsd,
      implied_value_usd: impliedUsd,
      high_usd: highUsd,
      token_odds_pct: tokenOddsPct,
      gas_usd: farm.gasUsd,
      capital_tier_usd: farm.capitalTierUsd,
      hours_est: farm.hoursEst,
      net_hourly_usd: farm.netHourlyUsd,
      verdict: farm.verdict,
      attribution: {
        tvlBaseUsd,
        catEffectPct: effectPct('cat_ratio', catVal),
        ageEffectPct: effectPct('age_years', ageYrs),
        momentumEffectPct: effectPct('change_7d', c7d),
        chainEffectPct: effectPct('multi_chain', multiChain),
      },
      peers,
      farm_steps: farm.steps,
    };
  };

  const wlRows = watchlistProtocols.map((p) => scoreCandidate(p, 'watchlist'));
  const earlyRowsAll = earlyPool
    .map((p) => scoreCandidate(p, 'early'))
    .sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug));

  const earlyTarget = Math.max(0, 200 - wlRows.length);
  const earlySelected = earlyRowsAll.slice(0, earlyTarget);

  const combined = [...wlRows, ...earlySelected].sort(
    (a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug)
  );
  combined.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const categories = [...new Set(combined.map((r) => r.category))].sort();

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    reconciliation: {
      total: snapshot.protocols.length,
      tokenizedPeers: tokenizedPeersRaw.length,
      symbolWithoutMcap: symbolWithoutMcap.length,
      excludedWrappedBridge: excludedWrappedBridge.length,
      watchlistCovered: wlRows.length,
      earlyPool: earlyPool.length,
      earlyRanked: earlySelected.length,
      earlyDropped: Math.max(0, earlyRowsAll.length - earlySelected.length),
      boardRows: combined.length,
    },
    validation: {
      peerCount: peerObs.length,
      walkTrainCount: Math.floor(peerObs.length * 0.7),
      walkTestCount: peerObs.length - Math.floor(peerObs.length * 0.7),
      baselineWalkRmse: Number(baseline.walkRmse.toFixed(4)),
      baselineLooRmse: Number(baseline.looRmse.toFixed(4)),
      finalWalkRmse: Number(finalEval.walkRmse.toFixed(4)),
      finalLooRmse: Number(finalEval.looRmse.toFixed(4)),
      medianMcapTvlRatio,
      residualQuantiles: {
        p25: Number(q25.toFixed(4)),
        p50: Number(q50.toFixed(4)),
        p75: Number(q75.toFixed(4)),
      },
      terms: termResults,
    },
    categories,
    rows: combined,
  };
}
