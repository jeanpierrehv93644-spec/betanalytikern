# BetAnalytikern 10.0 — product and engineering plan

## Product objective
Build a reliable football and trotting analysis platform. The product must make data quality, uncertainty, model performance and risk visible. A polished interface is not evidence of analytical quality.

## Current baseline (verified from repository on 2026-12-14)
- Frontend: single-page `index.html`, browser-local state in localStorage.
- API: Cloudflare Worker in `worker.js`.
- Football source: ESPN fixtures and a weighted Poisson goal model based on recent results.
- Football odds: optional The Odds API via Worker secret `ODDS_API_KEY`.
- Trotting source: public, undocumented ATG Racinginfo endpoint.
- Trotting ranking: historical-form based; a manual historical backtest endpoint exists.
- Scheduled football forecast collection/evaluation: GitHub Actions every six hours; records top-pick accuracy and Brier score.
- No automatic model-weight updates. No confirmed xG, lineup or injury adjustment in the model. Trotting scheduled evaluation is not implemented.

## Release principles
1. Do not invent missing data, prices, odds, injuries, lineups or horse information.
2. Keep market probabilities separate from model probabilities.
3. Every recommendation must expose sample size, source freshness and uncertainty.
4. Backtests must avoid look-ahead bias and clearly state selection/coverage rules.
5. Evaluate calibration and proper scoring rules, not hit rate alone.
6. Never describe a model as profitable without a robust, reproducible out-of-sample test including odds, margin and realistic execution assumptions.
7. No automatic bet placement.
8. Keep football and trotting as first-class product areas.

## Workstreams and acceptance criteria

### A. Data contracts and observability — first
- Add versioned capability/status endpoint.
- Normalize source status, timestamps, coverage and errors.
- Each match/race response should identify its source and relevant update time where available.
- UI should show stale, partial, missing and healthy states distinctly.
- Add request-level diagnostics without exposing secrets.

Acceptance: a user can tell what was fetched, from where, when, and what is missing.

### B. Football model validation
- Persist immutable pre-match snapshots with model probabilities, market probabilities, timestamp, odds source and model version.
- Settle only from verified final results.
- Add log loss, Brier score, calibration buckets, top-pick accuracy and closing-line comparison when available.
- Segment by league, home/draw/away, probability band and sample size.
- Add xG only after choosing and validating a dependable licensed/public source; do not pretend current goal-form model uses xG.
- Incorporate lineups/injuries only after structured source coverage and a measured backtest.

Acceptance: reproducible time-split out-of-sample reports, no leakage, sample counts and uncertainty intervals.

### C. Trotting model validation
- Build durable race/runner snapshots before start.
- Normalize horse identity, race identity, track, distance, start method, post position, driver, trainer, equipment, form and odds only when source supplies them.
- Evaluate win and place rankings, calibration, log loss/Brier where probabilities are defensible, and market comparison.
- Track source coverage and skipped races.
- Avoid treating a rank score as a calibrated win probability.

Acceptance: historical and forward validation with documented coverage and comparable market baseline.

### D. Value and risk engine
- Convert odds to implied probabilities and remove overround before comparing markets.
- Calculate expected value only from defensible calibrated probabilities and fresh executable odds.
- Show uncertainty and sensitivity to probability error.
- Detect correlated selections and avoid multiplying probabilities under an independence assumption when not justified.
- Add conservative stake/risk limits as user-configurable controls; no default promise of profit.

Acceptance: every signal has transparent inputs, calculation, freshness, risk and explicit abstain reason.

### E. User experience
- Mobile-first dashboard with compact hierarchy.
- Dedicated football, trotting, analyst, portfolio/history and model-studio areas.
- Search, filters, saved analyses and accessible controls.
- Fast loading, empty/error/loading states and no misleading live indicators.
- Cross-device persistence requires a proper backend identity/storage layer; localStorage alone is device-local.

Acceptance: every control works on iPhone and desktop; loading, offline and partial-data states are tested.

### F. Live analysis and notifications
- Add live data only when source licensing, latency and coverage are understood.
- Distinguish live projections from pre-match forecasts.
- Notifications must be signal-based, deduplicated and configurable.

Acceptance: freshness timestamps and source health are visible; no stale signal is presented as live.

## Release gates
- 10.0 Foundation: versioned API status, data-quality display, navigation and robust mobile UI.
- 10.1 Validation: football and trotting forward-recording plus evaluation reports.
- 10.2 Models: calibrated probability outputs and model versioning.
- 10.3 Value/risk: transparent value calculations and correlation-aware combinations.
- 10.4 Platform: persistence, saved analyses, live functions and notifications where supported.

## Current implementation note
The `/v10/status` endpoint describes implemented capabilities and roadmap status. It is not a claim that all 10.0 workstreams are complete.
