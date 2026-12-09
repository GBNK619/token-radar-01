// Protocol-specific farm plan generator grounded in snapshot attributes (category, chains, TVL,
// 7d flow, operating age, implied launch valuation, and structural caution flags).
// Every step states concrete on-chain actions, dollar capital + gas/slippage cost, and active/hold time,
// guaranteed within the gate's 3..12 steps and 20..600 trimmed-character bounds.

import type { SnapshotProtocol } from './universe.ts';

export interface ChainCost {
  chain: string;
  altChain: string | null;
  txUsd: number;
  tier: 'L2/Fast-L1' | 'Mid-Fee' | 'Mainnet-L1';
}

const LOW_FEE = new Set([
  'Solana', 'Sui', 'Base', 'Arbitrum', 'Optimism', 'Monad', 'Sonic', 'Ink', 'Unichain', 'Polygon',
  'Stellar', 'Algorand', 'Flare', 'Starknet', 'Hyperliquid L1', 'Pharos', 'Plume Mainnet', 'Arc',
  'Katana', 'Berachain', 'Linea', 'Scroll', 'Mantle', 'Sei', 'Noble', 'World Chain', 'Fluent', 'Citrea',
]);
const HIGH_FEE = new Set(['Ethereum', 'Bitcoin']);

export function chainGasProfile(chains: string[]): ChainCost {
  const primary = chains.length > 0 ? chains[0]! : 'Ethereum';
  const lowAlt = chains.slice(1).find((c) => LOW_FEE.has(c)) ?? (chains.length > 1 ? chains[1]! : null);
  if (LOW_FEE.has(primary)) return { chain: primary, altChain: lowAlt, txUsd: 0.15, tier: 'L2/Fast-L1' };
  if (HIGH_FEE.has(primary)) return { chain: primary, altChain: lowAlt, txUsd: 5.5, tier: 'Mainnet-L1' };
  return { chain: primary, altChain: lowAlt, txUsd: 0.9, tier: 'Mid-Fee' };
}

export interface FarmMeta {
  verdict: 'High-Density Early' | 'Core Asymmetric' | 'Scale Vault' | 'Caution / Selective';
  primary_chain: string;
  exec_chain: string;
  ticket_usd: number;
  est_fee_usd: number;
  hold_days: number;
  active_mins: number;
  tvl_per_implied: number;
}

export interface FarmPlan {
  meta: FarmMeta;
  steps: string[];
}

function clampStep(s: string): string {
  const t = s.trim();
  if (t.length > 590) return `${t.slice(0, 587)}...`;
  if (t.length < 24) return `${t} Verify position status directly on the official interface.`;
  return t;
}

export function buildFarmPlan(
  p: SnapshotProtocol,
  ageDays: number | null,
  impliedUsd: number,
  flags: string[],
): FarmPlan {
  const gas = chainGasProfile(p.chains);
  // Route execution to low-fee L2 when primary is Ethereum/Bitcoin and protocol supports an L2 deployment.
  const useAlt = gas.tier === 'Mainnet-L1' && gas.altChain !== null && LOW_FEE.has(gas.altChain);
  const execChain = useAlt ? gas.altChain! : gas.chain;
  const txCost = useAlt ? 0.2 : gas.txUsd;

  const baseTicket =
    p.tvl_usd >= 1_000_000_000 ? 1000 :
    p.tvl_usd >= 250_000_000 ? 500 :
    p.tvl_usd >= 50_000_000 ? 300 :
    p.tvl_usd >= 15_000_000 ? 200 : 120;
  // On Ethereum/Bitcoin mainnet without an L2 route, floor ticket at $450 so fixed L1 gas does not eat >12% of principal.
  const ticket = !useAlt && gas.tier === 'Mainnet-L1' ? Math.max(450, baseTicket) : baseTicket;

  const holdDays =
    ageDays === null ? 45 :
    ageDays < 120 ? 60 :
    ageDays < 365 ? 45 : 30;

  const weeks = Math.max(4, Math.round(holdDays / 7));
  // On Mainnet-L1 without L2 alternative, batch recurring cadence to biweekly checkpoints to halve L1 gas burn.
  const cadenceCount = !useAlt && gas.tier === 'Mainnet-L1' ? Math.ceil(weeks / 2) : weeks;
  const totalTxs = 3 + cadenceCount;
  const slipBps = /dex|deriv|perp|option|basis|leverag/i.test(p.category ?? '') ? 12 : 4;
  const estFeeUsd = Math.max(1, Math.round((totalTxs * txCost + (ticket * slipBps) / 10_000) * 10) / 10);
  const activeMins = 20 + cadenceCount * 6;
  const ratio = Math.round((p.tvl_usd / Math.max(1, impliedUsd)) * 10) / 10;
  const feeDrag = estFeeUsd / ticket;

  const verdict: FarmMeta['verdict'] =
    flags.length > 0 || (p.change_7d !== null && p.change_7d < -22) || feeDrag > 0.12 ? 'Caution / Selective' :
    p.tvl_usd < 50_000_000 && ratio <= 1.8 && feeDrag <= 0.04 ? 'High-Density Early' :
    ratio <= 6.5 ? 'Core Asymmetric' : 'Scale Vault';

  const cat = (p.category ?? '').toLowerCase();
  const routeNote = useAlt
    ? `route via ${execChain} instead of ${gas.chain} mainnet to cut per-tx gas by >90%`
    : `fund native gas on ${execChain}`;

  // Step 1: Dedicated wallet & chain routing
  const s1 = `Isolate a dedicated farm wallet for ${p.name} and ${routeNote} before approving contracts (no shared approvals with cold storage). Cost: ~$${txCost.toFixed(2)} setup gas on ${execChain}. Time: 8 minutes active.`;

  // Step 2 & Step 3: Category-specific primary deployment + recurring organic cadence
  let s2: string;
  let s3: string;

  if (cat.includes('risk curator') || cat.includes('capital allocator')) {
    s2 = `Deposit $${ticket} USDC or major collateral into ${p.name}'s highest-utilization curated vault on ${execChain} and retain the ERC-4626/vault receipt shares unlevered. Cost: $${ticket} principal + ~$${(txCost * 1.5).toFixed(2)} approval/deposit gas. Time: 12 minutes active.`;
    s3 = `Rebalance or add a $${Math.round(ticket * 0.15)} top-up every 2 weeks across ${weeks} weeks and avoid transferring receipt tokens out of the depositing address. Cost: ~$${(txCost * 2).toFixed(2)} cumulative gas. Time: 6 minutes biweekly.`;
  } else if (cat.includes('lend') || cat.includes('cdp')) {
    const borrow = Math.round(ticket * 0.35);
    s2 = `Supply $${ticket} of liquid collateral to ${p.name} on ${execChain} and open a conservative $${borrow} borrow/mint (<=35% LTV, health factor >2.2) so both supply and borrow epochs register. Cost: $${ticket} collateral + ~$${(txCost * 2).toFixed(2)} gas. Time: 15 minutes active.`;
    s3 = `Execute one partial interest repayment or collateral top-up weekly over ${weeks} weeks while monitoring utilization spikes to prevent liquidation drag. Cost: ~$${(weeks * txCost + borrow * 0.004).toFixed(2)} gas and net borrow spread. Time: 6 minutes per week.`;
  } else if (cat.includes('dex') || cat.includes('liquidity manager')) {
    s2 = `Provide $${ticket} into ${p.name}'s deepest core pair (correlated stable or major pair) on ${execChain} and execute 2 organic swaps ($${Math.round(ticket * 0.5)} notional) across distinct days. Cost: $${ticket} LP capital + ~$${(txCost * 3 + ticket * 0.001).toFixed(2)} gas/swap fees. Time: 15 minutes active.`;
    s3 = `Claim or compound accrued LP fees and run one genuine swap weekly for ${weeks} weeks so the wallet scores on both maker time-weighted TVL and taker volume. Cost: ~$${(weeks * (txCost + 0.25)).toFixed(2)} total gas/spread. Time: 7 minutes per week.`;
  } else if (cat.includes('deriv') || cat.includes('option')) {
    const margin = Math.round(ticket * 0.5);
    s2 = `Deposit $${ticket} USDC collateral into ${p.name}'s margin account or market-making vault on ${execChain}, keeping leverage <=2x with delta hedged elsewhere. Cost: $${ticket} margin + ~$${(txCost * 2 + margin * 0.0012).toFixed(2)} gas and maker fee. Time: 18 minutes active.`;
    s3 = `Cycle 2 limit-order opens/closes per week across ${weeks} weeks on liquid pairs (avoiding wash round-trips within the same block, which Sybil filters zero out). Cost: ~$${(weeks * (txCost + margin * 0.001)).toFixed(2)} trading fees/gas. Time: 10 minutes per week.`;
  } else if (cat.includes('basis') || cat.includes('stable') || cat.includes('cedefi')) {
    s2 = `Mint or deposit $${ticket} into ${p.name}'s yield-bearing dollar/basis tranche on ${execChain} and lock into the base staking/cooldown silo if offered. Cost: $${ticket} stablecoin principal + ~$${(txCost * 2).toFixed(2)} mint/stake gas. Time: 12 minutes active.`;
    s3 = `Verify funding-rate health weekly across ${weeks} weeks (7d protocol flow is ${p.change_7d === null ? 'unreported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`}) and roll epoch checkpoints without breaking cooldown streaks. Cost: ~$${(txCost * 2).toFixed(2)} gas. Time: 5 minutes per week.`;
  } else if (cat.includes('rwa')) {
    s2 = `Check issuer eligibility/KYC terms first, then subscribe or acquire $${ticket} of ${p.name}'s tokenized RWA yield note on ${execChain} and hold directly in your self-custody wallet. Cost: $${ticket} principal + ~$${(txCost * 2).toFixed(2)} settlement gas. Time: 20 minutes setup.`;
    s3 = `Hold continuously across monthly NAV/coupon accrual checkpoints for ${holdDays} days and compose the receipt in an approved ${execChain} money-market pool only if points stack. Cost: ~$${txCost.toFixed(2)} optional composition gas. Time: 5 minutes biweekly.`;
  } else if (cat.includes('restak') || cat.includes('collateral market') || cat.includes('staking')) {
    s2 = `Delegate or restake $${ticket} of supported base collateral into ${p.name} on ${execChain}, selecting an active operator set with explicit slashing caps. Cost: $${ticket} staked principal + ~$${(txCost * 2).toFixed(2)} delegation gas. Time: 15 minutes active.`;
    s3 = `Maintain continuous operator delegation across at least 2 epoch boundaries (${holdDays} days) while accounting for the protocol's unbonding queue on exit. Cost: $0 ongoing gas during hold. Time: 5 minutes per fortnight.`;
  } else if (cat.includes('prediction')) {
    s2 = `Fund $${ticket} USDC on ${execChain} and provide resting limit-order liquidity across 3 high-volume dated markets on ${p.name} with tight two-sided spreads. Cost: $${ticket} bankroll + ~$${(txCost * 3 + ticket * 0.002).toFixed(2)} gas/spread. Time: 18 minutes active.`;
    s3 = `Rotate settled positions into fresh markets weekly for ${weeks} weeks so realized volume, open interest duration, and market breadth all register. Cost: ~$${(weeks * (txCost + 0.4)).toFixed(2)} cumulative spread/gas. Time: 10 minutes per week.`;
  } else if (cat.includes('chain') || cat.includes('payment') || cat.includes('card')) {
    s2 = `Bridge $${ticket} of canonical USDC/native asset onto ${p.name} (${execChain}) and deploy across at least 2 native contracts (liquidity pool plus lending or settlement app). Cost: $${ticket} active capital + ~$${(txCost * 3).toFixed(2)} network fees. Time: 15 minutes active.`;
    s3 = `Generate organic multi-week transaction history (1-2 contract interactions weekly for ${weeks} weeks across distinct UTC days) to clear anti-Sybil activity thresholds. Cost: ~$${(weeks * txCost).toFixed(2)} total gas. Time: 6 minutes per week.`;
  } else if (cat.includes('insurance')) {
    s2 = `Underwrite $${ticket} into ${p.name}'s diversified coverage capital pool on ${execChain} (or purchase a small active cover policy alongside LP capital). Cost: $${ticket} underwriting capital + ~$${(txCost * 2).toFixed(2)} gas. Time: 15 minutes active.`;
    s3 = `Keep underwriting shares staked across ${weeks} weekly epoch snapshots and review active claim queues before initiating any redemption lockup. Cost: ~$${txCost.toFixed(2)} epoch check gas. Time: 5 minutes per week.`;
  } else {
    s2 = `Deploy $${ticket} into ${p.name}'s flagship yield or strategy pool on ${execChain} and stake the resulting LP/vault receipt in its canonical accounting contract. Cost: $${ticket} capital + ~$${(txCost * 2).toFixed(2)} approval/deposit gas. Time: 14 minutes active.`;
    s3 = `Compound or interact once per week across ${weeks} weeks on ${execChain} so wallet tenure and time-weighted balance clear snapshot minimums. Cost: ~$${(weeks * txCost).toFixed(2)} cumulative gas. Time: 6 minutes per week.`;
  }

  // Step 4: Time-weighted hold & dilution economics
  const s4 = `Maintain time-weighted exposure for >=${holdDays} days (${ratio}x TVL-to-implied-cap crowding ratio; $${(p.tvl_usd / 1e6).toFixed(1)}M current TVL) so your address spans multiple retrospective snapshot cuts. Cost: $${ticket} capital locked (~$${estFeeUsd.toFixed(2)} total estimated fee drag). Time: ${holdDays} days passive (${activeMins} mins total active work).`;

  // Step 5: Caution / TGE verification & unwind discipline
  const s5 = flags.length > 0
    ? `Audit token-eligibility mechanics before scaling (${flags[0]}): verify points/TGE claim terms solely via ${p.name}'s canonical docs and revoke token allowances on unwind. Cost: ~$${txCost.toFixed(2)} revoke/exit gas (never pay third-party claim fees). Time: 10 minutes at exit.`
    : `At TGE or season close, verify claim contracts exclusively from ${p.name}'s canonical documentation, unwind principal cleanly on ${execChain}, and revoke ERC-20/contract allowances. Cost: ~$${(txCost * 2).toFixed(2)} exit and revoke gas. Time: 10 minutes at exit.`;

  return {
    meta: {
      verdict,
      primary_chain: gas.chain,
      exec_chain: execChain,
      ticket_usd: ticket,
      est_fee_usd: estFeeUsd,
      hold_days: holdDays,
      active_mins: activeMins,
      tvl_per_implied: ratio,
    },
    steps: [s1, s2, s3, s4, s5].map(clampStep),
  };
}
