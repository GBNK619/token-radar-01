// Ecosystem-aware protocol farm plan generator grounded strictly in snapshot fields
// (category, chains, TVL, 7d flow, operating age, implied launch FDV, and structural caution flags).
//
// Chain selection & native terminology rules:
//   - Prefer lowest-fee Tier-1 EVM L2 (Base, Arbitrum, Ink, Optimism, Mantle, Linea, Scroll, Unichain, ...)
//     whenever an EVM deployment is supported alongside Ethereum mainnet or multi-chain rails.
//   - Preserve native primary chain for single-ecosystem or native-L1 protocols (Tron, Bittensor, Solana,
//     Sui, Aptos, Stellar, Cosmos/IBC, Bitcoin, Algorand, Ripple, TON, Starknet) with 100% accurate native
//     asset, receipt-share, gas-fee, and exit-cleanup terminology (never ERC-20/ERC-4626 on non-EVM chains).

import type { SnapshotProtocol } from './universe.ts';

export type Ecosystem =
  | 'evm-l2'
  | 'evm-l1'
  | 'solana'
  | 'sui-move'
  | 'aptos-move'
  | 'tron'
  | 'stellar'
  | 'bittensor'
  | 'cosmos'
  | 'ton'
  | 'bitcoin'
  | 'algorand'
  | 'ripple'
  | 'starknet'
  | 'non-evm';

export interface ChainProfile {
  chain: string;
  ecosystem: Ecosystem;
  txUsd: number;
  gasToken: string;
  vaultReceipt: string;
  lpReceipt: string;
  allowanceAction: string;
  approvalNoun: string;
  stableAsset: string;
  tier: 'L2/Fast' | 'Mid-Fee' | 'Mainnet-L1';
}

const PREFERRED_EVM_L2 = [
  'Base', 'Arbitrum', 'Ink', 'Optimism', 'Mantle', 'Linea', 'Scroll', 'Unichain',
  'zkSync Era', 'Mode', 'Blast', 'Soneium', 'Taiko', 'Fraxtal', 'World Chain',
  'Polygon', 'Sonic', 'Monad', 'Hyperliquid L1', 'Avalanche', 'Binance', 'Berachain',
  'Flare', 'Sei', 'Plasma', 'Katana', 'Arc', 'Plume Mainnet', 'Plume', 'Robinhood Chain',
  'Corn', 'Hemi', 'BOB', 'Citrea', 'Abstract', 'Sophon', 'Morph', 'RISE', 'Fluent',
  'Pharos', 'Stable', 'Tempo', 'CORE', 'Etherlink', 'Celo', 'Mezo', 'Ronin', 'X Layer',
  'RSK', 'Telos', 'ZetaChain', 'Fantom', 'Saga', 'BSquared', 'XRPL EVM', 'Rayls',
  'Reya Network', 'Op_Bnb', 'Cronos', 'Peaq', 'Pulse', 'MegaETH', 'MetalL2', 'Lisk',
  'Bifrost Network', 'Story', 'Bittensor EVM', 'Manta', 'Metis', 'Zircuit', 'ApeChain',
  'zkLink', 'Evmos', 'ThunderCore', 'Kava', 'Polygon zkEVM', 'Astar', 'Moonbeam',
  'Klaytn', 'HeLa', 'Swellchain', 'TAC', 'Goat', 'Elysium Kinetiq', 'Strato', 'BOT Chain',
];
const EVM_L2_SET = new Set(PREFERRED_EVM_L2);
const COSMOS_SET = new Set(['Noble', 'Babylon Genesis', 'XION', 'Nibiru', 'ZIGChain', 'Provenance', 'Cosmos']);
const BTC_SET = new Set(['Bitcoin', 'Stacks', 'Litecoin', 'Doge', 'Zcash']);

export function classifyEcosystem(chain: string): Ecosystem {
  if (chain === 'Ethereum') return 'evm-l1';
  if (EVM_L2_SET.has(chain)) return 'evm-l2';
  if (chain === 'Solana') return 'solana';
  if (chain === 'Sui') return 'sui-move';
  if (chain === 'Aptos') return 'aptos-move';
  if (chain === 'Tron') return 'tron';
  if (chain === 'Stellar') return 'stellar';
  if (chain === 'Bittensor') return 'bittensor';
  if (COSMOS_SET.has(chain)) return 'cosmos';
  if (chain === 'TON') return 'ton';
  if (BTC_SET.has(chain)) return 'bitcoin';
  if (chain === 'Algorand') return 'algorand';
  if (chain === 'Ripple') return 'ripple';
  if (chain === 'Starknet') return 'starknet';
  return 'non-evm';
}

const ECOSYSTEM_META: Record<Ecosystem, Omit<ChainProfile, 'chain' | 'ecosystem'>> = {
  'evm-l2': {
    txUsd: 0.15, gasToken: 'native L2 gas', vaultReceipt: 'ERC-4626 vault receipt shares',
    lpReceipt: 'LP position receipt', allowanceAction: 'revoke ERC-20 spending allowances',
    approvalNoun: 'ERC-20 approvals', stableAsset: 'USDC', tier: 'L2/Fast',
  },
  'evm-l1': {
    txUsd: 5.5, gasToken: 'ETH mainnet gas', vaultReceipt: 'ERC-4626 vault receipt shares',
    lpReceipt: 'LP position receipt', allowanceAction: 'revoke ERC-20 spending allowances',
    approvalNoun: 'ERC-20 approvals', stableAsset: 'USDC', tier: 'Mainnet-L1',
  },
  solana: {
    txUsd: 0.03, gasToken: 'SOL priority fees', vaultReceipt: 'SPL vault receipt tokens',
    lpReceipt: 'SPL LP tokens', allowanceAction: 'close empty SPL token accounts and revoke delegates',
    approvalNoun: 'SPL program delegations', stableAsset: 'USDC (SPL)', tier: 'L2/Fast',
  },
  'sui-move': {
    txUsd: 0.04, gasToken: 'SUI gas', vaultReceipt: 'Sui Move vault receipt objects',
    lpReceipt: 'Sui Move LP position objects', allowanceAction: 'settle open Move position objects cleanly',
    approvalNoun: 'Move object capabilities', stableAsset: 'USDC on Sui', tier: 'L2/Fast',
  },
  'aptos-move': {
    txUsd: 0.04, gasToken: 'APT gas', vaultReceipt: 'Aptos Move fungible vault shares',
    lpReceipt: 'Aptos Move LP coins', allowanceAction: 'settle Move fungible asset positions cleanly',
    approvalNoun: 'Move session permissions', stableAsset: 'USDC on Aptos', tier: 'L2/Fast',
  },
  tron: {
    txUsd: 1.2, gasToken: 'TRX energy/bandwidth', vaultReceipt: 'TRC-20 vault receipt tokens',
    lpReceipt: 'TRC-20 LP shares', allowanceAction: 'revoke TRC-20 spending approvals',
    approvalNoun: 'TRC-20 approvals', stableAsset: 'USDT (TRC-20)', tier: 'Mid-Fee',
  },
  stellar: {
    txUsd: 0.03, gasToken: 'XLM base fees', vaultReceipt: 'Soroban vault share balances',
    lpReceipt: 'Stellar AMM pool shares', allowanceAction: 'remove unused Stellar trustlines to reclaim XLM reserves',
    approvalNoun: 'Soroban authorizations and trustlines', stableAsset: 'USDC (Stellar)', tier: 'L2/Fast',
  },
  bittensor: {
    txUsd: 0.18, gasToken: 'TAO extrinsic fees', vaultReceipt: 'subnet alpha stake positions',
    lpReceipt: 'subnet alpha liquidity positions', allowanceAction: 'unstake subnet alpha back to TAO coldkey cleanly',
    approvalNoun: 'hotkey delegation permissions', stableAsset: 'TAO', tier: 'L2/Fast',
  },
  cosmos: {
    txUsd: 0.06, gasToken: 'native IBC gas', vaultReceipt: 'CosmWasm/IBC vault shares',
    lpReceipt: 'IBC pool LP shares', allowanceAction: 'revoke Cosmos Authz grants and clear dust IBC balances',
    approvalNoun: 'IBC/Authz permissions', stableAsset: 'IBC USDC', tier: 'L2/Fast',
  },
  ton: {
    txUsd: 0.08, gasToken: 'TON gas', vaultReceipt: 'Jetton vault receipt shares',
    lpReceipt: 'Jetton LP tokens', allowanceAction: 'disconnect TON Connect sessions after redeeming Jettons',
    approvalNoun: 'Jetton transfer authorizations', stableAsset: 'USDt (Jetton)', tier: 'L2/Fast',
  },
  bitcoin: {
    txUsd: 4.5, gasToken: 'BTC network fees', vaultReceipt: 'native Bitcoin script/channel receipts',
    lpReceipt: 'Bitcoin-anchored liquidity receipts', allowanceAction: 'close open timelocks or payment channels cleanly',
    approvalNoun: 'UTXO/channel commitments', stableAsset: 'BTC', tier: 'Mainnet-L1',
  },
  algorand: {
    txUsd: 0.02, gasToken: 'ALGO fees', vaultReceipt: 'ASA vault receipt tokens',
    lpReceipt: 'ASA pool shares', allowanceAction: 'opt out of unused ASAs to release ALGO minimum balances',
    approvalNoun: 'ASA opt-ins', stableAsset: 'USDCa', tier: 'L2/Fast',
  },
  ripple: {
    txUsd: 0.02, gasToken: 'XRP ledger fees', vaultReceipt: 'XRPL issued receipt balances',
    lpReceipt: 'XRPL AMM LP tokens', allowanceAction: 'remove unused XRPL trustlines to unlock XRP reserves',
    approvalNoun: 'XRPL trustlines', stableAsset: 'RLUSD/USDC on XRPL', tier: 'L2/Fast',
  },
  starknet: {
    txUsd: 0.12, gasToken: 'STRK/ETH L2 gas', vaultReceipt: 'Cairo vault receipt shares',
    lpReceipt: 'Cairo LP shares', allowanceAction: 'revoke Starknet contract spending allowances',
    approvalNoun: 'Cairo account approvals', stableAsset: 'USDC on Starknet', tier: 'L2/Fast',
  },
  'non-evm': {
    txUsd: 0.25, gasToken: 'native chain gas', vaultReceipt: 'native protocol vault shares',
    lpReceipt: 'native liquidity receipt shares', allowanceAction: 'clear active contract sessions on exit',
    approvalNoun: 'native contract permissions', stableAsset: 'native stablecoin', tier: 'L2/Fast',
  },
};

/** Selects the optimal execution chain: prefers lowest-fee Tier-1 EVM L2 whenever EVM is supported alongside L1/multi-chain rails, while preserving native primary non-EVM chains (e.g. Tron, Bittensor, Solana, Sui, Bitcoin). */
export function selectChainProfile(chains: string[]): { primary: string; exec: ChainProfile; routed: boolean } {
  const primary = chains.length > 0 ? chains[0]! : 'Ethereum';
  const primEco = classifyEcosystem(primary);

  // If primary is already a preferred fast EVM L2 (Base, Arbitrum, Ink, Monad, etc.), use it directly.
  let chosen = primary;
  if (primEco === 'evm-l1') {
    // Route Ethereum mainnet protocols to the highest-priority supported EVM L2 (Base > Arbitrum > Ink > Optimism > Mantle ...).
    const bestL2 = PREFERRED_EVM_L2.find((c) => chains.includes(c));
    if (bestL2 !== undefined) chosen = bestL2;
  } else if (primEco === 'evm-l2' && !PREFERRED_EVM_L2.slice(0, 12).includes(primary)) {
    // Keep primary fast EVM chain unless it's obscure and Base/Arbitrum/Optimism is available.
    const topL2 = PREFERRED_EVM_L2.slice(0, 5).find((c) => chains.includes(c));
    if (topL2 !== undefined && chains.length >= 6) chosen = topL2;
  } else if (primEco === 'stellar' && chains.some((c) => PREFERRED_EVM_L2.slice(0, 5).includes(c))) {
    // Multi-chain curators listing Stellar alongside Base/Arbitrum: prefer Tier-1 EVM L2 liquidity depth.
    chosen = PREFERRED_EVM_L2.slice(0, 5).find((c) => chains.includes(c))!;
  }

  const eco = classifyEcosystem(chosen);
  const meta = ECOSYSTEM_META[eco];
  return {
    primary,
    exec: { chain: chosen, ecosystem: eco, ...meta },
    routed: chosen !== primary,
  };
}

export interface FarmMeta {
  verdict: 'High-Density Early' | 'Core Asymmetric' | 'Scale Vault' | 'Caution / Selective';
  ecosystem: Ecosystem;
  primary_chain: string;
  exec_chain: string;
  ticket_usd: number;
  est_fee_usd: number;
  hold_days: number;
  active_mins: number;
  tvl_per_implied: number;
  net_drag_pct: number;
}

export interface FarmPlan {
  meta: FarmMeta;
  steps: string[];
}

function clampStep(s: string): string {
  const t = s.trim();
  if (t.length > 590) return `${t.slice(0, 587)}...`;
  if (t.length < 24) return `${t} Verify position state directly on the official app.`;
  return t;
}

export function buildFarmPlan(
  p: SnapshotProtocol,
  ageDays: number | null,
  impliedUsd: number,
  flags: string[],
): FarmPlan {
  const { primary, exec, routed } = selectChainProfile(p.chains);
  const txCost = exec.txUsd;

  const baseTicket =
    p.tvl_usd >= 1_000_000_000 ? 1000 :
    p.tvl_usd >= 250_000_000 ? 500 :
    p.tvl_usd >= 50_000_000 ? 300 :
    p.tvl_usd >= 15_000_000 ? 200 : 120;
  const ticket = exec.tier === 'Mainnet-L1' ? Math.max(450, baseTicket) : baseTicket;

  const holdDays =
    ageDays === null ? 45 :
    ageDays < 120 ? 60 :
    ageDays < 365 ? 45 : 30;

  const weeks = Math.max(4, Math.round(holdDays / 7));
  const cadenceCount = exec.tier === 'Mainnet-L1' ? Math.ceil(weeks / 2) : weeks;
  const totalTxs = 3 + cadenceCount;
  const slipBps = /dex|deriv|perp|option|basis|leverag/i.test(p.category ?? '') ? 12 : 4;
  const estFeeUsd = Math.max(0.4, Math.round((totalTxs * txCost + (ticket * slipBps) / 10_000) * 100) / 100);
  const activeMins = 18 + cadenceCount * 6;
  const ratio = Math.round((p.tvl_usd / Math.max(1, impliedUsd)) * 10) / 10;
  const netDragPct = Math.round((estFeeUsd / ticket) * 10000) / 100;

  const verdict: FarmMeta['verdict'] =
    flags.length > 0 || (p.change_7d !== null && p.change_7d < -22) || netDragPct > 10 ? 'Caution / Selective' :
    p.tvl_usd < 50_000_000 && ratio <= 2.4 && netDragPct <= 3.5 ? 'High-Density Early' :
    ratio <= 7.5 ? 'Core Asymmetric' : 'Scale Vault';

  const cat = (p.category ?? '').toLowerCase();
  const routeNote = routed
    ? `route via ${exec.chain} instead of ${primary} to cut per-tx fees using ${exec.gasToken}`
    : `fund ${exec.gasToken} on ${exec.chain}`;

  // Step 1: Isolated wallet & ecosystem-accurate funding
  const s1 = `Isolate a dedicated wallet for ${p.name} and ${routeNote} before granting ${exec.approvalNoun} (keep cold storage segregated). Cost: ~$${txCost.toFixed(2)} setup fee on ${exec.chain}. Time: 8 minutes active.`;

  // Step 2 & Step 3: Category- and ecosystem-accurate deployment + cadence
  let s2: string;
  let s3: string;

  if (cat.includes('risk curator') || cat.includes('capital allocator')) {
    s2 = `Deposit $${ticket} ${exec.stableAsset} or major collateral into ${p.name}'s highest-utilization curated vault on ${exec.chain} and hold the ${exec.vaultReceipt} unlevered. Cost: $${ticket} principal + ~$${(txCost * 1.5).toFixed(2)} deposit fee. Time: 12 minutes active.`;
    s3 = `Add a $${Math.round(ticket * 0.15)} top-up or rebalance biweekly across ${weeks} weeks on ${exec.chain}, keeping receipt balances in the original depositing wallet. Cost: ~$${(txCost * 2).toFixed(2)} cumulative fees. Time: 6 minutes biweekly.`;
  } else if (cat.includes('lend') || cat.includes('cdp')) {
    const borrow = Math.round(ticket * 0.35);
    s2 = `Supply $${ticket} of liquid collateral to ${p.name} on ${exec.chain} and open a conservative $${borrow} borrow/mint (<=35% LTV, health factor >2.2) so both supply and borrow epochs accrue. Cost: $${ticket} collateral + ~$${(txCost * 2).toFixed(2)} fees. Time: 15 minutes active.`;
    s3 = `Execute one partial repayment or collateral top-up every ${exec.tier === 'Mainnet-L1' ? '2 weeks' : 'week'} over ${weeks} weeks while monitoring utilization to avoid liquidation drag. Cost: ~$${(cadenceCount * txCost + borrow * 0.004).toFixed(2)} fees and net borrow spread. Time: 6 minutes per check-in.`;
  } else if (cat.includes('dex') || cat.includes('liquidity manager')) {
    s2 = `Provide $${ticket} of ${exec.stableAsset} or core-pair liquidity into ${p.name}'s deepest pool on ${exec.chain} (${exec.lpReceipt}) and run 2 organic swaps ($${Math.round(ticket * 0.5)} notional) across distinct days. Cost: $${ticket} LP capital + ~$${(txCost * 3 + ticket * 0.001).toFixed(2)} fees/spread. Time: 15 minutes active.`;
    s3 = `Claim or compound accrued pool fees and execute one genuine swap per ${exec.tier === 'Mainnet-L1' ? 'fortnight' : 'week'} for ${weeks} weeks so both time-weighted liquidity and taker volume register. Cost: ~$${(cadenceCount * (txCost + 0.2)).toFixed(2)} cumulative fees/spread. Time: 7 minutes per check-in.`;
  } else if (cat.includes('deriv') || cat.includes('option')) {
    const margin = Math.round(ticket * 0.5);
    s2 = `Deposit $${ticket} ${exec.stableAsset} into ${p.name}'s margin account or market-making vault on ${exec.chain}, capping leverage at <=2x with delta hedged externally. Cost: $${ticket} margin + ~$${(txCost * 2 + margin * 0.0012).toFixed(2)} maker/network fees. Time: 18 minutes active.`;
    s3 = `Cycle 2 resting limit orders weekly across ${weeks} weeks on liquid markets (avoiding same-block wash round-trips that Sybil filters disqualify). Cost: ~$${(cadenceCount * (txCost + margin * 0.001)).toFixed(2)} trading fees. Time: 10 minutes per week.`;
  } else if (cat.includes('basis') || cat.includes('stable') || cat.includes('cedefi')) {
    s2 = `Mint or deposit $${ticket} into ${p.name}'s yield-bearing dollar/basis tranche on ${exec.chain} and hold the ${exec.vaultReceipt} in the base staking silo if available. Cost: $${ticket} principal + ~$${(txCost * 2).toFixed(2)} mint/stake fees. Time: 12 minutes active.`;
    s3 = `Monitor funding-rate health across ${weeks} weeks (7d protocol TVL flow is ${p.change_7d === null ? 'unreported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`}) and roll epoch checkpoints without breaking cooldown streaks. Cost: ~$${(txCost * 2).toFixed(2)} checkpoint fees. Time: 5 minutes weekly.`;
  } else if (cat.includes('rwa')) {
    s2 = `Verify issuer jurisdiction/KYC eligibility first, then subscribe or acquire $${ticket} of ${p.name}'s tokenized RWA note on ${exec.chain} and hold the ${exec.vaultReceipt} in self-custody. Cost: $${ticket} principal + ~$${(txCost * 2).toFixed(2)} settlement fees. Time: 20 minutes setup.`;
    s3 = `Hold continuously across monthly NAV/coupon checkpoints for ${holdDays} days and compose the receipt in an approved ${exec.chain} money market only if points stack. Cost: ~$${txCost.toFixed(2)} optional composition fee. Time: 5 minutes biweekly.`;
  } else if (cat.includes('restak') || cat.includes('collateral market') || cat.includes('staking')) {
    s2 = `Delegate or restake $${ticket} of supported base collateral into ${p.name} on ${exec.chain} (${exec.vaultReceipt}), choosing an active operator set with bounded slashing exposure. Cost: $${ticket} staked capital + ~$${(txCost * 2).toFixed(2)} delegation fees. Time: 15 minutes active.`;
    s3 = `Keep delegation active across at least 2 epoch boundaries (${holdDays} days) while planning ahead for the protocol's unbonding queue before exit. Cost: $0 ongoing gas during hold. Time: 5 minutes biweekly.`;
  } else if (cat.includes('prediction')) {
    s2 = `Fund $${ticket} ${exec.stableAsset} on ${exec.chain} and post resting two-sided limit liquidity across 3 active dated markets on ${p.name}. Cost: $${ticket} bankroll + ~$${(txCost * 3 + ticket * 0.002).toFixed(2)} fees/spread. Time: 18 minutes active.`;
    s3 = `Rotate settled positions into fresh markets weekly for ${weeks} weeks so open-interest tenure, realized volume, and market breadth all register. Cost: ~$${(cadenceCount * (txCost + 0.35)).toFixed(2)} spread/network fees. Time: 10 minutes per week.`;
  } else if (cat.includes('chain') || cat.includes('payment') || cat.includes('card')) {
    const targetChainLabel = p.name.toLowerCase() === exec.chain.toLowerCase() ? p.name : `${p.name} (${exec.chain})`;
    s2 = `Bridge or fund $${ticket} of ${exec.stableAsset} onto ${targetChainLabel} and deploy across at least 2 native contracts or settlement channels (${exec.lpReceipt}). Cost: $${ticket} active capital + ~$${(txCost * 3).toFixed(2)} network fees. Time: 15 minutes active.`;
    s3 = `Maintain organic multi-week history (1-2 distinct-day transactions every ${exec.tier === 'Mainnet-L1' ? '2 weeks' : 'week'} for ${weeks} weeks) to clear anti-Sybil cadence filters. Cost: ~$${(cadenceCount * txCost).toFixed(2)} cumulative network fees. Time: 6 minutes per check-in.`;
  } else if (cat.includes('insurance')) {
    s2 = `Underwrite $${ticket} into ${p.name}'s diversified coverage pool on ${exec.chain} (${exec.vaultReceipt}) or pair LP capital with a small active cover policy. Cost: $${ticket} underwriting capital + ~$${(txCost * 2).toFixed(2)} fees. Time: 15 minutes active.`;
    s3 = `Keep underwriting shares staked across ${weeks} weekly epoch snapshots and review active claim queues before requesting redemption. Cost: ~$${txCost.toFixed(2)} epoch check fee. Time: 5 minutes weekly.`;
  } else {
    s2 = `Deploy $${ticket} ${exec.stableAsset} into ${p.name}'s flagship strategy pool on ${exec.chain} and stake the resulting ${exec.vaultReceipt} in its canonical accounting contract. Cost: $${ticket} capital + ~$${(txCost * 2).toFixed(2)} deposit fees. Time: 14 minutes active.`;
    s3 = `Compound or interact once every ${exec.tier === 'Mainnet-L1' ? '2 weeks' : 'week'} across ${weeks} weeks on ${exec.chain} so address tenure and time-weighted balance clear snapshot minimums. Cost: ~$${(cadenceCount * txCost).toFixed(2)} cumulative fees. Time: 6 minutes per check-in.`;
  }

  // Step 4: Time-weighted hold & net fee drag budget
  const s4 = `Maintain time-weighted exposure for >=${holdDays} days (${ratio}x TVL-to-implied-FDV crowding; $${(p.tvl_usd / 1e6).toFixed(1)}M TVL) across multiple retrospective snapshot cuts. Cost: $${ticket} locked (~$${estFeeUsd.toFixed(2)} total estimated fee drag, ${netDragPct.toFixed(2)}% of capital). Time: ${holdDays} days passive (${activeMins} mins total active work).`;

  // Step 5: Ecosystem-accurate unwind & token-caveat audit
  const s5 = flags.length > 0
    ? `Verify token-eligibility mechanics before scaling (${flags[0]}): check claim terms solely via ${p.name}'s official docs, unwind on ${exec.chain}, and ${exec.allowanceAction}. Cost: ~$${(txCost * 1.5).toFixed(2)} exit fee (never pay third-party claim fees). Time: 10 minutes at exit.`
    : `At TGE or season close, verify claim contracts exclusively from ${p.name}'s official documentation, redeem principal on ${exec.chain}, and ${exec.allowanceAction}. Cost: ~$${(txCost * 2).toFixed(2)} exit and cleanup fee. Time: 10 minutes at exit.`;

  return {
    meta: {
      verdict,
      ecosystem: exec.ecosystem,
      primary_chain: primary,
      exec_chain: exec.chain,
      ticket_usd: ticket,
      est_fee_usd: estFeeUsd,
      hold_days: holdDays,
      active_mins: activeMins,
      tvl_per_implied: ratio,
      net_drag_pct: netDragPct,
    },
    steps: [s1, s2, s3, s4, s5].map(clampStep),
  };
}
