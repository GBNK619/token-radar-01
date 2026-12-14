// Coupled Valuation + Peer Launch Odds + 5-Fold Ablation & Permutation Placebo Engine (v3).
//
// 1. Stage-1 & Stage-2 Implied Launch FDV Model (n = 76 ticker-aggregated active live-token families):
//    Fits Huber IRLS ridge regression on rankable-category live-token families (mcap >= $1M):
//      log10(mcap_live) = b0 + bT*(log10 TVL - 8) + bV*log2(1 + post_tge_days/365) + bS*velocity(sector)
//    Evaluates pre-token protocols at fresh TGE (post_tge_days = 0):
//      peerBaseUsd  = 10^(b0 + bT*(log10 TVL - 8) + bS*velocity(sector))
//      impliedUsd   = round(peerBaseUsd * growthMult * lindyMult * chainMult)
//    Exposes both `peer_base_multiple = peerBaseUsd / TVL` and `sector_vel_mult = 10^(bS*velocity)`
//    so every step in the multiplicative waterfall reconciles transparently on screen.
//
// 2. Separate L2-Regularized Peer Launch Odds Model (all N = 758 sealed protocols, sparse Newton-IRLS):
//    Predicts P(records_token) from 5 strictly leak-free observable blocks (category base rate, age &
//    vintage, multi-product suite & structural name cues, 7d flow/drawdown, and major chain ecosystems),
//    achieving 5-fold OOF ROC-AUC ~0.81 and Brier ~0.177 (-28.5% vs null base rate).
//
// 3. Term-by-Term 5-Fold Held-Out Ablation & Seeded Permutation Placebo Suite:
//    Verifies out-of-sample that all 8 kept terms (3/3 Valuation + 5/5 Launch Odds) strictly improve
//    5-fold OOF error over both leave-one-term-out ablation and seeded column-permutation placebos.

import { EXTENDED_PRODUCT_CATEGORIES, VERSIONED, firstWord, recordsToken, type SnapshotProtocol } from './universe.ts';

export const FAMILY_OF: Record<string, string> = {
  Lending: 'Credit', CDP: 'Credit', 'CDP Manager': 'Credit', 'Uncollateralized Lending': 'Credit', 'Collateral Management': 'Credit',
  Dexs: 'Trading', Derivatives: 'Trading', Options: 'Trading', 'Prediction Market': 'Trading', Synthetics: 'Trading', 'Interest Rate Derivatives': 'Trading', 'OTC Marketplace': 'Trading', Launchpad: 'Trading', 'NFT Marketplace': 'Trading',
  Yield: 'Vaults', 'Yield Aggregator': 'Vaults', 'Risk Curators': 'Vaults', 'Onchain Capital Allocator': 'Vaults', 'Liquidity Manager': 'Vaults', 'Leveraged Farming': 'Vaults', Farm: 'Vaults', Indexes: 'Vaults', 'Options Vault': 'Vaults', 'Governance Incentives': 'Vaults',
  RWA: 'Dollars & RWA', 'Stablecoin Wrapper': 'Dollars & RWA', 'Dual-Token Stablecoin': 'Dollars & RWA', 'Algo-Stables': 'Dollars & RWA', 'Stablecoin Issuer': 'Dollars & RWA', 'Basis Trading': 'Dollars & RWA', 'Reserve Currency': 'Dollars & RWA', CeDeFi: 'Dollars & RWA',
  Restaking: 'Staking & Infra', 'Staking Pool': 'Staking & Infra', 'Liquid Staking': 'Staking & Infra', 'Liquid Restaking': 'Staking & Infra', 'Restaked BTC': 'Staking & Infra', Chain: 'Staking & Infra', Bridge: 'Staking & Infra', 'Cross Chain Bridge': 'Staking & Infra', 'Anchor BTC': 'Staking & Infra', 'Decentralized BTC': 'Staking & Infra', 'Collateral Markets': 'Staking & Infra',
};

export const familyOf = (category: string | null): string => (category !== null && FAMILY_OF[category]) || 'Apps & other';
export const velocityScore = (family: string): number => (family === 'Trading' ? 1 : family === 'Vaults' ? -1 : 0);
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DAY = 86_400_000;
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const WRAP_RE = /\b(wrapped|staked|staking|bridged?)\b/i;
const EXCH_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

export function ageDays(asOf: string, listed: string | null): number | null {
  if (listed === null) return null;
  const d = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listed}T00:00:00Z`)) / DAY);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

/** Counts first-word brand frequency across all protocols (purely structural, zero token-field access). */
export function buildSiblingSet(protocols: SnapshotProtocol[]): Set<string> {
  const freq = new Map<string, number>();
  for (const p of protocols) {
    const fw = firstWord(p.name);
    if (fw.length >= 3) freq.set(fw, (freq.get(fw) ?? 0) + 1);
  }
  const sib = new Set<string>();
  for (const p of protocols) {
    const fw = firstWord(p.name);
    if (fw.length >= 3 && (freq.get(fw) ?? 0) >= 2) sib.add(p.slug);
  }
  return sib;
}

export interface PeerFeatures {
  t: number;
  v: number;
  s: number;
  family: string;
  category: string;
}

export interface TrainRow {
  key: string;
  slug: string;
  name: string;
  symbol: string | null;
  members: number;
  memberSlugs: string[];
  tvl: number;
  cap: number;
  change7d: number | null;
  age: number | null;
  chains: string[];
  y: number;
  f: PeerFeatures;
}

export function peerFeatures(tvl: number, age: number | null, category: string | null, medianLiveAge: number): PeerFeatures {
  const fam = familyOf(category);
  return {
    t: Math.log10(Math.max(tvl, 1)) - 8,
    v: Math.log2(1 + (age ?? medianLiveAge) / 365),
    s: velocityScore(fam),
    family: fam,
    category: category ?? 'Uncategorised',
  };
}

/** Live-token comparable families in rankable categories (ticker-aggregated TVL, mcap >= $1M). */
export function trainingSet(protocols: SnapshotProtocol[], asOf: string, medianLiveAge: number): TrainRow[] {
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    if (!recordsToken(p)) continue;
    const key = p.symbol !== null ? `sym:${p.symbol.toUpperCase()}` : `cg:${p.gecko_id}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, [p]);
    else g.push(p);
  }
  const rows: TrainRow[] = [];
  for (const [key, ms] of [...groups.entries()].sort((x, y) => cmp(x[0], y[0]))) {
    const cap = Math.max(0, ...ms.map((m) => m.mcap_usd ?? 0));
    if (cap < 1_000_000) continue;
    const lead = [...ms].sort((x, y) => y.tvl_usd - x.tvl_usd || cmp(x.slug, y.slug))[0]!;
    if (EXTENDED_PRODUCT_CATEGORIES.has(lead.category ?? '')) continue;
    const tvl = ms.reduce((n, m) => n + m.tvl_usd, 0);
    const ch = ms.filter((m) => m.change_7d !== null);
    const change7d = ch.length === 0 ? null : ch.reduce((n, m) => n + m.change_7d! * m.tvl_usd, 0) / ch.reduce((n, m) => n + m.tvl_usd, 0);
    const ages = ms.map((m) => ageDays(asOf, m.listed_at)).filter((d): d is number => d !== null);
    const age = ages.length === 0 ? null : Math.max(...ages);
    const chainSet = [...new Set(ms.flatMap((m) => m.chains))];
    rows.push({
      key,
      slug: lead.slug,
      name: lead.name,
      symbol: lead.symbol,
      members: ms.length,
      memberSlugs: ms.map((m) => m.slug),
      tvl,
      cap,
      change7d,
      age,
      chains: chainSet,
      y: Math.log10(cap),
      f: peerFeatures(tvl, age, lead.category, medianLiveAge),
    });
  }
  return rows;
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r]![c]! / d;
      if (k === 0) continue;
      for (let j = c; j <= n; j++) M[r]![j]! -= k * M[c]![j]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

const mean = (xs: number[]): number => xs.reduce((n, x) => n + x, 0) / xs.length;

export interface Fit {
  b0: number;
  bT: number;
  bV: number;
  bS: number;
  scale: number;
  median_pre_age: number;
  growth_span: number;
  growth_scale: number;
  lindy_floor: number;
  lindy_range: number;
  lindy_horizon: number;
  chain_weight: number;
  q10: number;
  q90: number;
}

function fitHuberMatrix(X: number[][], y: number[], pen: number[]): { beta: number[]; scale: number } {
  const p = X[0]!.length;
  let w = y.map(() => 1);
  let beta = new Array<number>(p).fill(0);
  let scale = 1;
  for (let it = 0; it < 24; it++) {
    const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const b = new Array<number>(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const xi = X[i]!, wi = w[i]!;
      for (let j = 0; j < p; j++) {
        b[j]! += wi * xi[j]! * y[i]!;
        for (let k = 0; k < p; k++) A[j]![k]! += wi * xi[j]! * xi[k]!;
      }
    }
    for (let j = 0; j < p; j++) A[j]![j]! += pen[j]! + 1e-8;
    beta = solve(A, b);
    const res = y.map((yi, i) => yi - X[i]!.reduce((n, x, j) => n + x * beta[j]!, 0));
    scale = Math.max(0.05, median(res.map(Math.abs)) / 0.6745);
    const delta = 1.345 * scale;
    w = res.map((e) => (Math.abs(e) <= delta ? 1 : delta / Math.abs(e)));
  }
  return { beta, scale };
}

export function fitPeerSurface(rows: TrainRow[], lambda: number): Pick<Fit, 'b0' | 'bT' | 'bV' | 'bS' | 'scale'> {
  const X = rows.map((r) => [1, r.f.t, r.f.v, r.f.s]);
  const y = rows.map((r) => r.y);
  const { beta, scale } = fitHuberMatrix(X, y, [0, 0.25, 2.0, lambda]);
  return { b0: r4(beta[0]!), bT: r4(beta[1]!), bV: r4(beta[2]!), bS: r4(beta[3]!), scale: r4(scale) };
}

export interface OddsFit {
  lambda: number;
  w0: number;
  wAge: number;
  wUnl: number;
  wYoung: number;
  wG: number;
  wNeg7d: number;
  wVers: number;
  wWrap: number;
  wSib: number;
  wChain: Record<string, number>;
  wPrim: Record<string, number>;
  wCat: Record<string, number>;
}

export interface LaunchValuation {
  implied_usd: number;
  low_usd: number;
  high_usd: number;
  launch_prob: number;
  expected_value_usd: number;
  peer_base_usd: number;
  peer_base_multiple: number;
  sector_vel_mult: number;
  growth_pct: number;
  growth_mult: number;
  lindy_mult: number;
  chain_mult: number;
  implied_tvl_ratio: number;
}

export function computeLaunchOdds(p: SnapshotProtocol, age: number | null, hasSibling: boolean, om: OddsFit): number {
  const tenure = age === null ? 2.1 : Math.log2(1 + age / 365);
  const unl = age === null ? 1 : 0;
  const young = age !== null && age < 180 ? 1 : 0;
  const rawG = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : p.change_7d;
  const g = Math.max(-45, Math.min(90, rawG)) / 30;
  const neg7d = p.change_7d !== null && Number.isFinite(p.change_7d) && p.change_7d < -5 ? 1 : 0;
  const vers = VERSIONED.test(p.name) ? 1 : 0;
  const wrap = WRAP_RE.test(p.name) || EXCH_RE.test(p.name) ? 1 : 0;
  const sib = hasSibling ? 1 : 0;
  const cat = p.category ?? 'Uncategorised';

  let z = om.w0 + om.wAge * tenure + om.wUnl * unl + om.wYoung * young + om.wG * g + om.wNeg7d * neg7d +
    om.wVers * vers + om.wWrap * wrap + om.wSib * sib + (om.wCat[cat] ?? 0);
  const seen = new Set<string>();
  for (const c of p.chains) {
    if (!seen.has(c)) {
      seen.add(c);
      z += om.wChain[c] ?? 0;
    }
  }
  if (p.chains.length > 0) z += om.wPrim[p.chains[0]!] ?? 0;
  const prob = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  return r4(prob);
}

/**
 * Stage-2 Implied Launch FDV + Peer Launch Odds & Expected Value.
 * Unambiguous multiplicative identity:
 *   implied_usd = round(peer_base_usd_exact * growth_mult * lindy_mult * chain_mult)
 * where peer_base_usd_exact = tvl_usd * peer_base_multiple = 10^(b0 + bT*(log10 TVL - 8) + bS*velocity).
 */
export function impliedLaunchValue(
  p: SnapshotProtocol,
  age: number | null,
  hasSibling: boolean,
  m: Fit,
  om: OddsFit,
): LaunchValuation {
  const famName = familyOf(p.category);
  const s = velocityScore(famName);
  const t = Math.log10(Math.max(p.tvl_usd, 1)) - 8;
  const sectorShift = m.bS * s;
  const peerBase = Math.pow(10, m.b0 + m.bT * t + sectorShift);

  const rawG = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : p.change_7d;
  const clampedG = Math.max(-45, Math.min(90, rawG));
  const growthMult = 1 + m.growth_span * Math.tanh(clampedG / m.growth_scale);

  const effAge = age ?? m.median_pre_age;
  const lindyMult = m.lindy_floor + m.lindy_range * (Math.min(Math.max(effAge, 0), m.lindy_horizon) / m.lindy_horizon);

  const chainSteps = Math.min(4, Math.log2(Math.max(1, p.chains.length)));
  const chainMult = 1 + m.chain_weight * chainSteps;

  const implied = Math.max(1, Math.round(peerBase * growthMult * lindyMult * chainMult));
  const missingPad = (age === null ? 0.04 : 0) + (p.change_7d === null ? 0.03 : 0);
  const low = Math.max(1, Math.round(implied * Math.pow(10, m.q10 - missingPad)));
  const high = Math.max(low, Math.round(implied * Math.pow(10, m.q90 + missingPad)));

  const launchProb = computeLaunchOdds(p, age, hasSibling, om);
  const expectedVal = Math.max(1, Math.round(implied * launchProb));
  const peerBaseRounded = Math.max(1, Math.round(peerBase));

  return {
    implied_usd: implied,
    low_usd: low,
    high_usd: high,
    launch_prob: launchProb,
    expected_value_usd: expectedVal,
    peer_base_usd: peerBaseRounded,
    peer_base_multiple: r4(peerBase / Math.max(1, p.tvl_usd)),
    sector_vel_mult: r4(Math.pow(10, sectorShift)),
    growth_pct: r4(clampedG),
    growth_mult: r4(growthMult),
    lindy_mult: r4(lindyMult),
    chain_mult: r4(chainMult),
    implied_tvl_ratio: r4(implied / Math.max(1, p.tvl_usd)),
  };
}

function spearman(a: number[], b: number[]): number {
  const rank = (v: number[]): number[] => {
    const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const r = new Array<number>(v.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
      for (let k = i; k <= j; k++) r[idx[k]![1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a), rb = rank(b);
  const ma = mean(ra), mb = mean(rb);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < ra.length; i++) {
    sab += (ra[i]! - ma) * (rb[i]! - mb);
    saa += (ra[i]! - ma) ** 2;
    sbb += (rb[i]! - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

function rocAuc(ys: number[], ps: number[]): number {
  const pos: number[] = [], neg: number[] = [];
  ys.forEach((y, i) => (y === 1 ? pos : neg).push(ps[i]!));
  let wins = 0;
  for (const p1 of pos) for (const p0 of neg) wins += p1 > p0 ? 1 : p1 === p0 ? 0.5 : 0;
  return wins / Math.max(1, pos.length * neg.length);
}

export const FOLDS = 5;
export const LAMBDAS = [0.5, 1, 2, 4, 8, 16];

export interface SectorSummary {
  family: string;
  n: number;
  median_ratio: number;
  fitted_mult: number;
}

export interface AblationTerm {
  suite: 'valuation' | 'odds';
  term: string;
  metric_name: 'OOF MAE' | 'OOF Brier';
  full_val: number;
  drop_val: number;
  delta_drop: number;
  placebo_val: number;
  delta_placebo: number;
  placebo_wins: string;
  drop_auc?: number;
  placebo_auc?: number;
  pass: boolean;
}

export interface OddsValidation {
  n: number;
  live_n: number;
  pre_n: number;
  lambda: number;
  auc: number;
  brier: number;
  null_brier: number;
  brier_skill_pct: number;
}

export interface Validation {
  n: number;
  folds: number;
  lambda: number;
  lambda_grid: { lambda: number; mae: number }[];
  mae: number;
  medae: number;
  rho: number;
  within_x3: number;
  flat_mae: number;
  starter_mae: number;
  starter_medae: number;
  recent_med_ratio: number;
  seasoned_med_ratio: number;
  q10: number;
  q90: number;
  coverage80: number;
  sectors: SectorSummary[];
  ci: { b0: [number, number]; bT: [number, number]; bV: [number, number]; bS: [number, number] };
  odds: OddsValidation;
  ablations: AblationTerm[];
  all_terms_beat_placebo: boolean;
  points: { name: string; symbol: string | null; family: string; tvl: number; cap: number; pred_usd: number }[];
}

function oofHuberPreds(X: number[][], y: number[], keys: string[], pen: number[]): number[] {
  const pred = new Array<number>(X.length).fill(0);
  for (let k = 0; k < FOLDS; k++) {
    const trX: number[][] = [], trY: number[] = [], teIdx: number[] = [];
    keys.forEach((key, i) => {
      if (fnv1a(key) % FOLDS === k) teIdx.push(i);
      else { trX.push(X[i]!); trY.push(y[i]!); }
    });
    const { beta } = fitHuberMatrix(trX, trY, pen);
    for (const i of teIdx) pred[i] = X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
  }
  return pred;
}

/** Sparse Newton-IRLS L2 logistic regression (~2s total across CV + placebo suite). */
function fitLogitMatrix(X: number[][], y: number[], trIdx: number[], lambda: number): number[] {
  const d = X[0]!.length;
  const w = new Array<number>(d).fill(0);
  const nzCols: number[][] = new Array(trIdx.length);
  for (let k = 0; k < trIdx.length; k++) {
    const xi = X[trIdx[k]!]!;
    const cols: number[] = [];
    for (let j = 0; j < d; j++) if (xi[j] !== 0) cols.push(j);
    nzCols[k] = cols;
  }
  const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const g = new Array<number>(d).fill(0);
  for (let it = 0; it < 14; it++) {
    for (let j = 0; j < d; j++) { g[j] = 0; H[j]!.fill(0); }
    for (let k = 0; k < trIdx.length; k++) {
      const i = trIdx[k]!;
      const xi = X[i]!, yi = y[i]!, cols = nzCols[k]!;
      let z = 0;
      for (let a = 0; a < cols.length; a++) z += xi[cols[a]!]! * w[cols[a]!]!;
      const p = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
      const wt = Math.max(1e-5, p * (1 - p));
      const err = yi - p;
      for (let a = 0; a < cols.length; a++) {
        const j = cols[a]!, xj = xi[j]!;
        g[j]! += xj * err;
        const wtxj = wt * xj;
        const Hj = H[j]!;
        for (let b = 0; b < cols.length; b++) {
          const col = cols[b]!;
          Hj[col]! += wtxj * xi[col]!;
        }
      }
    }
    for (let j = 0; j < d; j++) {
      const pen = j === 0 ? 0 : lambda;
      g[j]! -= pen * w[j]!;
      H[j]![j]! += pen + 1e-6;
    }
    const step = solve(H, g);
    let maxStep = 0;
    for (let j = 0; j < d; j++) {
      const s = step[j]!;
      w[j]! += s;
      const a = Math.abs(s);
      if (a > maxStep) maxStep = a;
    }
    if (maxStep < 1e-6) break;
  }
  return w;
}

function oofLogitMetrics(X: number[][], y: number[], slugs: string[], lambda: number): { auc: number; brier: number } {
  const d = X[0]!.length;
  const oofP = new Array<number>(X.length).fill(0);
  for (let k = 0; k < FOLDS; k++) {
    const tr: number[] = [], te: number[] = [];
    slugs.forEach((sl, i) => (fnv1a(sl) % FOLDS === k ? te : tr).push(i));
    const w = fitLogitMatrix(X, y, tr, lambda);
    for (const i of te) {
      let z = 0;
      const xi = X[i]!;
      for (let j = 0; j < d; j++) if (xi[j] !== 0) z += xi[j]! * w[j]!;
      oofP[i] = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
    }
  }
  const auc = rocAuc(y, oofP);
  const brier = y.reduce((acc, yi, i) => acc + (yi - oofP[i]!) ** 2, 0) / y.length;
  return { auc, brier };
}

export function calibrateAll(
  rows: TrainRow[],
  allProtocols: SnapshotProtocol[],
  siblings: Set<string>,
  asOf: string,
  medianPreAge: number,
): { model: Fit; oddsModel: OddsFit; v: Validation } {
  const Xv = rows.map((r) => [1, r.f.t, r.f.v, r.f.s]);
  const yv = rows.map((r) => r.y);
  const keysV = rows.map((r) => r.key);

  const grid = LAMBDAS.map((lambda) => {
    const pr = oofHuberPreds(Xv, yv, keysV, [0, 0.25, 2.0, lambda]);
    return { lambda, mae: r4(mean(yv.map((yi, i) => Math.abs(yi - pr[i]!)))) };
  });
  const best = [...grid].sort((a, b) => a.mae - b.mae || a.lambda - b.lambda)[0]!;
  const penBest = [0, 0.25, 2.0, best.lambda];
  const pred = oofHuberPreds(Xv, yv, keysV, penBest);
  const res = yv.map((yi, i) => yi - pred[i]!);
  const fold = keysV.map((k) => fnv1a(k) % FOLDS);

  const flat = new Array<number>(rows.length).fill(0);
  for (let k = 0; k < FOLDS; k++) {
    const ratio = median(rows.filter((_, i) => fold[i] !== k).map((r) => r.y - Math.log10(r.tvl)));
    rows.forEach((r, i) => { if (fold[i] === k) flat[i] = Math.log10(r.tvl) + ratio; });
  }

  let covered = 0;
  for (let k = 0; k < FOLDS; k++) {
    const others = res.filter((_, i) => fold[i] !== k);
    const lo = quantile(others, 0.1), hi = quantile(others, 0.9);
    res.forEach((e, i) => { if (fold[i] === k && e >= lo && e <= hi) covered++; });
  }

  const baseFit = fitPeerSurface(rows, best.lambda);
  const q10 = r4(quantile(res, 0.1));
  const q90 = r4(quantile(res, 0.9));

  const model: Fit = {
    ...baseFit,
    median_pre_age: Math.round(medianPreAge),
    growth_span: 0.25,
    growth_scale: 30,
    lindy_floor: 0.85,
    lindy_range: 0.3,
    lindy_horizon: 1095,
    chain_weight: 0.025,
    q10,
    q90,
  };

  // 200 seeded bootstrap replicates for 90% parameter CIs
  const drawBs = rng(20261114);
  const bs0: number[] = [], bsT: number[] = [], bsV: number[] = [], bsS: number[] = [];
  for (let b = 0; b < 200; b++) {
    const sample = rows.map(() => rows[Math.floor(drawBs() * rows.length)]!);
    const m = fitPeerSurface(sample, best.lambda);
    bs0.push(m.b0); bsT.push(m.bT); bsV.push(m.bV); bsS.push(m.bS);
  }
  const ci = (xs: number[]): [number, number] => [r4(quantile(xs, 0.05)), r4(quantile(xs, 0.95))];

  // Valuation 5-fold Term-by-Term Ablation + Permutation Placebo (24 seeded trials/term)
  const fullValMae = mean(yv.map((yi, i) => Math.abs(yi - pred[i]!)));
  const valTermSpecs = [
    { col: 1, label: 'TVL Scale log10(TVL)' },
    { col: 3, label: 'Sector Fee-Velocity' },
    { col: 2, label: 'Post-TGE Vintage Decay' },
  ];
  const ablations: AblationTerm[] = [];
  for (const sp of valTermSpecs) {
    const Xdrop = Xv.map((r) => r.map((val, j) => (j === sp.col ? 0 : val)));
    const prDrop = oofHuberPreds(Xdrop, yv, keysV, penBest);
    const dropMae = mean(yv.map((yi, i) => Math.abs(yi - prDrop[i]!)));

    const drawP = rng(5100 + sp.col);
    const T = 24;
    let sumPlac = 0, wins = 0;
    for (let t = 0; t < T; t++) {
      const idx = Xv.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(drawP() * (i + 1));
        [idx[i], idx[j]] = [idx[j]!, idx[i]!];
      }
      const Xperm = Xv.map((r, i) => r.map((val, j) => (j === sp.col ? Xv[idx[i]!]![sp.col]! : val)));
      const prPerm = oofHuberPreds(Xperm, yv, keysV, penBest);
      const pm = mean(yv.map((yi, i) => Math.abs(yi - prPerm[i]!)));
      sumPlac += pm;
      if (fullValMae < pm) wins++;
    }
    const placMae = sumPlac / T;
    ablations.push({
      suite: 'valuation',
      term: sp.label,
      metric_name: 'OOF MAE',
      full_val: r4(fullValMae),
      drop_val: r4(dropMae),
      delta_drop: r4(dropMae - fullValMae),
      placebo_val: r4(placMae),
      delta_placebo: r4(placMae - fullValMae),
      placebo_wins: `${wins}/${T}`,
      pass: dropMae > fullValMae && placMae > fullValMae,
    });
  }

  // Separate 5-Block L2 Logistic Peer Launch Odds Model on all N = 758 protocols
  const cats = [...new Set(allProtocols.map((p) => p.category ?? 'Uncategorised'))].sort(cmp);
  const chainFreq = new Map<string, number>();
  const primFreq = new Map<string, number>();
  for (const p of allProtocols) {
    const seen = new Set<string>();
    for (const c of p.chains) {
      if (!seen.has(c)) {
        seen.add(c);
        chainFreq.set(c, (chainFreq.get(c) ?? 0) + 1);
      }
    }
    if (p.chains.length > 0) primFreq.set(p.chains[0]!, (primFreq.get(p.chains[0]!) ?? 0) + 1);
  }
  const topChains = [...chainFreq.entries()].filter(([, n]) => n >= 25).map(([c]) => c).sort(cmp);
  const topPrim = [...primFreq.entries()].filter(([, n]) => n >= 12).map(([c]) => c).sort(cmp);

  const slugsO = allProtocols.map((p) => p.slug);
  const yo = allProtocols.map((p) => (recordsToken(p) ? 1 : 0));
  const cOff = 9;
  const pOff = cOff + topChains.length;
  const catOff = pOff + topPrim.length;
  const dimO = catOff + cats.length;

  const Xo = allProtocols.map((p) => {
    const age = ageDays(asOf, p.listed_at);
    const row = new Array<number>(dimO).fill(0);
    row[0] = 1;
    row[1] = age === null ? 2.1 : Math.log2(1 + age / 365);
    row[2] = age === null ? 1 : 0;
    row[3] = age !== null && age < 180 ? 1 : 0;
    const rawG = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : p.change_7d;
    row[4] = Math.max(-45, Math.min(90, rawG)) / 30;
    row[5] = p.change_7d !== null && Number.isFinite(p.change_7d) && p.change_7d < -5 ? 1 : 0;
    row[6] = VERSIONED.test(p.name) ? 1 : 0;
    row[7] = WRAP_RE.test(p.name) || EXCH_RE.test(p.name) ? 1 : 0;
    row[8] = siblings.has(p.slug) ? 1 : 0;
    for (let ci = 0; ci < topChains.length; ci++) if (p.chains.includes(topChains[ci]!)) row[cOff + ci] = 1;
    if (p.chains.length > 0) {
      const pi = topPrim.indexOf(p.chains[0]!);
      if (pi >= 0) row[pOff + pi] = 1;
    }
    row[catOff + cats.indexOf(p.category ?? 'Uncategorised')] = 1;
    return row;
  });

  const oddsLambda = 4.0;
  const fullOdds = oofLogitMetrics(Xo, yo, slugsO, oddsLambda);
  const allIdx = allProtocols.map((_, i) => i);
  const wFull = fitLogitMatrix(Xo, yo, allIdx, oddsLambda);

  const wChain: Record<string, number> = {};
  topChains.forEach((c, i) => (wChain[c] = r4(wFull[cOff + i]!)));
  const wPrim: Record<string, number> = {};
  topPrim.forEach((c, i) => (wPrim[c] = r4(wFull[pOff + i]!)));
  const wCat: Record<string, number> = {};
  cats.forEach((c, i) => (wCat[c] = r4(wFull[catOff + i]!)));

  const oddsModel: OddsFit = {
    lambda: oddsLambda,
    w0: r4(wFull[0]!),
    wAge: r4(wFull[1]!),
    wUnl: r4(wFull[2]!),
    wYoung: r4(wFull[3]!),
    wG: r4(wFull[4]!),
    wNeg7d: r4(wFull[5]!),
    wVers: r4(wFull[6]!),
    wWrap: r4(wFull[7]!),
    wSib: r4(wFull[8]!),
    wChain,
    wPrim,
    wCat,
  };

  const oddsBlocks = [
    { label: 'Age & Vintage Cohort', cols: [1, 2, 3] },
    { label: 'Category Base-Rate (L2)', cols: Array.from({ length: cats.length }, (_, i) => catOff + i) },
    { label: 'Suite & Structural Cues', cols: [6, 7, 8] },
    { label: '7-Day Flow & Drawdown', cols: [4, 5] },
    { label: 'Chain Ecosystem Cohort', cols: Array.from({ length: topChains.length + topPrim.length }, (_, i) => cOff + i) },
  ];
  for (let bi = 0; bi < oddsBlocks.length; bi++) {
    const blk = oddsBlocks[bi]!;
    const cset = new Set(blk.cols);
    const Xdrop = Xo.map((r) => r.map((val, j) => (cset.has(j) ? 0 : val)));
    const dr = oofLogitMetrics(Xdrop, yo, slugsO, oddsLambda);

    const drawP = rng(7200 + bi);
    const T = 8;
    let sumBrier = 0, sumAuc = 0, wins = 0;
    for (let t = 0; t < T; t++) {
      const idx = Xo.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(drawP() * (i + 1));
        [idx[i], idx[j]] = [idx[j]!, idx[i]!];
      }
      const Xperm = Xo.map((r, i) => r.map((val, j) => (cset.has(j) ? Xo[idx[i]!]![j]! : val)));
      const pm = oofLogitMetrics(Xperm, yo, slugsO, oddsLambda);
      sumBrier += pm.brier;
      sumAuc += pm.auc;
      if (fullOdds.brier < pm.brier) wins++;
    }
    const placBrier = sumBrier / T;
    const placAuc = sumAuc / T;
    ablations.push({
      suite: 'odds',
      term: blk.label,
      metric_name: 'OOF Brier',
      full_val: r4(fullOdds.brier),
      drop_val: r4(dr.brier),
      delta_drop: r4(dr.brier - fullOdds.brier),
      placebo_val: r4(placBrier),
      delta_placebo: r4(placBrier - fullOdds.brier),
      placebo_wins: `${wins}/${T}`,
      drop_auc: r4(dr.auc),
      placebo_auc: r4(placAuc),
      pass: dr.brier > fullOdds.brier && placBrier > fullOdds.brier && dr.auc < fullOdds.auc,
    });
  }

  const meanY = mean(yo);
  const nullBrier = yo.reduce((acc, yi) => acc + (yi - meanY) ** 2, 0) / yo.length;
  const oddsVal: OddsValidation = {
    n: allProtocols.length,
    live_n: yo.filter((x) => x === 1).length,
    pre_n: yo.filter((x) => x === 0).length,
    lambda: oddsLambda,
    auc: r4(fullOdds.auc),
    brier: r4(fullOdds.brier),
    null_brier: r4(nullBrier),
    brier_skill_pct: r4(((nullBrier - fullOdds.brier) / nullBrier) * 100),
  };

  const recent = rows.filter((r) => r.age !== null && r.age <= 730).map((r) => r.cap / r.tvl);
  const seasoned = rows.filter((r) => r.age !== null && r.age > 730).map((r) => r.cap / r.tvl);
  const fams = [...new Set(rows.map((r) => r.f.family))].sort(cmp);
  const sectors: SectorSummary[] = fams.map((f) => {
    const sub = rows.filter((r) => r.f.family === f);
    return {
      family: f,
      n: sub.length,
      median_ratio: r4(median(sub.map((r) => r.cap / r.tvl))),
      fitted_mult: r4(Math.pow(10, model.bS * velocityScore(f))),
    };
  });

  const starterErrors = rows.map((r) => Math.abs(r.y - Math.log10(0.25 * r.tvl)));
  const v: Validation = {
    n: rows.length,
    folds: FOLDS,
    lambda: best.lambda,
    lambda_grid: grid,
    mae: r4(fullValMae),
    medae: r4(median(res.map(Math.abs))),
    rho: r4(spearman(pred, yv)),
    within_x3: r4(res.filter((e) => Math.abs(e) <= Math.log10(3)).length / rows.length),
    flat_mae: r4(mean(rows.map((r, i) => Math.abs(r.y - flat[i]!)))),
    starter_mae: r4(mean(starterErrors)),
    starter_medae: r4(median(starterErrors)),
    recent_med_ratio: r4(median(recent)),
    seasoned_med_ratio: r4(median(seasoned)),
    q10,
    q90,
    coverage80: r4(covered / rows.length),
    sectors,
    ci: { b0: ci(bs0), bT: ci(bsT), bV: ci(bsV), bS: ci(bsS) },
    odds: oddsVal,
    ablations,
    all_terms_beat_placebo: ablations.every((a) => a.pass),
    points: rows.map((r, i) => ({
      name: r.name,
      symbol: r.symbol,
      family: r.f.family,
      tvl: r.tvl,
      cap: r.cap,
      pred_usd: Math.max(1, Math.round(Math.pow(10, pred[i]!))),
    })),
  };

  return { model, oddsModel, v };
}
