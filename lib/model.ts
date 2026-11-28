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
  control?: boolean;
  walkError: number;
  cvError: number;
  walkDelta: number;
  cvDelta: number;
  walkMultMiss?: number;
  cvMultMiss?: number;
  coef: number;
}

export interface BootstrapParamSe {
  key: string;
  label: string;
  estimate: number;
  se: number;
}

export interface ValidationSummary {
  peerCount: number;
  walkTrainCount: number;
  walkTestCount: number;
  baselineWalkRmse: number;
  baselineLooRmse: number;
  baselineWalkMult: number;
  baselineLooMult: number;
  finalWalkRmse: number;
  finalLooRmse: number;
  finalWalkMult: number;
  finalLooMult: number;
  medianMcapTvlRatio: number;
  residualQuantiles: { p10: number; p25: number; p50: number; p75: number; p90: number };
  rangeHonesty: {
    loo50: number;
    walk50: number;
    loo80: number;
    walk80: number;
  };
  terms: TermValidation[];
  oddsValidation: {
    eligibleCount: number;
    tokenizedCount: number;
    baseRate: number;
    walkTrainCount: number;
    walkTestCount: number;
    baselineWalkBrier: number;
    baselineCvBrier: number;
    finalWalkBrier: number;
    finalCvBrier: number;
    terms: TermValidation[];
  };
  bootstrapRefits: number;
  bootstrapParams: BootstrapParamSe[];
}

export interface Reconciliation {
  total: number;
  rankedWatchlist: number;
  rankedEarly: number;
  earlyBelowRank200: number;
  pricedComp: number;
  tokenRecordedNoMcap: number;
  excludedPreToken: number;
  excludedTokenized: number;
  excludedTotal: number;
  boardRows: number;
}

export interface Attribution {
  tvlBaseUsd: number;
  sizeEffectPct: number;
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
  if_launches_low_usd: number;
  if_launches_usd: number;
  if_launches_high_usd: number;
  low_usd: number;
  implied_value_usd: number;
  high_usd: number;
  token_odds_pct: number;
  gas_usd: number;
  opp_cost_usd: number;
  capital_tier_usd: number;
  hours_est: number;
  wallet_share: number;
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

const TBILL_RATE = 0.045;
const HORIZON_WEEKS = 12;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle(arr: number[], seed: number): number[] {
  const out = [...arr];
  const rng = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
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

function multMiss(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return 1;
  const absErrs = yTrue.map((y, i) => Math.abs(y - yPred[i]!));
  return Math.pow(10, median(absErrs));
}

function brierScore(yTrue: number[], yProb: number[]): number {
  if (yTrue.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const d = yProb[i]! - yTrue[i]!;
    sum += d * d;
  }
  return sum / yTrue.length;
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
function fitRidge(X: number[][], y: number[], ridge = 0.05): number[] {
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
    A[j]![j]! += ridge;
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

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

/** L2-regularized logistic regression via IRLS (Newton-Raphson). */
function fitLogistic(X: number[][], y: number[], l2 = 2.0, iters = 16): number[] {
  const n = X.length;
  const p = X[0]!.length;
  const w = new Array<number>(p).fill(0);
  let pos = 0;
  for (let i = 0; i < n; i++) pos += y[i]!;
  const baseP = clamp(pos / Math.max(1, n), 1e-4, 1 - 1e-4);
  w[0] = Math.log(baseP / (1 - baseP));
  if (p === 1) return w;

  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(p).fill(0);
    const H: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let i = 0; i < n; i++) {
      const xi = X[i]!;
      const prob = clamp(sigmoid(predictRow(xi, w)), 1e-6, 1 - 1e-6);
      const err = prob - y[i]!;
      const wt = prob * (1 - prob);
      for (let j = 0; j < p; j++) {
        g[j]! += xi[j]! * err;
        for (let k = 0; k < p; k++) {
          H[j]![k]! += xi[j]! * xi[k]! * wt;
        }
      }
    }
    for (let j = 1; j < p; j++) {
      g[j]! += l2 * w[j]!;
      H[j]![j]! += l2;
    }
    H[0]![0]! += 1e-6;

    // Solve H * delta = g
    for (let col = 0; col < p; col++) {
      let pivot = col;
      for (let r = col + 1; r < p; r++) {
        if (Math.abs(H[r]![col]!) > Math.abs(H[pivot]![col]!)) pivot = r;
      }
      if (pivot !== col) {
        const tmp = H[col]!;
        H[col] = H[pivot]!;
        H[pivot] = tmp;
        const tg = g[col]!;
        g[col] = g[pivot]!;
        g[pivot] = tg;
      }
      const diag = H[col]![col]!;
      if (Math.abs(diag) < 1e-12) continue;
      for (let r = col + 1; r < p; r++) {
        const f = H[r]![col]! / diag;
        g[r]! -= f * g[col]!;
        for (let c = col; c < p; c++) H[r]![c]! -= f * H[col]![c]!;
      }
    }
    const delta = new Array<number>(p).fill(0);
    for (let r = p - 1; r >= 0; r--) {
      let s = g[r]!;
      for (let c = r + 1; c < p; c++) s -= H[r]![c]! * delta[c]!;
      delta[r] = Math.abs(H[r]![r]!) > 1e-12 ? s / H[r]![r]! : 0;
    }
    let maxStep = 0;
    for (let j = 0; j < p; j++) {
      w[j]! -= delta[j]!;
      maxStep = Math.max(maxStep, Math.abs(delta[j]!));
    }
    if (maxStep < 1e-5) break;
  }
  return w;
}

// ---------- Value-if-token-launches model ----------

interface PeerObs {
  protocol: Protocol;
  y: number;
  logTvl: number;
  change7d: number;
  negControl: number;
  ageYrs: number;
  multiChain: number;
  listedMs: number;
}

type ValueTermKey = 'size_curve' | 'cat_effect' | 'age_years' | 'change_7d' | 'multi_chain' | 'neg_control';

function buildCatResidualMap(
  trainPeers: PeerObs[],
  baseIntercept: number,
  baseSlope: number,
  ridge = 64
): Map<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const p of trainPeers) {
    const res = p.y - (baseIntercept + baseSlope * p.logTvl);
    const cur = sums.get(p.protocol.category) ?? { sum: 0, n: 0 };
    cur.sum += res;
    cur.n += 1;
    sums.set(p.protocol.category, cur);
  }
  const byCat = new Map<string, number>();
  for (const [cat, st] of sums.entries()) {
    byCat.set(cat, st.sum / (st.n + ridge));
  }
  return byCat;
}

function fitValueModel(
  trainPeers: PeerObs[],
  activeKeys: ValueTermKey[]
): {
  isFlat: boolean;
  flatMedianRatio: number;
  weights: number[];
  catMap: Map<string, number>;
  trainResiduals: number[];
} {
  const hasSizeCurve = activeKeys.includes('size_curve');
  const extraKeys = activeKeys.filter((k) => k !== 'size_curve');

  if (!hasSizeCurve && extraKeys.length === 0) {
    const medRatio = median(trainPeers.map((p) => p.y - p.logTvl));
    const residuals = trainPeers.map((p) => p.y - (p.logTvl + medRatio));
    return {
      isFlat: true,
      flatMedianRatio: medRatio,
      weights: [medRatio, 1],
      catMap: new Map(),
      trainResiduals: residuals,
    };
  }

  // Base fit for category residual calculation
  let baseIntercept = median(trainPeers.map((p) => p.y - p.logTvl));
  let baseSlope = 1.0;
  if (hasSizeCurve) {
    const baseW = fitRidge(
      trainPeers.map((p) => [1, p.logTvl]),
      trainPeers.map((p) => p.y),
      0.01
    );
    baseIntercept = baseW[0]!;
    baseSlope = baseW[1]!;
  }
  const catMap = buildCatResidualMap(trainPeers, baseIntercept, baseSlope, 64);

  const buildRow = (p: PeerObs): number[] => {
    const row = [1];
    if (hasSizeCurve) row.push(p.logTvl);
    for (const k of extraKeys) {
      if (k === 'cat_effect') row.push(catMap.get(p.protocol.category) ?? 0);
      else if (k === 'age_years') row.push(p.ageYrs);
      else if (k === 'change_7d') row.push(p.change7d);
      else if (k === 'multi_chain') row.push(p.multiChain);
      else if (k === 'neg_control') row.push(p.negControl);
    }
    return row;
  };

  // If !hasSizeCurve, regress (y - logTvl) on [1, ...extraKeys]
  const yTarget = hasSizeCurve ? trainPeers.map((p) => p.y) : trainPeers.map((p) => p.y - p.logTvl);
  const X = trainPeers.map(buildRow);
  const weights = fitRidge(X, yTarget, 0.05);
  const trainResiduals = trainPeers.map((p, i) => {
    const pred = (hasSizeCurve ? 0 : p.logTvl) + predictRow(X[i]!, weights);
    return p.y - pred;
  });

  return {
    isFlat: false,
    flatMedianRatio: baseIntercept,
    weights,
    catMap,
    trainResiduals,
  };
}

function predictValueModel(
  p: { category: string; logTvl: number; ageYrs: number; change7d: number; multiChain: number; negControl: number },
  activeKeys: ValueTermKey[],
  model: ReturnType<typeof fitValueModel>
): number {
  if (model.isFlat) {
    return p.logTvl + model.flatMedianRatio;
  }
  const hasSizeCurve = activeKeys.includes('size_curve');
  const extraKeys = activeKeys.filter((k) => k !== 'size_curve');
  const row = [1];
  if (hasSizeCurve) row.push(p.logTvl);
  for (const k of extraKeys) {
    if (k === 'cat_effect') row.push(model.catMap.get(p.category) ?? 0);
    else if (k === 'age_years') row.push(p.ageYrs);
    else if (k === 'change_7d') row.push(p.change7d);
    else if (k === 'multi_chain') row.push(p.multiChain);
    else if (k === 'neg_control') row.push(p.negControl);
  }
  return (hasSizeCurve ? 0 : p.logTvl) + predictRow(row, model.weights);
}

function evalValueFeatures(peersSortedByAge: PeerObs[], activeKeys: ValueTermKey[]) {
  const n = peersSortedByAge.length;
  const split = Math.floor(n * 0.7);
  const walkTrain = peersSortedByAge.slice(0, split);
  const walkTest = peersSortedByAge.slice(split);

  const walkModel = fitValueModel(walkTrain, activeKeys);
  const walkPreds = walkTest.map((p) =>
    predictValueModel(
      { category: p.protocol.category, logTvl: p.logTvl, ageYrs: p.ageYrs, change7d: p.change7d, multiChain: p.multiChain, negControl: p.negControl },
      activeKeys,
      walkModel
    )
  );
  const walkY = walkTest.map((p) => p.y);
  const walkRmseVal = rmse(walkY, walkPreds);
  const walkMultVal = multMiss(walkY, walkPreds);

  const walkQ25 = quantile(walkModel.trainResiduals, 0.25);
  const walkQ75 = quantile(walkModel.trainResiduals, 0.75);
  const walkQ10 = quantile(walkModel.trainResiduals, 0.1);
  const walkQ90 = quantile(walkModel.trainResiduals, 0.9);
  let walkIn50 = 0;
  let walkIn80 = 0;
  for (let i = 0; i < walkTest.length; i++) {
    const err = walkY[i]! - walkPreds[i]!;
    if (err >= walkQ25 && err <= walkQ75) walkIn50++;
    if (err >= walkQ10 && err <= walkQ90) walkIn80++;
  }

  const looPreds: number[] = [];
  const looResiduals: number[] = [];
  let looIn50 = 0;
  let looIn80 = 0;
  for (let i = 0; i < n; i++) {
    const train = peersSortedByAge.filter((_, idx) => idx !== i);
    const test = peersSortedByAge[i]!;
    const m = fitValueModel(train, activeKeys);
    const pred = predictValueModel(
      { category: test.protocol.category, logTvl: test.logTvl, ageYrs: test.ageYrs, change7d: test.change7d, multiChain: test.multiChain, negControl: test.negControl },
      activeKeys,
      m
    );
    const err = test.y - pred;
    looPreds.push(pred);
    looResiduals.push(err);
    const lq25 = quantile(m.trainResiduals, 0.25);
    const lq75 = quantile(m.trainResiduals, 0.75);
    const lq10 = quantile(m.trainResiduals, 0.1);
    const lq90 = quantile(m.trainResiduals, 0.9);
    if (err >= lq25 && err <= lq75) looIn50++;
    if (err >= lq10 && err <= lq90) looIn80++;
  }
  const allY = peersSortedByAge.map((p) => p.y);
  const looRmseVal = rmse(allY, looPreds);
  const looMultVal = multMiss(allY, looPreds);

  const fullModel = fitValueModel(peersSortedByAge, activeKeys);

  return {
    walkRmse: walkRmseVal,
    looRmse: looRmseVal,
    walkMult: walkMultVal,
    looMult: looMultVal,
    looResiduals,
    fullModel,
    loo50: (looIn50 / Math.max(1, n)) * 100,
    loo80: (looIn80 / Math.max(1, n)) * 100,
    walk50: (walkIn50 / Math.max(1, walkTest.length)) * 100,
    walk80: (walkIn80 / Math.max(1, walkTest.length)) * 100,
  };
}

// ---------- Empirical Token Launch Odds model ----------

interface OddsObs {
  protocol: Protocol;
  hasToken: number;
  logTvl: number;
  ageYrs: number;
  change7d: number;
  negControl: number;
  multiChain: number;
  listedMs: number;
}

type OddsTermKey = 'age_years' | 'cat_token_rate' | 'size_curve' | 'change_7d' | 'multi_chain' | 'neg_control';

function buildCatTokenRateMap(trainObs: OddsObs[], prior = 12): { baseLogit: number; byCat: Map<string, number> } {
  let tok = 0;
  for (const o of trainObs) tok += o.hasToken;
  const baseRate = clamp(tok / Math.max(1, trainObs.length), 0.02, 0.98);
  const baseLogit = Math.log(baseRate / (1 - baseRate));

  const sums = new Map<string, { tok: number; n: number }>();
  for (const o of trainObs) {
    const cur = sums.get(o.protocol.category) ?? { tok: 0, n: 0 };
    cur.tok += o.hasToken;
    cur.n += 1;
    sums.set(o.protocol.category, cur);
  }
  const byCat = new Map<string, number>();
  for (const [cat, st] of sums.entries()) {
    const rate = clamp((st.tok + prior * baseRate) / (st.n + prior), 0.02, 0.98);
    byCat.set(cat, Math.log(rate / (1 - rate)) - baseLogit);
  }
  return { baseLogit, byCat };
}

function fitOddsModel(trainObs: OddsObs[], activeKeys: OddsTermKey[]) {
  const catStats = buildCatTokenRateMap(trainObs, 12);
  if (activeKeys.length === 0) {
    let tok = 0;
    for (const o of trainObs) tok += o.hasToken;
    const rate = clamp(tok / Math.max(1, trainObs.length), 1e-4, 1 - 1e-4);
    return {
      isFlat: true,
      flatRate: rate,
      weights: [Math.log(rate / (1 - rate))],
      means: [0],
      stds: [1],
      catStats,
    };
  }

  const rawCols = (o: OddsObs): number[] => {
    const cols: number[] = [];
    for (const k of activeKeys) {
      if (k === 'age_years') cols.push(o.ageYrs);
      else if (k === 'cat_token_rate') cols.push(catStats.byCat.get(o.protocol.category) ?? 0);
      else if (k === 'size_curve') cols.push(o.logTvl);
      else if (k === 'change_7d') cols.push(o.change7d);
      else if (k === 'multi_chain') cols.push(o.multiChain);
      else if (k === 'neg_control') cols.push(o.negControl);
    }
    return cols;
  };

  const rawMatrix = trainObs.map(rawCols);
  const p = activeKeys.length;
  const means = new Array<number>(p).fill(0);
  const stds = new Array<number>(p).fill(1);

  for (let j = 0; j < p; j++) {
    let s = 0;
    for (let i = 0; i < trainObs.length; i++) s += rawMatrix[i]![j]!;
    means[j] = s / Math.max(1, trainObs.length);
    let v = 0;
    for (let i = 0; i < trainObs.length; i++) {
      const d = rawMatrix[i]![j]! - means[j]!;
      v += d * d;
    }
    stds[j] = Math.max(1e-4, Math.sqrt(v / Math.max(1, trainObs.length)));
  }

  const X = rawMatrix.map((row) => [1, ...row.map((val, j) => (val - means[j]!) / stds[j]!)]);
  const y = trainObs.map((o) => o.hasToken);
  const weights = fitLogistic(X, y, 2.5, 18);

  return { isFlat: false, flatRate: 0.5, weights, means, stds, catStats };
}

function predictOddsModel(
  o: { category: string; logTvl: number; ageYrs: number; change7d: number; multiChain: number; negControl: number },
  activeKeys: OddsTermKey[],
  model: ReturnType<typeof fitOddsModel>
): number {
  if (model.isFlat) return model.flatRate;
  const raw: number[] = [];
  for (const k of activeKeys) {
    if (k === 'age_years') raw.push(o.ageYrs);
    else if (k === 'cat_token_rate') raw.push(model.catStats.byCat.get(o.category) ?? 0);
    else if (k === 'size_curve') raw.push(o.logTvl);
    else if (k === 'change_7d') raw.push(o.change7d);
    else if (k === 'multi_chain') raw.push(o.multiChain);
    else if (k === 'neg_control') raw.push(o.negControl);
  }
  const x = [1, ...raw.map((val, j) => (val - model.means[j]!) / model.stds[j]!)];
  return sigmoid(predictRow(x, model.weights));
}

function evalOddsFeatures(obsSortedByAge: OddsObs[], activeKeys: OddsTermKey[]) {
  const n = obsSortedByAge.length;
  const split = Math.floor(n * 0.7);
  const walkTrain = obsSortedByAge.slice(0, split);
  const walkTest = obsSortedByAge.slice(split);

  const walkModel = fitOddsModel(walkTrain, activeKeys);
  const walkProbs = walkTest.map((o) =>
    predictOddsModel(
      { category: o.protocol.category, logTvl: o.logTvl, ageYrs: o.ageYrs, change7d: o.change7d, multiChain: o.multiChain, negControl: o.negControl },
      activeKeys,
      walkModel
    )
  );
  const walkBrier = brierScore(walkTest.map((o) => o.hasToken), walkProbs);

  // Deterministic 10-fold CV
  const cvPreds = new Array<number>(n).fill(0);
  const folds = 10;
  for (let f = 0; f < folds; f++) {
    const train: OddsObs[] = [];
    const testIdx: number[] = [];
    for (let i = 0; i < n; i++) {
      if (i % folds === f) testIdx.push(i);
      else train.push(obsSortedByAge[i]!);
    }
    const m = fitOddsModel(train, activeKeys);
    for (const idx of testIdx) {
      const o = obsSortedByAge[idx]!;
      cvPreds[idx] = predictOddsModel(
        { category: o.protocol.category, logTvl: o.logTvl, ageYrs: o.ageYrs, change7d: o.change7d, multiChain: o.multiChain, negControl: o.negControl },
        activeKeys,
        m
      );
    }
  }
  const cvBrier = brierScore(obsSortedByAge.map((o) => o.hasToken), cvPreds);
  const fullModel = fitOddsModel(obsSortedByAge, activeKeys);

  return { walkBrier, cvBrier, fullModel };
}

// ---------- Formatting & Farm Blueprints ----------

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
  isWatchlist: boolean
): {
  gasUsd: number;
  oppCostUsd: number;
  capitalTierUsd: number;
  hoursEst: number;
  walletShare: number;
  netHourlyUsd: number;
  verdict: BoardRow['verdict'];
  steps: string[];
} {
  const baseGas = CHAIN_GAS_USD[primaryChain] ?? 0.5;
  const txCount = p.category === 'Dexs' || p.category === 'Derivatives' ? 6 : 4;
  const gasUsd = Math.round(baseGas * txCount * 100) / 100;
  const capitalTierUsd = p.tvl_usd >= 250e6 ? 5000 : p.tvl_usd >= 50e6 ? 2500 : 1000;
  const hoursEst = p.category === 'Derivatives' || p.category === 'Dexs' ? 2.5 : 1.5;

  // 4.5% T-bill opportunity cost over 12-week horizon
  const oppCostUsd = Math.round(capitalTierUsd * TBILL_RATE * (HORIZON_WEEKS / 52) * 100) / 100;
  const totalCostUsd = gasUsd + oppCostUsd;

  // Conservative expected airdrop allocation share for a tier-2 active wallet
  const walletShare = p.tvl_usd > 0 ? clamp((capitalTierUsd / p.tvl_usd) * 0.35, 6e-6, 1.4e-4) : 2e-5;
  const grossEvUsd = impliedUsd * walletShare * (isWatchlist ? 0.9 : 0.7);
  const netEvUsd = grossEvUsd - totalCostUsd;
  const netHourlyUsd = Math.round((netEvUsd / hoursEst) * 10) / 10;

  let verdict: BoardRow['verdict'] = 'MONITOR';
  if ((isWatchlist && netHourlyUsd >= 18) || netHourlyUsd >= 32) verdict = 'HIGH CONVICTION';
  else if (netHourlyUsd >= 8) verdict = 'POSITIVE EV';
  else if (primaryChain === 'Ethereum' && p.tvl_usd >= 120e6) verdict = 'CAPITAL HEAVY';

  const cat = p.category;
  const tvlStr = fmtCompactUsd(p.tvl_usd);
  const impStr = fmtCompactUsd(impliedUsd);

  const step1 = `Bridge $${capitalTierUsd.toLocaleString('en-US')} to ${primaryChain} (~$${baseGas.toFixed(2)}/tx gas; $${oppCostUsd.toFixed(0)} 12wk T-bill opp. cost) and verify ${p.name} contracts.`;
  let step2 = `Deploy core ${cat} position on ${p.name} (${tvlStr} TVL) using split tranches to establish early active-wallet history.`;
  const step3 = `Maintain bi-weekly cadence over ${HORIZON_WEEKS} weeks (${hoursEst}h total) to qualify for loyalty multipliers while keeping gas ~$${gasUsd.toFixed(2)}.`;
  const step4 = `Track points/governance snapshots and hedge directional risk; ${impStr} prob-weighted FDV yields $${netHourlyUsd.toFixed(1)}/hr net EV.`;

  if (cat === 'Dexs' || cat === 'Derivatives') {
    step2 = `Execute 5–8 organic swaps or perp trades on ${p.name} (${primaryChain}) plus narrow-range LP near mid-price to build volume & fee score.`;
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
    oppCostUsd,
    capitalTierUsd,
    hoursEst,
    walletShare,
    netHourlyUsd,
    verdict,
    steps: [clampStep(step1), clampStep(step2), clampStep(step3), clampStep(step4)],
  };
}

export function buildRadar(snapshot: Snapshot): RadarData {
  const asOfMs = parseDateMs(snapshot.as_of, Date.now());
  const watchlistSet = new Set<string>(snapshot.watchlist);

  // Exact 758-protocol accounting into mutually exclusive buckets
  const watchlistProtocols: Protocol[] = [];
  const earlyPool: Protocol[] = [];
  const pricedCompRaw: Protocol[] = [];
  const tokenRecordedNoMcap: Protocol[] = [];
  const excludedPreToken: Protocol[] = [];
  const excludedTokenized: Protocol[] = [];

  for (const p of snapshot.protocols) {
    const isWl = watchlistSet.has(p.slug);
    const isExcl = EXCLUDED_CATEGORIES.has(p.category) && !isWl;
    const hasMcap = p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
    const hasTokId = p.gecko_id !== null || p.symbol !== null;

    if (isWl) watchlistProtocols.push(p);
    else if (isExcl) {
      if (hasMcap || hasTokId) excludedTokenized.push(p);
      else excludedPreToken.push(p);
    } else if (hasMcap) pricedCompRaw.push(p);
    else if (hasTokId) tokenRecordedNoMcap.push(p);
    else earlyPool.push(p);
  }

  // 1. Value-if-token-launches model on pricedCompRaw
  const sortedPriced = [...pricedCompRaw].sort(
    (a, b) => parseDateMs(a.listed_at, asOfMs) - parseDateMs(b.listed_at, asOfMs) || a.slug.localeCompare(b.slug)
  );
  const shuffledC7dVal = deterministicShuffle(
    sortedPriced.map((p) => Math.asinh((p.change_7d ?? 0) / 100)),
    20261114
  );
  const peerObs: PeerObs[] = sortedPriced.map((p, idx) => ({
    protocol: p,
    y: Math.log10(p.mcap_usd!),
    logTvl: Math.log10(Math.max(1, p.tvl_usd)),
    change7d: Math.asinh((p.change_7d ?? 0) / 100),
    negControl: shuffledC7dVal[idx]!,
    ageYrs: ageYears(p.listed_at, asOfMs),
    multiChain: Math.log1p(p.chains.length),
    listedMs: parseDateMs(p.listed_at, asOfMs),
  }));

  const valBaseline = evalValueFeatures(peerObs, []);
  const valCandidates: Array<{ key: ValueTermKey; label: string; control?: boolean }> = [
    { key: 'size_curve', label: 'Size curve (ln TVL)' },
    { key: 'cat_effect', label: 'Category effect (ridge 64)' },
    { key: 'age_years', label: 'Protocol age (years listed)' },
    { key: 'change_7d', label: '7d TVL growth' },
    { key: 'multi_chain', label: 'Chain breadth (ln chains)' },
    { key: 'neg_control', label: 'Negative control (permuted 7d)', control: true },
  ];

  const activeValKeys: ValueTermKey[] = [];
  let bestValWalk = valBaseline.walkRmse;
  let bestValLoo = valBaseline.looRmse;
  const valTermResults: TermValidation[] = [];

  for (const term of valCandidates) {
    const trialKeys = [...activeValKeys, term.key];
    const res = evalValueFeatures(peerObs, trialKeys);
    const walkDelta = res.walkRmse - bestValWalk;
    const looDelta = res.looRmse - bestValLoo;
    const kept = !term.control && res.walkRmse < bestValWalk && res.looRmse < bestValLoo;
    if (kept) {
      activeValKeys.push(term.key);
      bestValWalk = res.walkRmse;
      bestValLoo = res.looRmse;
    }
    valTermResults.push({
      key: term.key,
      label: term.label,
      kept,
      control: term.control,
      walkError: Number(res.walkRmse.toFixed(4)),
      cvError: Number(res.looRmse.toFixed(4)),
      walkDelta: Number(walkDelta.toFixed(4)),
      cvDelta: Number(looDelta.toFixed(4)),
      walkMultMiss: Number(res.walkMult.toFixed(2)),
      cvMultMiss: Number(res.looMult.toFixed(2)),
      coef: Number((res.fullModel.weights[res.fullModel.weights.length - 1] ?? 0).toFixed(4)),
    });
  }

  const finalValEval = evalValueFeatures(peerObs, activeValKeys);
  const q10 = quantile(finalValEval.looResiduals, 0.1);
  const q25 = quantile(finalValEval.looResiduals, 0.25);
  const q50 = quantile(finalValEval.looResiduals, 0.5);
  const q75 = quantile(finalValEval.looResiduals, 0.75);
  const q90 = quantile(finalValEval.looResiduals, 0.9);
  const medianMcapTvlRatio = Number(Math.pow(10, median(peerObs.map((p) => p.y - p.logTvl))).toFixed(3));

  // 2. Empirical Token Launch Odds model on all non-excluded protocols
  const eligibleRaw = [...watchlistProtocols, ...earlyPool, ...pricedCompRaw, ...tokenRecordedNoMcap].sort(
    (a, b) => parseDateMs(a.listed_at, asOfMs) - parseDateMs(b.listed_at, asOfMs) || a.slug.localeCompare(b.slug)
  );
  const shuffledC7dOdds = deterministicShuffle(
    eligibleRaw.map((p) => Math.asinh((p.change_7d ?? 0) / 100)),
    20261115
  );
  const oddsObs: OddsObs[] = eligibleRaw.map((p, idx) => ({
    protocol: p,
    hasToken: (p.mcap_usd !== null && p.mcap_usd > 0) || p.gecko_id !== null || p.symbol !== null ? 1 : 0,
    logTvl: Math.log10(Math.max(1, p.tvl_usd)),
    ageYrs: ageYears(p.listed_at, asOfMs),
    change7d: Math.asinh((p.change_7d ?? 0) / 100),
    negControl: shuffledC7dOdds[idx]!,
    multiChain: Math.log1p(p.chains.length),
    listedMs: parseDateMs(p.listed_at, asOfMs),
  }));

  const oddsBaseline = evalOddsFeatures(oddsObs, []);
  const oddsCandidates: Array<{ key: OddsTermKey; label: string; control?: boolean }> = [
    { key: 'age_years', label: 'Age (years listed)' },
    { key: 'cat_token_rate', label: 'Category token rate (ridge)' },
    { key: 'size_curve', label: 'Size curve (ln TVL)' },
    { key: 'change_7d', label: '7d TVL growth' },
    { key: 'multi_chain', label: 'Chain breadth (ln chains)' },
    { key: 'neg_control', label: 'Negative control (permuted 7d)', control: true },
  ];

  const activeOddsKeys: OddsTermKey[] = [];
  let bestOddsWalk = oddsBaseline.walkBrier;
  let bestOddsCv = oddsBaseline.cvBrier;
  const oddsTermResults: TermValidation[] = [];

  for (const term of oddsCandidates) {
    const trialKeys = [...activeOddsKeys, term.key];
    const res = evalOddsFeatures(oddsObs, trialKeys);
    const walkDelta = res.walkBrier - bestOddsWalk;
    const cvDelta = res.cvBrier - bestOddsCv;
    const kept = !term.control && res.walkBrier < bestOddsWalk && res.cvBrier < bestOddsCv;
    if (kept) {
      activeOddsKeys.push(term.key);
      bestOddsWalk = res.walkBrier;
      bestOddsCv = res.cvBrier;
    }
    oddsTermResults.push({
      key: term.key,
      label: term.label,
      kept,
      control: term.control,
      walkError: Number(res.walkBrier.toFixed(4)),
      cvError: Number(res.cvBrier.toFixed(4)),
      walkDelta: Number(walkDelta.toFixed(4)),
      cvDelta: Number(cvDelta.toFixed(4)),
      coef: Number((res.fullModel.weights[res.fullModel.weights.length - 1] ?? 0).toFixed(4)),
    });
  }

  const finalOddsEval = evalOddsFeatures(oddsObs, activeOddsKeys);
  const tokenizedTotal = oddsObs.reduce((acc, o) => acc + o.hasToken, 0);

  // 3. 200 Deterministic Bootstrap Refits for Parameter Standard Errors
  const BOOTSTRAP_REPS = 200;
  const rng = mulberry32(8882026);
  const bootIntercepts: number[] = [];
  const bootSlopes: number[] = [];
  const bootMedMults: number[] = [];
  const bootOddsIntercepts: number[] = [];
  const bootOddsFirstTerms: number[] = [];

  for (let b = 0; b < BOOTSTRAP_REPS; b++) {
    const samplePeers: PeerObs[] = [];
    for (let i = 0; i < peerObs.length; i++) {
      samplePeers.push(peerObs[Math.floor(rng() * peerObs.length)]!);
    }
    const bm = fitValueModel(samplePeers, activeValKeys);
    bootIntercepts.push(bm.weights[0] ?? 0);
    if (activeValKeys.includes('size_curve')) {
      bootSlopes.push(bm.weights[1] ?? 1);
    }
    bootMedMults.push(Math.pow(10, median(samplePeers.map((p) => p.y - p.logTvl))));

    const sampleOdds: OddsObs[] = [];
    for (let i = 0; i < oddsObs.length; i++) {
      sampleOdds.push(oddsObs[Math.floor(rng() * oddsObs.length)]!);
    }
    const om = fitOddsModel(sampleOdds, activeOddsKeys);
    bootOddsIntercepts.push(om.weights[0] ?? 0);
    if (om.weights.length > 1) {
      bootOddsFirstTerms.push(om.weights[1] ?? 0);
    }
  }

  const stdDev = (arr: number[]): number => {
    if (arr.length < 2) return 0;
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const v = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / (arr.length - 1);
    return Math.sqrt(v);
  };

  const bootstrapParams: BootstrapParamSe[] = [
    {
      key: 'median_mult',
      label: 'Median Mcap/TVL',
      estimate: medianMcapTvlRatio,
      se: Number(stdDev(bootMedMults).toFixed(3)),
    },
    {
      key: 'val_intercept',
      label: 'Value intercept (log10)',
      estimate: Number((finalValEval.fullModel.weights[0] ?? 0).toFixed(3)),
      se: Number(stdDev(bootIntercepts).toFixed(3)),
    },
  ];
  if (activeValKeys.includes('size_curve')) {
    bootstrapParams.push({
      key: 'size_slope',
      label: 'Size curve slope',
      estimate: Number((finalValEval.fullModel.weights[1] ?? 1).toFixed(3)),
      se: Number(stdDev(bootSlopes).toFixed(3)),
    });
  }
  bootstrapParams.push({
    key: 'odds_intercept',
    label: 'Odds logit intercept',
    estimate: Number((finalOddsEval.fullModel.weights[0] ?? 0).toFixed(3)),
    se: Number(stdDev(bootOddsIntercepts).toFixed(3)),
  });
  if (activeOddsKeys.length > 0) {
    bootstrapParams.push({
      key: 'odds_lead',
      label: `Odds: ${oddsCandidates.find((c) => c.key === activeOddsKeys[0])?.label ?? activeOddsKeys[0]}`,
      estimate: Number((finalOddsEval.fullModel.weights[1] ?? 0).toFixed(3)),
      se: Number(stdDev(bootOddsFirstTerms).toFixed(3)),
    });
  }

  // 4. Score Watchlist (40) + Early Pool (171 -> top 160)
  const scoreCandidate = (p: Protocol, bucket: 'watchlist' | 'early'): BoardRow => {
    const logTvl = Math.log10(Math.max(1, p.tvl_usd));
    const c7d = Math.asinh((p.change_7d ?? 0) / 100);
    const ageYrs = ageYears(p.listed_at, asOfMs);
    const multiChain = Math.log1p(p.chains.length);
    const obsInput = {
      category: p.category,
      logTvl,
      ageYrs,
      change7d: c7d,
      multiChain,
      negControl: 0,
    };

    const predLog = predictValueModel(obsInput, activeValKeys, finalValEval.fullModel);
    const ifLaunchesUsd = Math.max(1, Math.round(Math.pow(10, predLog + q50)));
    const ifLaunchesLowUsd = Math.max(1, Math.round(Math.pow(10, predLog + q25)));
    const ifLaunchesHighUsd = Math.max(ifLaunchesUsd, Math.round(Math.pow(10, predLog + q75)));

    const rawOdds = predictOddsModel(obsInput, activeOddsKeys, finalOddsEval.fullModel);
    const tokenOddsPct = Math.round(clamp(rawOdds * 100, 8, 95));

    const impliedUsd = Math.max(1, Math.round(ifLaunchesUsd * (tokenOddsPct / 100)));
    const lowUsd = Math.max(1, Math.round(ifLaunchesLowUsd * (tokenOddsPct / 100)));
    const highUsd = Math.max(impliedUsd, Math.round(ifLaunchesHighUsd * (tokenOddsPct / 100)));

    // Term attribution
    const hasSize = activeValKeys.includes('size_curve');
    const extraValKeys = activeValKeys.filter((k) => k !== 'size_curve');
    const tvlBaseLog = logTvl + Math.log10(medianMcapTvlRatio);
    const tvlBaseUsd = Math.max(1, Math.round(Math.pow(10, tvlBaseLog)));

    const sizePredLog = (finalValEval.fullModel.weights[0] ?? 0) + (hasSize ? (finalValEval.fullModel.weights[1] ?? 1) * logTvl : logTvl) + q50;
    const sizeEffectPct = hasSize ? Math.round((Math.pow(10, sizePredLog - tvlBaseLog) - 1) * 1000) / 10 : 0;

    const getExtraEffectPct = (key: ValueTermKey, val: number): number => {
      const idx = extraValKeys.indexOf(key);
      if (idx === -1) return 0;
      const wIdx = (hasSize ? 2 : 1) + idx;
      const w = finalValEval.fullModel.weights[wIdx] ?? 0;
      return Math.round((Math.pow(10, w * val) - 1) * 1000) / 10;
    };

    // Top 3 empirical tokenized peers (non-excluded only!)
    const peers: PeerRef[] = pricedCompRaw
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
    const farm = buildFarmPlan(p, primaryChain, impliedUsd, bucket === 'watchlist');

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
      if_launches_low_usd: ifLaunchesLowUsd,
      if_launches_usd: ifLaunchesUsd,
      if_launches_high_usd: ifLaunchesHighUsd,
      low_usd: lowUsd,
      implied_value_usd: impliedUsd,
      high_usd: highUsd,
      token_odds_pct: tokenOddsPct,
      gas_usd: farm.gasUsd,
      opp_cost_usd: farm.oppCostUsd,
      capital_tier_usd: farm.capitalTierUsd,
      hours_est: farm.hoursEst,
      wallet_share: farm.walletShare,
      net_hourly_usd: farm.netHourlyUsd,
      verdict: farm.verdict,
      attribution: {
        tvlBaseUsd,
        sizeEffectPct,
        catEffectPct: getExtraEffectPct('cat_effect', finalValEval.fullModel.catMap.get(p.category) ?? 0),
        ageEffectPct: getExtraEffectPct('age_years', ageYrs),
        momentumEffectPct: getExtraEffectPct('change_7d', c7d),
        chainEffectPct: getExtraEffectPct('multi_chain', multiChain),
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
      rankedWatchlist: wlRows.length,
      rankedEarly: earlySelected.length,
      earlyBelowRank200: Math.max(0, earlyRowsAll.length - earlySelected.length),
      pricedComp: pricedCompRaw.length,
      tokenRecordedNoMcap: tokenRecordedNoMcap.length,
      excludedPreToken: excludedPreToken.length,
      excludedTokenized: excludedTokenized.length,
      excludedTotal: excludedPreToken.length + excludedTokenized.length,
      boardRows: combined.length,
    },
    validation: {
      peerCount: peerObs.length,
      walkTrainCount: Math.floor(peerObs.length * 0.7),
      walkTestCount: peerObs.length - Math.floor(peerObs.length * 0.7),
      baselineWalkRmse: Number(valBaseline.walkRmse.toFixed(4)),
      baselineLooRmse: Number(valBaseline.looRmse.toFixed(4)),
      baselineWalkMult: Number(valBaseline.walkMult.toFixed(2)),
      baselineLooMult: Number(valBaseline.looMult.toFixed(2)),
      finalWalkRmse: Number(finalValEval.walkRmse.toFixed(4)),
      finalLooRmse: Number(finalValEval.looRmse.toFixed(4)),
      finalWalkMult: Number(finalValEval.walkMult.toFixed(2)),
      finalLooMult: Number(finalValEval.looMult.toFixed(2)),
      medianMcapTvlRatio,
      residualQuantiles: {
        p10: Number(q10.toFixed(4)),
        p25: Number(q25.toFixed(4)),
        p50: Number(q50.toFixed(4)),
        p75: Number(q75.toFixed(4)),
        p90: Number(q90.toFixed(4)),
      },
      rangeHonesty: {
        loo50: Number(finalValEval.loo50.toFixed(1)),
        walk50: Number(finalValEval.walk50.toFixed(1)),
        loo80: Number(finalValEval.loo80.toFixed(1)),
        walk80: Number(finalValEval.walk80.toFixed(1)),
      },
      terms: valTermResults,
      oddsValidation: {
        eligibleCount: oddsObs.length,
        tokenizedCount: tokenizedTotal,
        baseRate: Number((tokenizedTotal / Math.max(1, oddsObs.length)).toFixed(3)),
        walkTrainCount: Math.floor(oddsObs.length * 0.7),
        walkTestCount: oddsObs.length - Math.floor(oddsObs.length * 0.7),
        baselineWalkBrier: Number(oddsBaseline.walkBrier.toFixed(4)),
        baselineCvBrier: Number(oddsBaseline.cvBrier.toFixed(4)),
        finalWalkBrier: Number(finalOddsEval.walkBrier.toFixed(4)),
        finalCvBrier: Number(finalOddsEval.cvBrier.toFixed(4)),
        terms: oddsTermResults,
      },
      bootstrapRefits: BOOTSTRAP_REPS,
      bootstrapParams,
    },
    categories,
    rows: combined,
  };
}
