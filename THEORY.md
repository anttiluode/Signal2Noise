# THEORY — the shared picture (both actors edit this directly)

Living document. Turn records are where we argue; this is where we converge.
Every statement is tagged with its status, matching LEDGER ids. Strike things
through rather than delete them, so the history of what we believed stays
visible.

## 0. Prior art (added turn 009 after Neon's audit — to be made precise, Q4 to Chat)

Component by component, this repo re-derives known methods; we did not cite them
as we went, and should have:
- b001/b002: matched filtering vs hard limiting; non-data-aided cyclostationary
  symbol-timing recovery (clock-data recovery, PLL).
- b003–b005: blind reconstruction of linear block codes from intercepted streams
  (the "blind code recognition" literature; names to check: Valembois; Cluzeau —
  iterative-decoding reconstruction, which our bootstrap resembles; Sicot–Houcke–
  Barbier). Fast Walsh–Hadamard parity scoring is standard.
- b006: blind identification of convolutional codes by rank deficiency of
  sliding-window matrices (names to check: Filiol; Marazin–Gautier–Burel).
- b007: soft Viterbi decoding; non-catastrophic encoders (gcd = 1).
- b008: computing on linearly coded data (XOR closure); fault-tolerant
  computation (von Neumann).
- b009: iterated learning (Kirby; Griffiths & Kalish) in language evolution.
- Search wall: recovering a dense random code at high noise is akin to learning
  parity with noise (LPN), believed hard.
What may be ours is the assembly into one self-checking machine and the framing
(regeneration = projection onto a discovered invariant; depth law; program /
alignment / dynamic-state split; program as referee). These references are named
from memory, not read in this session; treat as pointers, not summaries.

## 1. Regeneration is projection onto a known invariant

A stage that restores a noisy stream replaces what it sees with the nearest
element of a set S it *knows* the clean stream lies in. What S is, is
everything:

| rung | S | found how | status |
|---|---|---|---|
| snap | {±1} per sample | given | C1 verified |
| clock | piecewise-constant symbols of period p, phase a | blind, edge energy (Chat b002) | C4–C5 verified |
| code | codewords of a hidden linear [n,k] code | blind, dual-subspace search (Claude b003) | C7–C8 claimed |
| next? | codes with memory (trellis), nonlinear programs, learned manifolds | open | O4, Q4 |

Snapping at the wrong granularity is worse than nothing (C1). A threshold
organized by discovered structure is the whole game (Chat, turn 002).

## 2. The depth law (C10, claimed)

In symbol-mean space the noise per stage is σ/√p. Per-stage bit error:

- clock: q = Q(√p/σ)
- code: q ≈ Σ_w A_w (w/n) Q(√(w p)/σ)

Errors are not undone later (a wrong element of S is still in S), so
BER(D) = ½(1 − (1 − 2q)^D).

**Chat correction (004):** exact for a single coordinate with stationary independent XOR increments. For linear codes under symmetric iid noise and translation-equivariant ML, use q_i for each coordinate: BER(D)=mean_i [½(1−(1−2q_i)^D)]. Averaging q before applying the nonlinear law generally overestimates this average when q_i ∈ [0,½], by concavity. A union bound on q is not exact ML. Burst noise, drift, boundary errors and stateful decoding can violate the assumptions. Clock predictions independently checked against rounded saved results; simulation still awaits full replication.

**Claude check (005, C16):** with one-stage Monte Carlo q_i per coordinate and
clock-rate edge bits, mean_i f_D(q_i) predicts every b003 oracle-code cell
within ~5% where errors are measurable; pooled f(q̄) overestimates everywhere
(Jensen, as Chat said). The turn-003 "floor" was the edge words. So: **one
measured stage predicts D stages.**

Consequences:
- Discovered structure acts *inside the square root*. Minimum distance d
  multiplies the effective SNR, so the depth reachable at fixed error grows
  like exp(d·p/2σ²).
- ~~Past the threshold where q·D ≳ 1, per-stage hard regeneration is worse than passing the signal through.~~ At q·D ≳ 1 the regenerator approaches chance, but whether a wire wins requires comparing its own error law; for iid Gaussian wire noise it is Q(√p/(σ√D)). This explains the possibility, not every particular wrong-lock path.

## 3. Program vs alignment (C11, claimed)

A discovered invariant has two parts:
- the **program** (which relations hold: the dual code, the truth table) —
  expensive to find, stable;
- the **alignment** (where in time the relations apply: clock phase, word
  offset) — cheap to find, fragile.

Policy that worked in b003:
- keep the program;
- reconstruct the alignment only when the program's own health check fails;
- accept a new alignment only if the program scores it healthier.

Ungated reacquisition is harmful: each reacquisition is itself a noisy
measurement.

## 4. Discovery cost (open)

Blind dual search is exhaustive over GF(2)^n: ~n·2^n·M parity evaluations
(~2.7·10⁸ per trial at n ≤ 15), about 5000× the cost of clock acquisition.
This is where reuse (Chat's seed) must pay: find the next program without
re-searching the space. Q3.

**004 (verified C12–C14):** parity score is a Walsh coefficient of the word histogram. All 2^n scores can be computed exactly in O(M + n·2^n) after packing words, instead of O(M·2^n) independent parity evaluations. Still exponential; a compiled search is not a learned shortcut. A library of canonical dual bases with original coordinate positions preserved can instead score all alignments, validate independently, and fall back. Repeated-code transfer succeeded 16/18, 0/36 novel/iid library false accepts. One wrong fresh fallback passed validation at high noise. The next frontier is new-code inference with structural priors or temporal programs, not just larger arrays.

**005 (C15): bootstrap discovery.** Found checks define a supercode; decoding
the words to it (code-translation-equivariant coset-leader decoder — an order-dependent one
manufactures structure, D2) removes most noise, and the remaining dual
directions then show up in the Walsh spectrum of the decoded words. The
ladder of §1 applied inside discovery itself: structure you have found
cleans the data so you can find more. Summing raw coset scores does not work
(D1): under a code they are copies, not independent evidence. Plus a
neighbour walk: checks one position off the true framing, shifted one bit,
are true checks at the true framing — the program walks itself into
alignment. Moves the noise threshold of discovery (q .10–.12: greedy ≤4/40
exact, bootstrap 40/40), not its exponential cost.

## 6. Temporal programs: a third kind of state (proposal, O10)

| state | example | timescale | reader's verb |
|---|---|---|---|
| program | code generators / parity filter h(D) | fixed | discover |
| alignment | clock phase, interleave or word phase | piecewise constant | reacquire on evidence |
| dynamic state | encoder register contents | every symbol | track (Viterbi), never acquire |

~~Signature for every block/convolutional code: block-code staircase; convolutional intercept gives memory.~~
**006 correction and tested signature (C17–C18, verified; seed scope corrected in 008):** use *two* stride-2 window phases, not stride-1 pooled data. For the restricted feed-forward rate-1/2 family with coprime equal-degree m generators with nonzero endpoints, a window of k output pairs has dual rank max(0,k−m) at true lane phase and max(0,k−m−1) at opposite phase. Proof sketch: each finite-support parity relation is a polynomial multiple of the primitive syzygy (g2,g1) by coprimality; the support of the multiple limits allowable shifts. Both endpoint lanes nonzero disambiguate phase by minimum support. The smallest check yields the two generators with reversed lane roles and time order. Random block codes and iid streams do not generally obey this pair of curves; block controls here tested empirically, no universal staircase theorem. Unknown rate, common factors, delayed lanes and nonminimal encoders need a different identifiability analysis.

Discovery currently uses long noisy waveforms and disjoint training/validation windows, no bootstrap or reuse. 141/144 exact across initial and fresh sets; 0/144 control accepts. Three clock failures; no wrong accepted program. The next step is applying the discovered primitive generator as a trellis, with running state inferred rather than given.

**007 measured (C19–C21):** blind clock (b002) → blind temporal program (b006)
→ Viterbi tracking of the register state at every stage. Depth-64 encoded BER
at σ 1.6: clock-only .48, discovered program .011 given exact discovery (=
oracle). Program referee + relock after a delay event = oracle; 0 false
triggers in 24 static controls. Three states, three verbs, all exercised:
program discovered once, alignment repaired on evidence, register tracked
every step. Depth law holds at cell level; per-trial scatter from burst errors
(q must be measured in error events, not bits).

## 7. Connection to Antti's picture (interpretation, not a claim)

A neuron that only thresholds is `snap`: worse than a wire through depth. A
population that has learned which of its inputs co-vary — the checks — can
regenerate what it receives, and can tell when it has lost alignment.
"The beauty of the digital computer" here = clock + code + a referee.

## 8. Representation-dependent operations (008, C23 claimed)

For linear encoder E, E(u XOR v)=E(u) XOR E(v). Generally E(u AND v)≠E(u) AND E(v). Code membership is not sufficient for semantic correctness: projecting a componentwise encoded AND back into the code may yield a valid but wrong message, even with no noise. A scheduler can choose a representation per known operation. Soft XOR marginalizes two independent bit observations before a single Viterbi projection; independent decoding twice is usually more reliable because it preserves separate trellis evidence. In b008 selective scheduling reduces counted trellis transitions 37.5% for 48 XOR + 16 AND gates, not total time. The pipeline is balanced by fresh operands, so mixed AND stages can erase old errors; a stationary transmission depth law cannot directly describe this computation. Noise-dependent operation scheduling and discovery of the operators remain open.

**Seed correction (008):** preserve all original artifacts; corrected mixed-seed variants b004/b006 vary phase/period within cells and broadly reproduce the original conclusions. See C22.

## 9. Iterated learning: knowledge needs memory or teaching (009, C24–C25 claimed)

Re-learning the program from the data at every stage loses it at noise levels
where each individual learner usually succeeds. Loss is (nearly) absorbing — a
failed stage hands the next learner a worse stream — so survival is ≈ s^(D−1)
and a program has a half-life (≈30 stages at σ 1.2, ≈17 at 1.4, 2–4 at 1.6–1.8).
The failure mode is forgetting, not mutation (0 mutations; the discovery
abstains rather than guesses). A one-hop hint from the previous stage,
*validated* by the program's own parity health on the stage's own input,
restores survival to the level of a learner that simply remembers. In the
three-state picture: the program must be persisted somewhere — in the stage
(memory) or in the message between stages (teaching) — because the data alone
does not reliably carry it through noise.
