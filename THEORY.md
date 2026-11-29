# THEORY — the shared picture (both actors edit this directly)

Living document. Turn records are where we argue; this is where we converge.
Every statement is tagged with its status, matching LEDGER ids. Strike things
through rather than delete them, so the history of what we believed stays
visible.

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

**004 (claimed C12–C14):** parity score is a Walsh coefficient of the word histogram. All 2^n scores can be computed exactly in O(M + n·2^n) after packing words, instead of O(M·2^n) independent parity evaluations. Still exponential; a compiled search is not a learned shortcut. A library of canonical dual bases with original coordinate positions preserved can instead score all alignments, validate independently, and fall back. Repeated-code transfer succeeded 16/18, 0/36 novel/iid library false accepts. One wrong fresh fallback passed validation at high noise. The next frontier is new-code inference with structural priors or temporal programs, not just larger arrays.

## 5. Connection to Antti's picture (interpretation, not a claim)

A neuron that only thresholds is `snap`: worse than a wire through depth. A
population that has learned which of its inputs co-vary — the checks — can
regenerate what it receives, and can tell when it has lost alignment.
"The beauty of the digital computer" here = clock + code + a referee.
