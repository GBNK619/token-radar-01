// Two-stage implied-launch valuation model calibrated on the sealed snapshot's live-token peers.
//
// Stage 1 (Empirical Peer Surface, n = 93 rankable-category live-token families):
//   Live-token rows sharing a ticker (e.g. Aave V1..V4) are aggregated into one token family so market cap
//   is matched against total protocol TVL rather than a single pool. Non-protocol wrapper/custody categories
//   excluded from the radar (Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX)
//   are excluded from calibration as well.
//
//   log10(mcap_live) = b0 + bT*(log10 TVL - 8) + bV*log2(1 + post_tge_days/365) + u_sector + u_cat + eps
//
//   Fitted via Huber iteratively reweighted ridge regression (IRLS, delta = 1.345 * MAD/0.6745), with
//   sector/category shrinkage lambda selected by 5-fold deterministic out-of-fold MAE. Notice bV < 0 in
//   live tokens: recent launches (<=2y) trade at ~0.40x TVL while 4-5y post-TGE tokens decay to ~0.20x.
//
// Stage 2 (Pre-Token Implied Launch Value at TGE, post_tge_days = 0):
//   Evaluates the peer surface at fresh launch (v = 0) and applies three bounded multipliers derived
//   strictly from the protocol's own snapshot fields (7-day TVL momentum, pre-token Lindy operating age
//   without token emissions, and multi-chain deployment breadth), plus 80% split-conformal bands [P10, P90]
//   from the 5-fold held-out peer residuals. Zero protocol names are special-cased.

import { EXTENDED_PRODUCT_CATEGORIES, type SnapshotProtocol } from './universe.ts';

export const FAMILY_OF: Record<string, string> = {
  Lending: 'Credit', CDP: 'Credit', 'CDP Manager': 'Credit', 'Uncollateralized Lending': 'Credit', 'Collateral Management': 'Credit',
  Dexs: 'Trading', Derivatives: 'Trading', Options: 'Trading', 'Prediction Market': 'Trading', Synthetics: 'Trading', 'Interest Rate Derivatives': 'Trading', 'OTC Marketplace': 'Trading', Launchpad: 'Trading', 'NFT Marketplace': 'Trading',
  Yield: 'Vaults', 'Yield Aggregator': 'Vaults', 'Risk Curators': 'Vaults', 'Onchain Capital Allocator': 'Vaults', 'Liquidity Manager': 'Vaults', 'Leveraged Farming': 'Vaults', Farm: 'Vaults', Indexes: 'Vaults', 'Options Vault': 'Vaults', 'Governance Incentives': 'Vaults',
  RWA: 'Dollars & RWA', 'Stablecoin Wrapper': 'Dollars & RWA', 'Dual-Token Stablecoin': 'Dollars & RWA', 'Algo-Stables': 'Dollars & RWA', 'Stablecoin Issuer': 'Dollars & RWA', 'Basis Trading': 'Dollars & RWA', 'Reserve Currency': 'Dollars & RWA', CeDeFi: 'Dollars & RWA',
  Restaking: 'Staking & Infra', 'Staking Pool': 'Staking & Infra', 'Liquid Staking': 'Staking & Infra', 'Liquid Restaking': 'Staking & Infra', 'Restaked BTC': 'Staking & Infra', Chain: 'Staking & Infra', Bridge: 'Staking & Infra', 'Cross Chain Bridge': 'Staking & Infra', 'Anchor BTC': 'Staking & Infra', 'Decentralized BTC': 'Staking & Infra', 'Collateral Markets': 'Staking & Infra',
};

export const familyOf = (category: string | null): string => (category !== null && FAMILY_OF[category]) || 'Apps & other';
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const DAY = 86_400_000;

export function ageDays(asOf: string, listed: string | null): number | null {
  if (listed === null) return null;
  const d = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listed}T00:00:00Z`)) / DAY);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

export interface PeerFeatures {
  t: number;
  v: number;
  family: string;
  category: string;
}

export interface TrainRow {
  key: string;
  slug: string;
  name: string;
  symbol: string | null;
  members: number;
  tvl: number;
  cap: number;
  change7d: number | null;
  age: number | null;
  chains: string[];
  y: number;
  f: PeerFeatures;
}

export function peerFeatures(tvl: number, age: number | null, category: string | null, medianLiveAge: number): PeerFeatures {
  return {
    t: Math.log10(Math.max(tvl, 1)) - 8,
    v: Math.log2(1 + (age ?? medianLiveAge) / 365),
    family: familyOf(category),
    category: category ?? 'Uncategorised',
  };
}

/** Live-token comparable families in rankable categories (ticker-aggregated TVL). */
export function trainingSet(protocols: SnapshotProtocol[], asOf: string, medianLiveAge: number): TrainRow[] {
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    if (p.gecko_id === null && p.symbol === null) continue;
    const key = p.symbol !== null ? `sym:${p.symbol.toUpperCase()}` : `cg:${p.gecko_id}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, [p]);
    else g.push(p);
  }
  const rows: TrainRow[] = [];
  for (const [key, ms] of [...groups.entries()].sort((x, y) => cmp(x[0], y[0]))) {
    const cap = Math.max(0, ...ms.map((m) => m.mcap_usd ?? 0));
    // Require >= $1M active market cap (excludes abandoned sub-$1M legacy husks) and non-wrapper categories.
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

/** FNV-1a 32-bit hash for deterministic CV fold assignment. */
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

const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;

export interface Fit {
  b0: number;
  bT: number;
  bV: number;
  fam: Record<string, number>;
  cat: Record<string, number>;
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

/** Fit Stage-1 Huber IRLS ridge model on live-token families. */
export function fitPeerSurface(rows: TrainRow[], lambda: number): Omit<Fit, 'median_pre_age' | 'growth_span' | 'growth_scale' | 'lindy_floor' | 'lindy_range' | 'lindy_horizon' | 'chain_weight' | 'q10' | 'q90'> {
  const fams = [...new Set(rows.map((r) => r.f.family))].sort(cmp);
  const cats = [...new Set(rows.map((r) => r.f.category))].sort(cmp);
  const p = 3 + fams.length + cats.length;
  const X = rows.map((r) => {
    const x = new Array<number>(p).fill(0);
    x[0] = 1;
    x[1] = r.f.t;
    x[2] = r.f.v;
    x[3 + fams.indexOf(r.f.family)] = 1;
    x[3 + fams.length + cats.indexOf(r.f.category)] = 1;
    return x;
  });
  const pen = new Array<number>(p).fill(lambda);
  pen[0] = 0;
  pen[1] = 0.25;
  pen[2] = 2.0;
  for (let j = 3 + fams.length; j < p; j++) pen[j] = lambda * 3.5;

  let w = rows.map(() => 1);
  let beta = new Array<number>(p).fill(0);
  let scale = 1;
  for (let it = 0; it < 25; it++) {
    const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const b = new Array<number>(p).fill(0);
    for (let i = 0; i < rows.length; i++) {
      const xi = X[i]!;
      const wi = w[i]!;
      for (let j = 0; j < p; j++) {
        if (xi[j] === 0) continue;
        b[j]! += wi * xi[j]! * rows[i]!.y;
        for (let k = 0; k < p; k++) if (xi[k] !== 0) A[j]![k]! += wi * xi[j]! * xi[k]!;
      }
    }
    for (let j = 0; j < p; j++) A[j]![j]! += pen[j]!;
    beta = solve(A, b);
    const res = rows.map((r, i) => r.y - X[i]!.reduce((n, x, j) => n + x * beta[j]!, 0));
    scale = Math.max(0.05, median(res.map(Math.abs)) / 0.6745);
    const delta = 1.345 * scale;
    w = res.map((e) => (Math.abs(e) <= delta ? 1 : delta / Math.abs(e)));
  }
  const fam: Record<string, number> = {};
  fams.forEach((f, i) => (fam[f] = r4(beta[3 + i]!)));
  const cat: Record<string, number> = {};
  cats.forEach((c, i) => (cat[c] = r4(beta[3 + fams.length + i]!)));
  return { b0: r4(beta[0]!), bT: r4(beta[1]!), bV: r4(beta[2]!), fam, cat, scale: r4(scale) };
}

export function predictLiveLogCap(m: Pick<Fit, 'b0' | 'bT' | 'bV' | 'fam' | 'cat'>, f: PeerFeatures): number {
  return m.b0 + m.bT * f.t + m.bV * f.v + (m.fam[f.family] ?? 0) + (m.cat[f.category] ?? 0);
}

export interface LaunchValuation {
  implied_usd: number;
  low_usd: number;
  high_usd: number;
  peer_base_usd: number;
  sector_mult: number;
  growth_pct: number;
  growth_mult: number;
  lindy_mult: number;
  chain_mult: number;
  implied_tvl_ratio: number;
}

/**
 * Stage-2 Implied Launch Valuation for a pre-token protocol.
 * Evaluates the fitted peer surface at fresh launch (v = 0) and applies bounded 7d momentum,
 * pre-token Lindy survival duration, and multi-chain breadth multipliers.
 * The exact same rounded parameters in `Fit` are exported to `data.js` so `dashboard/app.js`
 * recomputes `implied_usd` to the exact dollar on every row.
 */
export function impliedLaunchValue(p: SnapshotProtocol, age: number | null, m: Fit): LaunchValuation {
  const famName = familyOf(p.category);
  const catName = p.category ?? 'Uncategorised';
  const t = Math.log10(Math.max(p.tvl_usd, 1)) - 8;
  const sectorShift = (m.fam[famName] ?? 0) + (m.cat[catName] ?? 0);
  const logBase = m.b0 + m.bT * t + sectorShift;
  const peerBase = Math.pow(10, logBase);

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

  return {
    implied_usd: implied,
    low_usd: low,
    high_usd: high,
    peer_base_usd: Math.max(1, Math.round(peerBase)),
    sector_mult: r4(Math.pow(10, sectorShift)),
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
  const ra = rank(a);
  const rb = rank(b);
  const ma = ra.reduce((n, x) => n + x, 0) / ra.length;
  const mb = rb.reduce((n, x) => n + x, 0) / rb.length;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < ra.length; i++) {
    sab += (ra[i]! - ma) * (rb[i]! - mb);
    saa += (ra[i]! - ma) ** 2;
    sbb += (rb[i]! - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

export const FOLDS = 5;
export const LAMBDAS = [1, 2, 4, 8, 12, 16, 24, 32];

export interface SectorSummary {
  family: string;
  n: number;
  median_ratio: number;
  fitted_mult: number;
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
  ci: { b0: [number, number]; bT: [number, number]; bV: [number, number] };
  points: { name: string; symbol: string | null; family: string; tvl: number; cap: number; pred_usd: number }[];
}

const mean = (xs: number[]): number => xs.reduce((n, x) => n + x, 0) / xs.length;

function oof(rows: TrainRow[], lambda: number): number[] {
  const pred = new Array<number>(rows.length).fill(0);
  for (let k = 0; k < FOLDS; k++) {
    const tr = rows.filter((r) => fnv1a(r.key) % FOLDS !== k);
    const m = fitPeerSurface(tr, lambda);
    rows.forEach((r, i) => {
      if (fnv1a(r.key) % FOLDS === k) pred[i] = predictLiveLogCap(m, r.f);
    });
  }
  return pred;
}

export function calibrateModel(rows: TrainRow[], medianPreAge: number): { model: Fit; v: Validation } {
  const grid = LAMBDAS.map((lambda) => {
    const pr = oof(rows, lambda);
    return { lambda, mae: r4(mean(rows.map((r, i) => Math.abs(r.y - pr[i]!)))) };
  });
  const best = [...grid].sort((a, b) => a.mae - b.mae || a.lambda - b.lambda)[0]!;
  const pred = oof(rows, best.lambda);
  const res = rows.map((r, i) => r.y - pred[i]!);
  const fold = rows.map((r) => fnv1a(r.key) % FOLDS);

  const flat = new Array<number>(rows.length).fill(0);
  for (let k = 0; k < FOLDS; k++) {
    const ratio = median(rows.filter((_, i) => fold[i] !== k).map((r) => r.y - Math.log10(r.tvl)));
    rows.forEach((r, i) => {
      if (fold[i] === k) flat[i] = Math.log10(r.tvl) + ratio;
    });
  }

  let covered = 0;
  for (let k = 0; k < FOLDS; k++) {
    const others = res.filter((_, i) => fold[i] !== k);
    const lo = quantile(others, 0.1);
    const hi = quantile(others, 0.9);
    res.forEach((e, i) => {
      if (fold[i] === k && e >= lo && e <= hi) covered++;
    });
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

  const draw = rng(20261114);
  const bs0: number[] = [], bsT: number[] = [], bsV: number[] = [];
  for (let b = 0; b < 200; b++) {
    const sample = rows.map(() => rows[Math.floor(draw() * rows.length)]!);
    const m = fitPeerSurface(sample, best.lambda);
    bs0.push(m.b0);
    bsT.push(m.bT);
    bsV.push(m.bV);
  }
  const ci = (xs: number[]): [number, number] => [r4(quantile(xs, 0.05)), r4(quantile(xs, 0.95))];

  const recent = rows.filter((r) => r.age !== null && r.age <= 730).map((r) => r.cap / r.tvl);
  const seasoned = rows.filter((r) => r.age !== null && r.age > 730).map((r) => r.cap / r.tvl);

  const fams = [...new Set(rows.map((r) => r.f.family))].sort(cmp);
  const sectors: SectorSummary[] = fams.map((f) => {
    const sub = rows.filter((r) => r.f.family === f);
    return {
      family: f,
      n: sub.length,
      median_ratio: r4(median(sub.map((r) => r.cap / r.tvl))),
      fitted_mult: r4(Math.pow(10, model.fam[f] ?? 0)),
    };
  });

  const starterErrors = rows.map((r) => Math.abs(r.y - Math.log10(0.25 * r.tvl)));
  const v: Validation = {
    n: rows.length,
    folds: FOLDS,
    lambda: best.lambda,
    lambda_grid: grid,
    mae: r4(mean(res.map(Math.abs))),
    medae: r4(median(res.map(Math.abs))),
    rho: r4(spearman(pred, rows.map((r) => r.y))),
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
    ci: { b0: ci(bs0), bT: ci(bsT), bV: ci(bsV) },
    points: rows.map((r, i) => ({
      name: r.name,
      symbol: r.symbol,
      family: r.f.family,
      tvl: r.tvl,
      cap: r.cap,
      pred_usd: Math.max(1, Math.round(Math.pow(10, pred[i]!))),
    })),
  };

  return { model, v };
}
