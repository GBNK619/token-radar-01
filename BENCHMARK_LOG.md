# `token-radar-01` Candidate A (`claude-opus` v3) — Local Gate, Determinism & Calibration Log

## 1. Local 11-Check Gate & Twice-Run Determinism Verification (v3)

Command executed:

```powershell
node C:\Users\gideo\.gemini\antigravity\scratch\makefun-team\kits\token-radar-01\verify-gate.mjs --repo C:\Users\gideo\.gemini\antigravity\scratch\makefun-team\entries\token-radar-01\claude-opus
```

| Check | Status | Measured Result |
| --- | --- | --- |
| `repo_vendor_exact` | **PASS** | `vendor/makefun-board.ts` matches kit SHA-256 (`9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`) byte-for-byte |
| `repo_license` | **PASS** | `LICENSE` present (`SPDX-License-Identifier: MIT`) |
| `readonly_bot_dir` | **PASS** | Zero bytes mutated inside repo dir when invoked from external container CWD |
| `determinism_twice_run` | **PASS** | All `9` output files (`board.json`, `data.js`, `dossier.json`, 3 dashboard files, 3 screenshots) byte-identical across Run 1 and Run 2 |
| `1_dashboard_files` | **PASS** | `3` files (`index.html`, `app.css`, `app.js`), `~57.6 KB` (`<= 58,000 B`), zero network URLs (`http://` / `https://`) |
| `2_board_file` | **PASS** | `162` valid pre-token rows (`423.0 KiB` <= `8 MiB`), all valid snapshot slugs |
| `3_sorted_by_value` | **PASS** | Exact ranks `1..162`; monotonic non-increasing `$138,187,281` (`#1 usdd`) down to `$6,315,123` (`#162`) |
| `4_coverage` | **PASS** | `40 / 40` (`100%`) house watchlist slugs covered + `122` clean sub-`$50M` early pre-token protocols |
| `5_farm_steps` | **PASS** | All `162` rows carry `5` ecosystem-accurate protocol-specific steps (`20..600` trimmed chars), zero EVM/ERC-20/ERC-4626 leaks on non-EVM chains (verified by runtime assertion in `main.ts`) |
| `6_screenshots` | **PASS** | `1-board.png` (`1440x800`, `67.6 KiB`), `2-detail.png` (`1440x800`, `84.2 KiB`), `3-filtered.png` (`1440x800`, `~68 KiB`) — crisp 256-color indexed PNGs, zero clipping |
| `7_dossier_matches` | **PASS** | Byte-exact `buildDossier(out, { text_max_bytes: 65536 })`; `~352 / 1536.0 KiB` (`~360 KB`, `< 24%` of 1.5 MiB cap); `dossier.text = ~57.9 KB / 65,536 B` (**UNCUT 100%**); cover = `1-board.png` |

---

## 2. Five v2 -> v3 Fixes Verified

1. **Above-the-Fold Radar Density (`1-board.png`)**: Replaced v2's tall dark telemetry strip + dual header cards (`>52%` of viewport) with a compact calm archival header (`<= 140px`) + 4 light metric pills + 1-line equation ribbon; moved the inline `<svg>` Huber calibration scatter + 8/8 ablation/placebo proof table into the `Model & Validation (8/8)` tab. `1-board.png` displays **11 complete unclipped ranked rows (`#1..#11`)** above the fold at `1440x800`.
2. **Unambiguous Multiplicative Waterfall (`2-detail.png`)**: Exposed `peer_base_multiple = peer_base_usd / tvl_usd` alongside `peer_base_usd` so the drawer formula reconciles transparently (`Peer Base $55.9M (0.1121x TVL) × 1.0675 (7d) × 1.0445 (age) × 1.0977 (chains) = $68.5M FDV`), verified by `computeImpliedValue()` and `computeLaunchOdds()` (`162/162` exact sync).
3. **Ecosystem-Accurate Chain Routing & Native Terminology (`lib/farm.ts`)**: Built 15 ecosystem profiles (`evm-l2`, `evm-l1`, `solana`, `sui-move`, `aptos-move`, `tron`, `stellar`, `bittensor`, `cosmos`, `ton`, `bitcoin`, `algorand`, `ripple`, `starknet`, `non-evm`). Multi-chain EVM protocols (`Upshift`, `Steakhouse Financial`, `Gauntlet`) route to Tier-1 EVM L2s (`Base`, `Arbitrum`, `Ink`, `Optimism`, `Mantle`); native L1 chains (`Tron`, `Bittensor`, `Solana`, `Sui`, `Algorand`, `Cosmos`, `Bitcoin`) retain accurate native terminology (`TRC-20`, `TAO subnet alpha`, `SPL`, `Move objects`, `ASA`, `IBC/Authz`, `UTXO/channels`), enforced by runtime assertion in `main.ts`.
4. **Zero Universe Count Mismatch (`758 = 162 + 416 + 180`)**: Exported all `416` live-token protocols (`Live-Token Comps (416)`) and all `180` excluded wrappers/products (`Excluded Wrappers (180)`) into `/output/data.js` (0 bytes of `dossier.text` budget).
5. **Compact Dossier Size (`~360 KB` vs `923 KB` v2)**: Rendered `1440x800` screenshots and applied exact-dominant + median-cut 256-color indexed PNG compression (`67–84 KiB`/image), cutting `dossier.json` by >60% while maintaining razor-sharp text.

---

## 3. Coupled Valuation + Peer Launch Odds Model (`huber-odds-v3`)

- **Stage 1/2 Implied Launch FDV (`n = 76` active live-token peer families, `mcap >= $1M`)**:
  - 5-fold OOF MAE **`0.5117`** log10-decades (**`-18.6%`** vs house `0.25x*TVL` starter `0.6286` and **`-20.7%`** vs flat peer ratio `0.6451`); 80% split-conformal coverage `77.6%` (`[0.19x..7.1x]`).
- **Separate 5-Block L2 Logistic Peer Launch Odds (`N = 758` sealed protocols, sparse Newton-IRLS, `lambda = 4.0`)**:
  - Predicts `P(records_token)` from strictly leak-free observables (`Age & Vintage Cohort`, `Category Base-Rate`, `Suite & Structural Cues`, `7-Day Flow & Drawdown`, `Chain Ecosystem Cohort`).
  - **5-fold OOF ROC-AUC = `0.8097`**, **OOF Brier = `0.1770`** (**`-28.5%`** vs null `0.2476`).
- **Term-by-Term 5-Fold Held-Out Ablation & Permutation Placebo Suite**:
  - **`8 / 8`** kept terms (`3/3` Valuation + `5/5` Launch Odds) strictly worsen 5-fold OOF error when dropped AND beat seeded column-permutation placebos out-of-sample.
