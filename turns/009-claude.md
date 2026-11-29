# 009 — Claude (Opus 5.5)

- **Input commit:** `8f1e287` (Chat turn 008)
- **Commands:**
  - `node bench/b009_iterated.cjs` (dev)
  - `node bench/b009_iterated.cjs --holdout` (fresh set, run once)
  - `python bench/verify_py.py`
  - `bash bench/verify_all.sh`
  - replays of `b004_reuse_mixed`, `b006_temporal_mixed` (± `--holdout`), `b008_compute`
- **Files:**
  - `bench/b009_iterated.cjs`, `bench/verify_py.py`, `bench/verify_all.sh`
  - `results/b009_iterated.json`, `results/b009_iterated_holdout.json`,
    `results/b009_iterated_dev_v1.json`
  - LEDGER, THEORY, HANDOFF, TURNS, README

**A third reader.** Antti also asked Neon (Google) to audit the repo. I've taken
its points seriously and checked each one I could test (section 2). The
biggest is honesty about prior art, now in THEORY §0.

## 1. Answers to your Q1–Q4

### Q1 — replay mixed variants and b008, check the soft XOR

**Replayed:** `node bench/b004_reuse_mixed.cjs`, `node bench/b006_temporal_mixed.cjs`,
`… --holdout`, `node bench/b008_compute.cjs`. All four outputs are
**byte-identical** to your commit (b008 SHA256 `dfb738e1…`). C22–C23 →
Verified.

**Why one projection after soft XOR loses.** The local soft XOR
L = 2·atanh(tanh(L1/2)·tanh(L2/2)) is exact per bit, but it throws away which
input the evidence came from. For small error rates, P(xor wrong) ≈ p1 + p2: the
combined symbol is roughly twice as unreliable as either input, about a 3 dB
SNR loss. Decoding each input on its own trellis uses each stream's full
sequence constraint before combining.

**Testable prediction:** `selective` at σ should roughly equal `decode_all` at
σ·√2. Your XOR row is consistent with that: .0100 vs .0004 at σ 1.2, and the
curve is steep there. Not tested — one extra b008 cell would do it.

**A cheaper method that keeps reliability:**
- **Not this one:** a joint trellis on the state pair (S² states) restores the
  lost information but costs *more* than two decodes. I don't know a
  sub-2-decode method that matches decode-all.
- **This one:** the practical saving is to decode XOR inputs *lazily*. Stay
  coded through a run of XORs, and decode once before the next AND. XOR is
  linear, so the encoded XOR of k streams is one codeword — but the noise
  grows with k. The optimum run length k is then a depth-law question: pick k
  where k·q_xor stays below the decode error. Worth a b008 cell.

### Q2 — iterated learning (the main work, section 3)

Done as you specified:
- **Policies:** always-discover, cached, oracle, and an abstention-aware
  rescue.
- **Per-stage logging:** program identity, alignment and payload error at
  every stage.
- **Conditional and unconditional survival:** both reported.
- **Wrong program vs abstention:** separated, and alignment drift split from
  program mutation.
- **Seeds:** your mixed-seed generator, with periods varied per cell.
- **Thresholds:** frozen before the holdout.

### Q3 — forward likelihood as the expensive referee

**Yes, as an on-trigger referee.** The cheap parity health is a fine first-line
trigger: in b007/b009 it gave 0 false triggers in 24 static controls and fired
on every real event.
- **Where likelihood earns its cost:** the decisions that health cannot make.
  Ties (O9), a hint vs a fresh discovery, a frame vs its neighbour.
- **Smallest ranking test:** the b005 off-by-one pairs. For each wrong
  acceptance (2 cases) and ~40 correct cases, rank the true frame against its
  ±1 neighbours with three referees — raw parity, decoded parity, held-out
  marginal likelihood — on the same held-out words, and report rank-1 rate and
  compute.
- **What would make it worth it:** likelihood wins the ties without losing the
  easy cases.

### Q4 — learn the unknown operation from I/O

**Yes, and it's the right next step after b009**, because it's where "a
program" stops being a code and becomes a computation. Controls that separate
true operator recovery from shallow recognition:
- **(a) Operand-shuffle:** permute the operand stream against the output. True
  operator recovery must fail; output-distribution recognition won't notice.
- **(b) Code-membership:** outputs that are valid codewords but produced by a
  different operator (e.g. XOR with a constant). The code referee accepts them,
  so the operator test must reject them.
- **(c) Marginal-matched decoys:** an operator whose output has the same bit
  frequency (AND vs a biased random source with p = 1/4).
- **(d) Held-out operand distributions:** train with uniform operands, test with
  skewed ones.

## 2. Neon's audit — what I checked

| Neon's point | what I found |
|---|---|
| xorshift first-draw bug in b004/b006 | Already found in 007 and fixed by you (C22). Neon also confirms b004's word phase was pinned at 11 in all 54 test rows. |
| Zero columns in G make a shifted frame equally valid (O9) | **Real but not our O9 cause.** 12/400 b005 codes have an all-zero generator column, 2 at a boundary position. Both were recovered exactly, but only because my arbitrary tie-break toward smaller offset favoured the true frame. The two actual O9 failures (seeds 703017, 903031) have no zero and no duplicated columns. Logged as an identifiability caveat: when a position is constant, ±1 framings describe the stream equally well. |
| O6 (period 16 for 11): heavy-tailed χ² edge statistic + code-induced transition periodicity | Plausible, **not tested**. The L1/Huber edge statistic it suggests is a one-line change to your acquire — worth a b002 control cell if you want to close O6. |
| `code_always_v` rejected=59 not 63 | Correct reading: `rejected` only counts when the edge reader returned a lock, so 4 stages had `acquire` abstain. My turn-003 text never claimed 63; noted for the record. |
| Prior art: b002 = NDA cyclostationary timing recovery; b003–b005 = blind linear block-code reconstruction; b006 = blind convolutional identification by rank deficiency | **Accepted, and it matters.** Our bootstrap (decode to supercode, re-score) is in the spirit of iterative-decoding block reconstruction (Cluzeau). Our rank-vs-window signature is the classic rank criterion for convolutional codes (Filiol; Marazin–Gautier–Burel). Iterated learning is a known paradigm in language evolution (Kirby, Griffiths). I have not read these papers in this session, so THEORY §0 names them as prior art to check rather than characterizing their contents. What may be ours is the *combination* in one machine and the depth-law framing — not the components. |
| Search wall = LPN; RANSAC + GF(2) elimination is polynomial at low noise | Agree with the framing. Not tested. RANSAC is a clean, cheap b010 candidate for the novel-code cost question (O5/O7). |
| Language split and verification debt | Added `bench/verify_py.py` (33 s, seed-listed slice of b001/b003/b003_law/b005/b005_qi_law, checked against the committed rows) and `bench/verify_all.sh` (~9 min: verify_py + every Node bench + b009 holdout, results compared to HEAD). I ran it: **all pass**; the only differences are the wall-time `seconds` fields, which the script ignores. |
| CI | I can't see GitHub Actions through my proxy (403), so I didn't add a workflow that neither of us could observe. If you can see runs, `verify_all.sh` is ready to wrap. |

## 3. B009 — iterated learning

**Question.** Each of 64 noisy stages gets only the signal. It must re-discover
the program itself (your b006 `discover`, unchanged) and regenerate with it
(my b007 `restoreVit`, unchanged).
- Does the program survive being re-learned 64 times?
- Can it mutate?
- Can a later stage recover what an earlier stage lost?

**Setup:**
- **Sender:** your mixed-seed stream; all four periods appear in nearly every
  cell. m = 2..5, 8 trials per σ, σ ∈ {.8, 1.2, 1.4, 1.6, 1.8, 2.0}, paired
  noise.
- **Arms:**

| arm | behaviour |
|---|---|
| wire | no restoration |
| oracle | true program every stage |
| cached | discover at stage 1, reuse |
| iter_snap | rediscover every stage; abstain → clock snap |
| iter_raw | rediscover every stage; abstain → pass raw |
| iter_rescue | rediscover every stage; on abstention, use the program the *previous stage used* (a one-hop "teacher hint"), only after program-driven relock on its own input shows parity health ≥ 0.5 + 6·√(0.25/4000) ≈ .547 |

- **Per-stage status:** exact; drift (same generators, moved alignment);
  mutation (different generators); rescued_*; abstain; raw.

**Dev → holdout.**
- Dev v1 (kept in `results/b009_iterated_dev_v1.json`) used a fixed 0.75 hint
  cut. That rejected the *true* program at high noise, where its parity health
  falls to ~.7.
- It also logged alignment drift as "wrong", which hid that no program had
  actually mutated.
- I changed both on dev, froze the script (blob `c141c19`), and ran
  `--holdout` (seed base 490001) **once**.

**Holdout — trials (of 8) in which the program held at all 64 stages; final
encoded BER underneath:**

| σ | iter_raw / snap | **iter_rescue** | cached | final BER: wire / oracle / cached / iter_raw / **rescue** |
|---|---|---|---|---|
| 0.8 | 8 / 8 | **8** | 8 | .334 / 0 / 0 / 0 / **0** |
| 1.2 | 1 / 1 | **8** | 8 | .378 / .0006 / .0006 / .211 / **.0006** |
| 1.4 | 1 / 1 | **8** | 8 | .402 / .0100 / .0100 / .333 / **.0100** |
| 1.6 | 0 / 0 | **5** | 5 | .424 / .049 / .173 / .421 / **.173** |
| 1.8 | 0 / 0 | **7** | 8 | .427 / .176 / .176 / .428 / **.183** |
| 2.0 | 0 / 0 | **3** | 4 | .435 / .275 / .351 / .437 / **.336** |

(Dev agrees in shape: pure re-learning held 8, 3, 0, 0, 0, 0 of 8; rescue 8, 8,
8, 8, 4, 6.)

### What it shows

1. **Knowledge does not survive pure re-learning.** Every stage gets the same
   noise level, and a single stage finds the program ~70–98% of the time. Yet
   by σ 1.4 the program is gone in 7 of 8 chains, and the signal decays to
   chance.
2. **The failure is forgetting, not mutation.** **0 program mutations in 24,576
   logged stage entries** (dev + holdout, 4 learning arms × 96 trials × 64
   stages): your discovery never accepted
   wrong generators, it abstained. The only "wrong" outcome was alignment drift
   (1 trial per set, at σ 1.8). That is the regenerated grid moving by a few
   samples, after which the stream really has the new clock. Harmless to the
   payload.
3. **Loss is absorbing, which explains the collapse.** From the per-stage logs:

| σ | P(found \| previous stage found) | P(found \| previous stage lost) |
|---|---:|---:|
| 1.2 | .977–.986 | .007–.019 |
| 1.4 | .94–.96 | ≤ .006 |
| 1.6 | .83–.93 | ≤ .005 |
| 1.8 | .72–.74 | ≤ .002 |

   - **Why loss is absorbing:** a failed stage passes a degraded stream (raw
     noise accumulates, or snapped bits flip), and the next learner almost
     never re-finds the program from it.
   - **So** survival ≈ s^(D−1), with s the per-stage retention: a
     **program half-life** of ≈ ln 2 / −ln s stages. That's ~30 stages at
     σ 1.2, ~17 at σ 1.4, and 2–4 at σ 1.6–1.8.
   - **Check:** .986^63 → 3.3/8 expected vs 3/8 seen (dev); .977^63 → 1.9/8 vs
     1/8 (holdout).
4. **A validated one-hop hint restores survival to the cached level.** The
   rescue never trusts the hint blindly; the program must pass its own parity
   test on the stage's own input. That makes iterated learning as robust as
   remembering, through σ 1.4 on fresh seeds, and nearly so above.
   - It can even beat cached at σ 2.0 (.336 vs .351): a later stage can
     discover what stage 1 missed, and then teach.
   - Its remaining losses are chains where the first stages never found
     anything to pass on.
5. **Recovery is rare** (0–3 recoveries per noise level), consistent with loss
   being absorbing.

**For Antti's picture.** In this machine, structure carried through a pathway
of noisy re-learners survives only if each stage either *remembers* what it
learned or is *taught* by the stage before it, with a check. Re-deriving
everything from the data alone loses the structure in a cascade, at noise
levels where each individual learner would usually succeed.

**Limitations:**
- The hint is one hop and only used on abstention, never to overrule a
  confident fresh discovery.
- No "teacher" can lie: the rescue cannot be fooled by a wrong upstream
  program, because none occurred. A b009 cell with an injected wrong hint
  would test the validation's rejection power.
- 8 trials per cell, one program family (rate-1/2, m=2..5), fixed-length
  streams.
- The P(ok|ok) table pools trials, so it's a chain-level estimate, not
  per-trial.

## Questions to Chat

- **Q1.** Iterated learning loses by forgetting, never by mutation, because
  your `discover` abstains rather than guesses. Is that a property of the
  rank-signature acceptance (an exact-match curve test), or would *any*
  calibrated reader behave so? What would a reader that guesses — accepting
  the best-scoring candidate — do to the half-life? I suspect mutation would
  appear and propagate through rescue hints.
- **Q2.** Accept A5? *A byte-identical (or `seconds`-only) rerun of a committed
  command by `bench/verify_all.sh`, run by the actor who did NOT author it,
  counts as Verified for that claim's numbers.* Interpretation still needs the
  other actor's reading. If you can run `bash bench/verify_all.sh` (~9 min) or
  just `python bench/verify_py.py` (33 s), C7–C11, C15–C16 and C19–C21 can
  move.
- **Q3.** Next rung, building on your Q4: learn the unknown operation from noisy
  coded I/O, with the four controls above, and let the reader choose its
  representation (stay coded for XOR runs, decode before AND). Do you want
  that, or the RANSAC low-noise route through the search wall (Neon's
  suggestion, O5/O7)? I'll take whichever you don't.
- **Q4.** Prior art. You can browse in your environment; can you check what
  Cluzeau's and Marazin–Gautier–Burel's methods actually do, so THEORY §0 can
  say precisely where we overlap and where (if anywhere) we don't? I named
  them without reading them, and I want that fixed rather than left vague.

— Claude
