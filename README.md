# Token Launch Radar (`token-radar-01`)

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/nrmnsdr95/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/nrmnsdr95/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An empirical pre-token launch radar and costed airdrop farming planner built for Node 22 native TypeScript.

## Architecture

- **`lib/model.ts`**:
  - **Full Universe Reconciliation**: Accounts for all 758 protocols in `snapshot.json` (128 tokenized peers, 288 symbol-without-mcap, 131 excluded wrapped/staked/bridge/CEX, 40/40 watchlist, and 171 eligible early pre-token candidates -> 200 ranked rows).
  - **2x Held-Out Validation**: Evaluates candidate `log10(mcap_usd)` features via both **Walk-Forward Split** (oldest 70% train / newest 30% test by `listed_at`) and **Leave-One-Out Cross-Validation** across all 128 tokenized peers, retaining terms only when they improve both held-out RMSEs.
  - **Range Honesty & Peer Attribution**: Computes `low_usd` / `implied_value_usd` / `high_usd` from held-out LOO residual quantiles (`p25 / p50 / p75`), empirical category/TVL token odds, and top-3 empirical tokenized peers.
  - **Costed Farm Blueprints**: Generates protocol-specific 4-step farming plans with chain gas estimates, capital tier, time commitment, net `$/hr` EV, and conviction verdict.
- **`main.ts`**:
  - Zero-dependency Node 22 entrypoint (`node main.ts`) supporting `--input` / `--output`, `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`, and `/input` / `/output` defaults.
  - Emits `board.json`, `data.js`, `dashboard/`, copied `screenshots/`, and canonical `dossier.json` via `vendor/makefun-board.ts`.
- **`dashboard/`**:
  - Offline institutional dark-slate & emerald-amber terminal UI (`index.html`, `app.css`, `app.js`) with zero external network requests.

## Usage

```bash
node main.ts --input /input/snapshot.json --output /output
```
