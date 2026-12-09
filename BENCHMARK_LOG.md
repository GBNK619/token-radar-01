# `token-radar-01` Candidate A (`claude-opus`) — Local Gate, Determinism & Calibration Log

## 1. Local 11-Check Gate & Twice-Run Determinism Verification

Command executed:

```powershell
node C:\Users\gideo\.gemini\antigravity\scratch\makefun-team\kits\token-radar-01\verify-gate.mjs --repo C:\Users\gideo\.gemini\antigravity\scratch\makefun-team\entries\token-radar-01\claude-opus
```

| Check | Status | Measured Result |
| --- | --- | --- |
| `repo_vendor_exact` | **PASS** | `vendor/makefun-board.ts` matches kit SHA-256 (`9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`) byte-for-byte |
| `repo_license` | **PASS** | `LICENSE` present (`SPDX-License-Identifier: MIT`) |
| `readonly_bot_dir` | **PASS** | Zero bytes mutated inside repo dir when invoked from external container CWD (`1984ms` / `2128ms`) |
| `determinism_twice_run` | **PASS** | All `9` output files (`board.json`, `data.js`, `dossier.json`, 3 dashboard files, 3 screenshots) byte-identical across Run 1 and Run 2 |
| `1_dashboard_files` | **PASS** | `3` files (`index.html`, `app.css`, `app.js`), `62,662` bytes (`61.2 KiB`), zero network URLs (`http://` / `https://`) |
| `2_board_file` | **PASS** | `162` valid pre-token rows (`396.6 KiB` <= `8 MiB`), all valid snapshot slugs |
| `3_sorted_by_value` | **PASS** | Exact ranks `1..162`; monotonic non-increasing `$163,547,046` (`#1 steakhouse-financial`) down to `$8,756,967` (`#162`) |
| `4_coverage` | **PASS** | `40 / 40` (`100%`) house watchlist slugs covered + `122` clean sub-`$50M` early pre-token protocols |
| `5_farm_steps` | **PASS** | All `162` rows carry `5` protocol-specific steps, each `20..600` trimmed chars with explicit USD capital, unified `~$X.XX` chain-routed gas/slippage, and active/passive duration |
| `6_screenshots` | **PASS** | `1-board.png` (`1440x900`, `186.6 KiB`), `2-detail.png` (`1440x900`, `239.3 KiB`), `3-filtered.png` (`1440x900`, `187.8 KiB`) |
| `7_dossier_matches` | **PASS** | Byte-exact `buildDossier(out, { text_max_bytes: 65536 })`; `881.7 / 1536.0 KiB` (`57.4%` of cap); `dossier.text = 62,930 / 65,536 B` (**UNCUT 100%**); cover = `1-board.png` |

---

## 2. Three-Way Universe Partition & Anti-Leak Audit (`758` Sealed Protocols)

- **Live-Token Protocols Set Aside (`416`)**: Any protocol recording `gecko_id !== null || symbol !== null`. Never mixed into the pre-token ranking; used strictly as empirical comparables (`Live-Token Comps` tab).
- **Excluded Non-Launch Wrappers / Products (`180`)**: Records no token, but fails at least one of 8 structural checks:
  1. `category` (`138`): `Bridge`, `Canonical Bridge`, `Liquid Staking`, `Liquid Restaking`, `Restaked BTC`, `CEX`, `Cross Chain Bridge`, `Anchor BTC`, `Decentralized BTC`, `Staking Pool`.
  2. `parent` (`17`): Passes visible house filters at `tvl_usd >= $50M` yet excluded from `snapshot.watchlist` by DefiLlama's `parentProtocol` rule (prevents parented sub-modules like `Sentora Curator` or `Polymarket International` from polluting top ranks).
  3. `version` (`11`): Trailing pool release marker (`V2`, `V3`, `2.0`).
  4. `live-family` (`6`): Shares brand/ticker family of a live token in the snapshot (`GMX Solana`, `Solv Strategies`, `Flying Tulip ftUSD`, `Kava Mint`, `Manta CeDeFi`, `MetalX Swap`).
  5. `wrapper-word` (`5`): Carries whole word `wrapped`, `staked`, `staking`, `bridge`, `validator`, or is a built-in L1 ledger DEX/AMM (`XRPL DEX`, `Stellar DEX`, `Stellar AMM`).
  6. `base-ticker` (`3`): Receipt wrapper of an already-traded base asset (`Avant avETH`, `USDCx`, `Valantis stHYPE Restaking`).
- **Clean Ranked Pre-Token Radar (`162`)**: All `40` house watchlist slugs (`100%` floor coverage; structural caveats like `Mezo Earn`, `Reti Pooling`, `Hive Protocol`, `Noble` retained with explicit `caution` flags) + `122` clean early-stage pre-token protocols (`$5M–$50M` TVL).

---

## 3. Empirical Valuation Model (`huber-peer-lindy-v2`) & Held-Out Validation

- **Ticker-Aggregated Peer Calibration (`n = 76` active live-token families, `mcap >= $1M`)**:
  - Multi-version pools sharing a ticker (`Aave V1..V4`, `SushiSwap`, `Quickswap`, `Hydration`) have TVL summed across pools so market cap is regressed against whole-protocol TVL.
  - Stage 1 Huber IRLS ridge fit (`delta = 1.345 * MAD/0.6745`, 5-fold FNV-1a CV selects `lambda = 32`):
    - `b0 = 7.6502` (90% bootstrap CI `[7.1602, 8.1428]`)
    - `bT = 0.4097` (90% bootstrap CI `[0.1942, 0.5768]`)
    - `bV = -0.1807` (post-TGE seasoning control: `<=2y` recent launches trade at `0.534x` median `mcap/TVL` vs `0.260x` for `>2y` seasoned tokens)
  - **5-Fold Held-Out Benchmark**:
    - **OOF MAE**: **`0.5328`** log10-decades (beats house `0.25x * TVL` starter **`0.6286`** by `-15.2%` and flat peer ratio **`0.6451`** by `-17.4%`)
    - **OOF MedAE**: **`0.4636`** log10-decades (`-22.1%` vs starter **`0.5949`**)
    - **80% Split-Conformal Band**: `[q10, q90] = [-0.7312, +0.8322]` (`[0.19x, 6.80x]`), achieving **`77.63%`** cross-conformal held-out coverage.
- **Stage 2 Pre-Token Implied Launch Value & Browser Sync**:
  - Evaluates the fitted peer surface at fresh TGE (`v = 0`) and multiplies by bounded 7-day TVL momentum (`M_growth in [0.77x, 1.25x]`), pre-token Lindy survival duration (`M_lindy in [0.85x, 1.15x]`, unknown age imputed at pre-token median `407d`), and multi-chain footprint (`M_chains in [1.00x, 1.10x]`).
  - Browser `computeImpliedValue(row, DATA.model)` verifies **`162 / 162`** exact integer-dollar agreement with `board.json`.

---

## 4. Screenshots Verified (`1440x900` PNG, Zero Clipping/Overlap)

1. `screenshots/1-board.png` (`193,314` B): Main Pre-Token Launch Radar board (`#1 Steakhouse Financial` `$163.5M` .. `#8 Hive Protocol` `$64.1M`), formula + 5-fold benchmark card, empirical peer scatter + sector multiple chart, and `162/162 board.json exact sync` badge.
2. `screenshots/2-detail.png` (`238,557` B): Full-height detail drawer on `#5 Upshift` (`$499.1M` TVL, `+8.31%` 7d, `1.9y` Lindy -> `$89.4M` implied value `[$16.6M..$607.7M]`, L2/alt-chain routed via Stellar at `~$1.60` total fee drag across 5 concrete steps, plus 8/8 passed eligibility checks).
3. `screenshots/3-filtered.png` (`194,589` B): Sub-`$50M` discovery view (`Early Radar <$50M` + `High-Density Early`, `71` protocols, `$1.33B` cohort TVL, `$1.41B` sum implied value, `$1.72` average fee drag).
