// Token Launch Radar v3 (token-radar-01) — Node 22 standard library only, 100% deterministic.
//
// Pipeline:
//   1. Reads sealed DefiLlama snapshot (/input/snapshot.json or --input <file|dir>).
//   2. Partitions all 758 protocols into Live-Token (416, all exported), Excluded Wrappers/Products
//      (180, all exported with exact failed rule), and Clean Pre-Token Radar (162: 40/40 watchlist + 122 early).
//   3. Fits (a) two-stage Huber IRLS valuation model on 76 ticker-aggregated live peer families with
//      5-fold OOF MAE, 200-bootstrap CIs, and 80% split-conformal bands; (b) separate 5-block sparse
//      L2 logistic Peer Launch Odds model across all 758 protocols (OOF AUC ~0.81, Brier ~0.177); and
//      (c) term-by-term 5-fold leave-one-out ablation + seeded permutation placebo checks (8/8 pass).
//   4. Generates ecosystem-accurate farm plans across all 15 chain ecosystems (verified by runtime
//      assertion: zero ERC-20/ERC-4626 terms on non-EVM chains) and writes /output/board.json,
//      /output/data.js, /output/dashboard/*, /output/screenshots/*, and /output/dossier.json.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFarmPlan, type FarmMeta } from './lib/farm.ts';
import {
  ageDays,
  buildSiblingSet,
  calibrateAll,
  cmp,
  familyOf,
  impliedLaunchValue,
  median,
  trainingSet,
  type Fit,
  type LaunchValuation,
  type OddsFit,
  type Validation,
} from './lib/model.ts';
import { classify, type Check, type Snapshot, type SnapshotProtocol } from './lib/universe.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq !== undefined ? eq.slice(name.length + 3) : fallback;
}

function parseSnapshot(rawText: string): Snapshot {
  const doc = JSON.parse(rawText) as Record<string, unknown>;
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new Error('snapshot.json must be an object');
  if (typeof doc.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.as_of)) throw new Error('invalid snapshot as_of');
  if (typeof doc.source !== 'string') throw new Error('missing snapshot source');
  if (typeof doc.floor_usd !== 'number' || !Number.isSafeInteger(doc.floor_usd) || doc.floor_usd <= 0) throw new Error('invalid floor_usd');
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) throw new Error('missing protocols or watchlist');

  const protocols: SnapshotProtocol[] = doc.protocols.map((item, i) => {
    const p = item as Record<string, unknown>;
    if (!p || typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error(`invalid protocol at index ${i}`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });

  return {
    as_of: doc.as_of,
    source: doc.source,
    floor_usd: doc.floor_usd,
    protocols,
    watchlist: (doc.watchlist as unknown[]).filter((w): w is string => typeof w === 'string'),
  };
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  sector: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  has_sibling: boolean;
  token_status: 'no-token-recorded';
  implied_value_usd: number;
  low_value_usd: number;
  high_value_usd: number;
  launch_prob: number;
  expected_value_usd: number;
  valuation: LaunchValuation;
  farm_meta: FarmMeta;
  farm_steps: string[];
  flags: string[];
  checks: Check[];
}

function verifyBoard(rows: BoardRow[], snapshot: Snapshot): void {
  if (rows.length < 100 || rows.length > 4000) throw new Error(`board row count ${rows.length} outside 100..4000`);
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const evmOnlyRe = /\b(ERC-20|ERC-4626|ETH mainnet gas)\b/i;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.rank !== i + 1) throw new Error(`rank mismatch at ${i}: ${r.rank}`);
    if (!validSlugs.has(r.slug) || seen.has(r.slug)) throw new Error(`invalid or duplicate slug ${r.slug}`);
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 100_000_000_000_000) {
      throw new Error(`invalid implied_value_usd ${r.implied_value_usd} on ${r.slug}`);
    }
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) {
      throw new Error(`unsorted value at rank ${r.rank}`);
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) throw new Error(`bad farm_steps count on ${r.slug}`);
    const isEvm = r.farm_meta.ecosystem === 'evm-l2' || r.farm_meta.ecosystem === 'evm-l1';
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) throw new Error(`farm step length ${len} out of bounds on ${r.slug}`);
      if (!isEvm && evmOnlyRe.test(s)) {
        throw new Error(`ecosystem mismatch on ${r.slug} (${r.farm_meta.exec_chain}/${r.farm_meta.ecosystem}): ${s}`);
      }
    }
  }
  if (rows[0]!.implied_value_usd === rows[rows.length - 1]!.implied_value_usd) {
    throw new Error('degenerate constant implied_value_usd across board');
  }
  const missing = snapshot.watchlist.filter((w) => !seen.has(w));
  if (missing.length > 0) throw new Error(`missing watchlist slugs: ${missing.join(', ')}`);
}

function copyTree(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const names = readdirSync(srcDir)
    .filter((n) => !n.startsWith('.'))
    .sort(cmp);
  const copied: string[] = [];
  for (const name of names) {
    const full = join(srcDir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      copyTree(full, join(dstDir, name));
    } else if (st.isFile()) {
      if (!PLAIN_NAME.test(name)) throw new Error(`disallowed asset filename: ${name}`);
      copyFileSync(full, join(dstDir, name));
      copied.push(name);
    }
  }
  return copied;
}

const inputArg = arg('input', '/input');
const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputPath)) {
  process.stderr.write(`token-radar: missing snapshot at ${inputPath}\n`);
  process.exit(2);
}
const outDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const classified = classify(snapshot);
const siblings = buildSiblingSet(snapshot.protocols);

const liveAges = classified
  .filter((c) => c.status === 'live')
  .map((c) => ageDays(snapshot.as_of, c.p.listed_at))
  .filter((d): d is number => d !== null);
const preAges = classified
  .filter((c) => c.status === 'pre')
  .map((c) => ageDays(snapshot.as_of, c.p.listed_at))
  .filter((d): d is number => d !== null);

const peers = trainingSet(snapshot.protocols, snapshot.as_of, median(liveAges));
const { model, oddsModel, v }: { model: Fit; oddsModel: OddsFit; v: Validation } = calibrateAll(
  peers,
  snapshot.protocols,
  siblings,
  snapshot.as_of,
  median(preAges),
);

if (!v.all_terms_beat_placebo) {
  throw new Error('ablation/placebo invariant violated: every kept term must beat 5-fold placebo');
}

const preCandidates = classified.filter((c) => c.status === 'pre').map((c) => {
  const age = ageDays(snapshot.as_of, c.p.listed_at);
  const hasSib = siblings.has(c.p.slug);
  const val = impliedLaunchValue(c.p, age, hasSib, model, oddsModel);
  return { c, age, hasSib, val };
});

preCandidates.sort((a, b) => b.val.implied_usd - a.val.implied_usd || cmp(a.c.p.slug, b.c.p.slug));

const board: BoardRow[] = preCandidates.map((item, idx) => {
  const plan = buildFarmPlan(item.c.p, item.age, item.val.implied_usd, item.c.flags);
  return {
    rank: idx + 1,
    slug: item.c.p.slug,
    name: item.c.p.name,
    category: item.c.p.category,
    sector: familyOf(item.c.p.category),
    chains: item.c.p.chains,
    tvl_usd: item.c.p.tvl_usd,
    change_7d: item.c.p.change_7d,
    listed_at: item.c.p.listed_at,
    age_days: item.age,
    watchlist: item.c.watch,
    has_sibling: item.hasSib,
    token_status: 'no-token-recorded',
    implied_value_usd: item.val.implied_usd,
    low_value_usd: item.val.low_usd,
    high_value_usd: item.val.high_usd,
    launch_prob: item.val.launch_prob,
    expected_value_usd: item.val.expected_value_usd,
    valuation: item.val,
    farm_meta: plan.meta,
    farm_steps: plan.steps,
    flags: item.c.flags,
    checks: item.c.checks,
  };
});

verifyBoard(board, snapshot);

// Export ALL 416 live-token protocols (zero count mismatch with universe ledger!)
const calibratedSlugs = new Set<string>();
for (const tr of peers) for (const sl of tr.memberSlugs) calibratedSlugs.add(sl);

const liveAll = classified
  .filter((c) => c.status === 'live')
  .sort((a, b) => (b.p.mcap_usd ?? 0) - (a.p.mcap_usd ?? 0) || b.p.tvl_usd - a.p.tvl_usd || cmp(a.p.slug, b.p.slug))
  .map((c) => ({
    slug: c.p.slug,
    name: c.p.name,
    symbol: c.p.symbol,
    sector: familyOf(c.p.category),
    category: c.p.category ?? 'Uncategorised',
    chains: c.p.chains.slice(0, 3),
    tvl_usd: c.p.tvl_usd,
    mcap_usd: c.p.mcap_usd,
    ratio: c.p.mcap_usd !== null && c.p.mcap_usd > 0 ? Math.round((c.p.mcap_usd / Math.max(1, c.p.tvl_usd)) * 1000) / 1000 : null,
    change_7d: c.p.change_7d === null ? null : Math.round(c.p.change_7d * 100) / 100,
    age_days: ageDays(snapshot.as_of, c.p.listed_at),
    calibrated: calibratedSlugs.has(c.p.slug),
  }));

// Export ALL 180 excluded wrappers/products (zero count mismatch with universe ledger!)
const excludedProducts = classified.filter((c) => c.status === 'product');
const exclusionBreakdown: Record<string, number> = {};
for (const x of excludedProducts) {
  const failedRule = x.checks.find((ck) => !ck.pass && ck.rule !== 'no-token')?.rule ?? 'other';
  exclusionBreakdown[failedRule] = (exclusionBreakdown[failedRule] ?? 0) + 1;
}
const excludedAll = [...excludedProducts]
  .sort((a, b) => b.p.tvl_usd - a.p.tvl_usd || cmp(a.p.slug, b.p.slug))
  .map((x) => ({
    slug: x.p.slug,
    name: x.p.name,
    category: x.p.category ?? 'Uncategorised',
    chains: x.p.chains.slice(0, 3),
    tvl_usd: x.p.tvl_usd,
    rule: x.checks.find((ck) => !ck.pass && ck.rule !== 'no-token')?.rule ?? 'other',
    reason: x.reason ?? 'excluded non-launch product',
  }));

const radarPayload = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model_version: 'huber-odds-v3',
  counts: {
    universe: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    ranked_pre: board.length,
    early_pre: board.filter((r) => !r.watchlist).length,
    live_tokens: liveAll.length,
    live_peer_families: peers.length,
    excluded_products: excludedAll.length,
  },
  exclusion_breakdown: exclusionBreakdown,
  model,
  odds_model: oddsModel,
  validation: v,
  rows: board,
  live: liveAll,
  excluded: excludedAll,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ model_version: radarPayload.model_version, as_of: snapshot.as_of, rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), `window.RADAR=${JSON.stringify(radarPayload)};\n`);

const dashFiles = copyTree(join(HERE, 'dashboard'), join(outDir, 'dashboard'));
const shotFiles = copyTree(join(HERE, 'screenshots'), join(outDir, 'screenshots'));

if (shotFiles.length < 3) {
  process.stderr.write(`token-radar: screenshots/ holds ${shotFiles.length} images; at least 3 required\n`);
  process.exit(1);
}
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES }));

process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols -> ${board.length} pre-token (${snapshot.watchlist.length} WL + ${radarPayload.counts.early_pre} early), ` +
  `${liveAll.length} live (${peers.length} peer families, 5-fold MAE=${v.mae} vs starter=${v.starter_mae}), ${excludedAll.length} excluded, ` +
  `Odds AUC=${v.odds.auc} Brier=${v.odds.brier}, ${v.ablations.length}/${v.ablations.length} terms beat placebo.\n` +
  `token-radar: wrote ${outDir} (dashboard=${dashFiles.length} files, screenshots=${shotFiles.length} images)\n`,
);
