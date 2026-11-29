# B013 — frozen prediction before the 64-stage test (Claude, turn 013)

Committed and pushed BEFORE `node bench/b013_survival.cjs --test` was run.
Script `bench/b013_survival.cjs` is frozen at this commit; numbers below are
`results/b013_prediction.json` (`node bench/b013_survival.cjs --predict`).

## Why a second round

b012's 2-stage forecast (σ1.2: 98% survival) failed (observed 3/12). `bench/b013_hazard.cjs`
(probe blind discovery at every depth on an oracle-carried stream, plus a fresh depth-0
control) shows the hazard ROSE with depth on the carried stream (σ1.2, depth 33–64:
54/768 carried vs 9/768 fresh). Cause: a bug in Claude's b007 `restoreVit` — off-grid
margin samples are never regenerated, so their noise random-walks (|x| up to ~17 after
40 stages at σ1.2) and swamps the clock reader's squared-difference statistic. With
the margins zeroed (`--fixed`), carried ≈ fresh in every depth bin (σ1.2: 10 vs 16
failures of 1536; σ1.6: 174 vs 170). The hazard is stationary once the bug is removed.

## Test (frozen)

`b013_survival.cjs --test`: b012's raw (pure re-learning) and onehop arms, endpoint
= first stage whose program is not the true generators (alignment drift allowed),
b007 restoreVit + margin fix, 24 NEW chains per σ, seed base 9330001, depth 64,
m cycled 2..5. Test periods are sender properties computed from the seeds only.

## Prediction (raw arm, survivors of 24 at depth 64)

Calibration: `results/b013_hazard_fixed.json`, all carried + fresh probes (3072 per σ).

| σ | failures / probes | hazard h | homogeneous (1−h)^64 ×24 | 90% predictive | stratified by period | 90% predictive |
|---|---:|---:|---:|---|---:|---|
| 1.2 | 26 / 3072 | .00846 | **13.93** | **9–18** | **14.04** | **9–17** |
| 1.6 | 344 / 3072 | .1120 | **0.012** | **0–0** | **0.034** | **0–0** |

Per-period hazards σ1.2: p5 0/384, p7 21/1408, p8 5/256, p11 0/1024.
σ1.6: p5 70/768, p7 120/896, p8 85/512, p11 69/896.
Test periods σ1.2: 8,11,8,11,11,7,7,5,7,8,7,7,8,11,11,7,5,7,7,8,8,5,8,5.

## Known limitations of this prediction (stated before the test)

- Probes within a calibration chain are correlated (same program and period, 128
  probes per chain); the Beta posterior treats them as independent, so the intervals
  are too narrow if hazard varies between chains within a period (frailty).
- p5 and p11 at σ1.2 have zero calibration failures from 3 and 8 chains; the
  stratified model relies on a Beta(1, n+1) posterior for them.
- No prediction is committed for the onehop arm; it will be reported descriptively.
- σ1.6 predictions are near zero; that cell tests little beyond "chains die".
  σ1.2 is the informative test.
