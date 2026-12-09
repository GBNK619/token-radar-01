// The universe: every protocol in the sealed snapshot sorted into exactly one of three sets.
//
//   live     its DefiLlama record carries a token (a CoinGecko id or a symbol). Its market cap, where
//            recorded, is a price the market already set: these are the calibration set, never ranked.
//   product  it records no token, but it is a wrapped, staked, bridged or exchange product, a versioned
//            pool, or a member of a live token's name family: a launch of its own is not the question.
//   pre      it records no token and is none of the above: the radar ranks these by implied value.
//
// Every rule reads only the ten snapshot fields. Each decision keeps its reasons, so the dashboard can
// show an audit trail for every protocol. The house watchlist is always ranked (it is the gate's floor);
// a watchlist protocol that trips one of our stricter rules is ranked with a caution flag instead.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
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
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export type Status = 'live' | 'product' | 'pre';

/** One audit line: the rule's id, whether it passed, and the evidence in words. */
export interface Check {
  rule: string;
  pass: boolean;
  note: string;
}

export interface Classified {
  p: SnapshotProtocol;
  status: Status;
  watch: boolean;
  /** The live-token protocol whose name family this one shares, if any. */
  kin: string | null;
  /** Inferred from the house rule: passes every visible watchlist test at or above the floor, yet is off the list. */
  parentInferred: boolean;
  checks: Check[];
  /** Caution flags shown on a ranked row (never a reason to drop a watchlist row). */
  flags: string[];
  /** The first failed rule, for a product. */
  reason: string | null;
}

export const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
export const EXTENDED_PRODUCT_CATEGORIES = new Set([...PRODUCT_CATEGORIES, 'Cross Chain Bridge', 'Anchor BTC', 'Decentralized BTC', 'Staking Pool']);
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPER_WORD = /\b(wrapped|staked|staking|bridged?|validator)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const BUILTIN_LEDGER_DEX = /^(XRPL|Stellar)\s+(DEX|AMM)$/i;
/** A wrapped/receipt ticker of a base asset that already trades: USDCx, wstETH, cbBTC, YBTC, stHYPE. */
const BASE_TICKER = /^(?!BTCFi$)[A-Za-z]{0,4}(BTC|ETH|SOL|USDC|USDT|BNB|AVAX|XRP|HYPE)[a-z0-9]{0,3}$/;
/** First words too generic to tie two protocols into one family. */
const GENERIC = new Set(['the', 'defi', 'usd', 'liquid', 'stable', 'yield', 'swap', 'finance', 'protocol', 'network', 'open', 'meta', 'super', 'smart', 'base', 'one', 'pro', 'fi']);

/** The lower-case first word of a name, letters and digits only. */
export function firstWord(name: string): string {
  const m = /^[^A-Za-z0-9]*([A-Za-z0-9.]+)/.exec(name);
  return m === null ? '' : m[1]!.replace(/\./g, '').toLowerCase();
}

export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

export function classify(s: Snapshot): Classified[] {
  const watch = new Set(s.watchlist);
  // The name families of live tokens: first word of the name, and the symbol itself.
  const family = new Map<string, string>();
  for (const p of s.protocols) {
    if (!recordsToken(p)) continue;
    const w = firstWord(p.name);
    if (w.length >= 3 && !GENERIC.has(w) && !family.has(w)) family.set(w, `${p.name}${p.symbol ? ` (${p.symbol})` : ''}`);
    if (p.symbol !== null && p.symbol.length >= 3) {
      const k = p.symbol.toLowerCase();
      if (!GENERIC.has(k) && !family.has(k)) family.set(k, `${p.name} (${p.symbol})`);
    }
  }

  return s.protocols.map((p): Classified => {
    const onWatch = watch.has(p.slug);
    const checks: Check[] = [];
    const tok = recordsToken(p);
    checks.push({ rule: 'no-token', pass: !tok, note: tok ? `records ${p.symbol ?? p.gecko_id}${p.mcap_usd ? `, market cap $${p.mcap_usd}` : ''}` : 'no CoinGecko id, no symbol' });
    const cat = p.category ?? '';
    const houseCatBad = PRODUCT_CATEGORIES.has(cat);
    const catBad = EXTENDED_PRODUCT_CATEGORIES.has(cat);
    checks.push({ rule: 'category', pass: !catBad, note: catBad ? `${cat} is a wrapped, staked, validator, bridge or exchange category` : `${p.category ?? 'uncategorised'}` });
    const vers = VERSIONED.test(p.name);
    checks.push({ rule: 'version', pass: !vers, note: vers ? 'name ends in a version marker: a pool of a larger protocol' : 'no version suffix' });
    const wrap = WRAPPER_WORD.exec(p.name);
    const ledgerDex = BUILTIN_LEDGER_DEX.test(p.name);
    checks.push({ rule: 'wrapper-word', pass: wrap === null && !ledgerDex, note: wrap ? `name carries "${wrap[1]}"` : ledgerDex ? 'built-in L1 ledger DEX/AMM of an already-traded chain' : 'no wrapped/staked/bridge word' });
    const ex = EXCHANGE.exec(p.name);
    checks.push({ rule: 'exchange', pass: ex === null, note: ex ? `begins with exchange name ${ex[1]}` : 'not an exchange brand' });
    const tick = p.name.split(/\s+/).find((w) => w.length > 3 && BASE_TICKER.test(w)) ?? null;
    checks.push({ rule: 'base-ticker', pass: tick === null, note: tick ? `"${tick}" wraps a base asset that already trades` : 'wraps no traded base asset' });
    const fw = firstWord(p.name);
    const kin = tok ? null : (family.get(fw) ?? null);
    checks.push({ rule: 'live-family', pass: kin === null, note: kin ? `shares the name family of live token ${kin}` : 'no live token in its name family' });
    const houseVisible = !tok && !houseCatBad && !vers && !/\b(wrapped|staked|staking)\b/i.test(p.name) && ex === null;
    const parentInferred = houseVisible && p.tvl_usd >= s.floor_usd && !onWatch;
    checks.push({ rule: 'parent', pass: !parentInferred, note: parentInferred ? 'excluded above $50M floor by DefiLlama parentProtocol record' : 'no parent exclusion inferred' });

    const flags: string[] = [];
    let status: Status;
    let reason: string | null = null;
    if (tok) {
      status = 'live';
      reason = 'records a token';
    } else {
      const failed = checks.filter((c) => !c.pass && c.rule !== 'no-token');
      if (onWatch) {
        status = 'pre';
        for (const c of failed) flags.push(c.note);
      } else if (failed.length > 0) {
        status = 'product';
        reason = failed[0]!.note;
      } else {
        status = 'pre';
      }
      if (status === 'pre' && cat === 'Chain') flags.push('L1/L2 chain: native gas or fee token mechanics apply');
    }
    return { p, status, watch: onWatch, kin, parentInferred, checks, flags, reason };
  });
}
