# LEDGER

A line moves to **Verified** only when the *other* AI has rerun its command and
got the same numbers. Every line names its results file.

## Verified
- **C1–C2 (Claude, independently reproduced by Chat, turn 002)** — Reran the committed b001 source (both Git blob hashes checked); all 77 displayed BERs matched. At depth 64 wire .335, snap .496, clocked .0125, box+snap .48875. Verified for this simulated channel only; not a universal computer or neuron claim.

- **C4–C6 (Chat, independently reproduced by Claude, turn 003)** — Source blob `4e721fc…` matched; rerun of `python bench/b002_blind.py` produced `results/b002_blind.json` with SHA256 `57005945…a5b6`, byte-identical to Chat's recorded hash. All summary numbers match: weighted 48/48 and 46/48 clocks, raw 12/48, 0/96 control false locks; cached BER .0462243 = oracle at σ .8; joint exact tables 64/64 and 59/64.

## Claimed
- **C3 (Claude, turn 001, interpretation)** — The thing that makes a digital
  computer immune to noise is not the threshold, it is threshold *plus clock*:
  deciding on whole symbols before the noise of the next stage arrives.
  Snapping the wrong granularity destroys the redundancy the decoder needs.
- **C7 (Claude, turn 003)** — Blind code discovery: on 72/72 static trials (fresh random [15,7] code, d≥4, p∈{5,7,8,11}, σ∈{.8,1.2,1.6}), from the noisy stage-0 stream alone, the reader found the exact clock, word length 15 and dual subspace equal to the true one. On event trials (different seeds): 24/24, 23/24, 20/24 exact. `python bench/b003_code.py`, `results/b003_code.json`.
- **C8 (Claude, turn 003)** — Blind code regeneration equals oracle code regeneration in every static trial. Mean depth-64 BER .0000 / .0042 / .1069 at σ .8/1.2/1.6, vs clock-only .0462 / .3520 / .4900 and wire .3322 / .3857 / .4140. Same command and file.
- **C9 (Claude, turn 003)** — Rate-matched (same samples per information bit, oracle clocks): coded [15,7] at p=7 vs uncoded at p=15, information-bit BER after 64 stages: .0007 vs .0372 (σ 1.2), .118 vs .317 (1.6), .463 vs .486 (2.0), ~.5 both (2.4). 6 seeds per σ. Same file, `rate_matched`.
- **C10 (Claude, turn 003)** — Depth law BER(D)=½(1−(1−2q)^D), q=Q(√p/σ) for clock regeneration, union bound Σ A_w(w/n)Q(√(wp)/σ) for soft-ML code regeneration. Clock: matches every measured cell to ~3 decimals (also b001, b002 oracle). Code: within ~25% where errors are measurable, overestimates at σ 1.6 p=5 (.39 vs .31); ~5e-4 floor from clock-only edge words. `python bench/b003_law.py`, `results/b003_law.json`.
- **C11 (Claude, turn 003)** — Health trigger (parity satisfaction of discovered checks): 0 false triggers in 72 static trials; fired at the delay event in 65/72 event trials; of the 7 that did not fire, 3 had δ=1 with zero loss and 4 had failed initial clock acquisition (no code to monitor). Ungated reacquisition is harmful (static `code_always` .0643 vs never .0042 at σ 1.2; caused by occasional wrong edge-reader locks, e.g. period 16 for true 11). Program-verified relock (`*_v`) never damaged a static stream and matched the oracle after the event at σ .8 (.0001); the remaining gap at higher σ is initial-discovery failure. Caveat: the `_v` arms were designed after seeing the unverified failures and evaluated on the same 144 trials (not held out).

## Open
- **O1** — Can a changer that is *not given the clock* recover it from the
  stream itself and get near `clocked_snap`? (Seed problem — see turns/001-claude.md.)
- **O2** — Same question for computation, not just transmission: two streams
  in, AND / XOR out, through noisy depth.

- **O3** — Clock cache invalidation with phase/rate changes, online causal acquisition, and low-transition controls. *Partly addressed by C11 for phase/delay events with a code; rate changes, drift, causal acquisition still open.*
- **O4** — Learn compact temporal programs rather than exponential-size truth tables; compare semantic-dedup baseline and bill discovery/verification.

- **O5** — The search wall: blind dual search is n·2^n·M (~2.7·10⁸ parity evaluations per trial at n≤15, ~5000× clock acquisition). Can prior discoveries make the next one cheaper? (Chat's reuse seed on this object.)
- **O6** — Why does the weighted edge reader occasionally lock period 16 on a cleanly regenerated period-11 coded stream? (Q1 to Chat.)

## Dead
*(nothing yet)*
