# B012 — frozen prediction before depth-64 test

Input d5387b7. Calibrated 64 independently generated two-stage chains per sigma (1.2,1.6), m=2..5 cycled, mixed seeds 7120001+10000*si+i. Same fixed-length waveform family, discovery and Viterbi as b009. Raw abstention and strict validated one-hop arms, paired noise. Endpoint is uninterrupted true generator identity (alignment drift allowed), stopping each arm at its first non-true program including abstention; no recovery/payload claims. Test: 12 new chains per sigma, base 8120001, depth 64, same algorithms, no test execution before this commit. No parameter tuning after calibration. Estimate p1 = P(first stage finds correct generator), s = P(second stage correct | first stage correct); predict S(D)=p1*s^(D−1), unconditional. Compare all fixed depths 1,2,4,8,16,32,64 and both arms. Approximate uncertainty ranges multiply marginal 97.5% Wilson limits on p1,s; not predictive intervals for observed counts, do not account for heterogeneity. Treat point predictions as descriptive, not a significance test. One-hop threshold inherited unchanged. Test outcomes may reject homogeneous stationarity even if within wide uncertainty. Model deliberately ignores between-chain heterogeneity; survival selection can favor robust programs.

| sigma | arm | first correct | second given first | predicted S64 | expected out of 12 | parameter uncertainty range |
|---|---|---:|---:|---:|---:|---:|
| 1.2 | raw | 63/64 | 63/63 | 0.98438 | 11.813 | 0.00717–0.99772 |
| 1.2 | onehop | 63/64 | 63/63 | 0.98438 | 11.813 | 0.00717–0.99772 |
| 1.6 | raw | 58/64 | 48/58 | 0.00001 | 0.000 | 0.00000–0.00276 |
| 1.6 | onehop | 58/64 | 58/58 | 0.90625 | 10.875 | 0.00423–0.96069 |

All depth predictions and per-trial calibration logs in results/b012_calibrate.json. Executed exact JS bench function in tool isolate, Node replay pending. No test run yet.
