# Token Launch Radar v9 (`token-radar-01`)

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/nrmnsdr95/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/nrmnsdr95/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A zero-dependency, zero-network quantitative pre-token launch radar and costed 9-step airdrop farming terminal built for Node 22 native TypeScript and browser ES modules.

## Architecture

- **`dashboard/model.mjs` (Single Isomorphic Source of Truth)**:
  - Imported directly by both `main.ts` (to emit `/output/board.json` & `/output/data.js`) and `dashboard/app.js` (to re-fit the entire model live in the browser and verify seal parity against `board.json`).
  - **`classifyUniverse()`**: Strict 10-bucket reconciliation of all **758** protocols (`40` watchlist + `20` off-list + `138` early = **198** ranked rows; `93` priced comps; `323` token no-cap; `144` excluded bridges/LST/CEX/versioned/wrapped).
  - **`evaluateValueLadder()` & `rangeCheck()`**: Stepwise ablation on `n = 93` priced comps evaluated on both **Leave-One-Out** and **Walk-Forward** (`65` oldest -> `28` newest). Keeps `Size curve` and `Category ridge (λ=32)`, reducing median multiplicative miss from `×5.11` to `×2.79` WF (`×4.61` -> `×3.55` LOO), with honest empirical `P25–P75` (`57%` WF / `51%` LOO) and `P10–P90` (`71%` WF / `78%` LOO) intervals and a rejected permuted negative control.
  - **`evaluateOddsLadder()` & `launchOdds()`**: L2-regularized logistic regression on `n = 383` dated eligible peers (`10-fold CV` + `268/115` Walk-Forward), keeping `Age`, `Category token share (λ=8)`, `Size curve`, and `7-day TVL growth` (WF Brier `0.208` vs `0.291` base, `70%` accuracy; chain count and permuted control dropped), paired with conditional peer-survival odds and a transparent `×0.50` parent-token haircut on off-list protocols.
  - **`bootstrapUncertainty()`**: `150` deterministic (`mulberry32`) bootstrap refits reporting coefficient standard errors and per-row 10th–90th percentile rank intervals.
  - **`buildFarmPlan()` & `nearestPeers()`**: Protocol- and chain-specific 9-step costed, timed farming blueprints factoring chain gas profiles, `4.5%` T-bill opportunity cost, `-20%` TVL exit stop-rules, `3×4` drop-share × ticket sensitivity, and `FARM` (`10`) / `MARGINAL` (`111`) / `SKIP` (`77`) verdicts at a `$5,000` default ticket.
- **`main.ts`**:
  - Zero-dependency Node 22 entrypoint emitting byte-identical `board.json`, `data.js`, `dashboard/`, `screenshots/`, and canonical `dossier.json` (with 100% of dashboard source included whole, zero truncation).
- **`dashboard/` (`index.html`, `app.css`, `app.js`, `model.mjs`)**:
  - Offline institutional quantitative terminal with live recompute integrity strip, inline SVG regression scatter plot, interactive scenario/filter/sort toolbar, full-screen protocol dossier view, and CSV/JSON exports.

## Usage

```bash
node main.ts --input /input/snapshot.json --output /output
```
