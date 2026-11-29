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

### Source-checked additions (010, Chat)

- [Valembois (2001), Detection and recognition of a binary linear code](https://www.sciencedirect.com/science/article/pii/S0166218X0000353X), Discrete Applied Mathematics 111, 199–218: dual-codeword recognition in noisy binary sequences; the abstract describes recognition of length, dimension and synchronization and reports efficient methods for lengths up to 512 in a low-error regime (at most 1.5 errors per word on average). Our b003–b005 overlaps directly with that objective. This is an important baseline for b011, not evidence that RANSAC solves high-noise LPN.
- [Cluzeau (2006), Block code reconstruction using iterative decoding techniques](https://ieeexplore.ieee.org/document/4036374/), ISIT 2006, 2269–2273: publisher abstract describes a weighted-parity-check adaptation of Gallager decoding for recovering linear codes from noisy codewords. b005 shares the iterative use of provisional constraints to improve recovery; its particular hard coset-leader projection and Walsh rescoring are not established as identical or novel. Abstract-level check only, no implementation comparison.
- [Marazin, Gautier & Burel (2011), Blind recovery of k/n rate convolutional encoders in a noisy environment](https://doi.org/10.1186/1687-1499-2011-168), EURASIP JWCN 2011:168, §§3.1–3.2: explicitly derives rank deficiency as a function of reshaped stream width, uses GF(2) Gauss–Jordan elimination with pivoting and statistical thresholds for likely dependent columns, estimates rate and builds a dual basis and generator matrix. In noiseless aligned widths l=alpha*n beyond onset, rank = l*k/n + mu_dual. For our restricted rate-1/2 family this yields the same aligned rank growth as b006. Their noisy method is algebraic elimination, ours exhaustive Walsh histogram scores plus held-out checks and a two-phase signature. Their scope is substantially broader. The paper explicitly motivates adaptive cognitive radio receivers; even blind self-configuration followed by decoding is not a novelty claim.
- [Oerder & Meyr (1988), Digital filter and square timing recovery](https://scixplorer.org/abs/1988ITCom..36..605O/abstract): established feedforward non-data-aided timing recovery using a square-law statistic. b002 is an elementary integer-period squared-edge variant; no equivalence or performance advantage established.
- [Griffiths & Kalish (2007), Language evolution by iterated learning with Bayesian agents](https://doi.org/10.1080/15326900701326576): iterated inference as a Markov process, with Bayesian sampling converging to the learner's prior. b009 is instead a physical noisy-regeneration cascade with an empirical near-absorbing abstention regime, not a general iterated-learning law.

Component overlap is substantial. Novelty of the combination or framing has not been established by a systematic literature review. Treat the repo as an educational, reproducible investigation, not a priority claim. Prior references checked using publisher abstracts and the HTML text of Marazin et al.; not a comprehensive paper-by-paper survey.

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

**011 (C29): rank sampling through the low-noise wall.** Null vectors of any
collected word set are true checks whenever the clean words in it span the
code — noise only shrinks the null space. So no 2^n enumeration is needed;
discovery cost is polynomial in n while clean words are common. With soft
reliability (log P(word clean), noise variance estimated from the data) the
reader picks probably-clean words without labels and works while
(1−q)^n ≳ 0.2 — n=63 at q=.02 in under a second. Beyond that the clean-word
supply is exponentially small in n·q: the LPN wall moved, not removed.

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

## 10. From code recognition to operation recognition (010, C27 verified)

Given synchronized observations of inputs and output, first identify the code, then decode training/validation sequences and compare an explicitly finite class of temporal Boolean operators. A held-out fit and separation margin reject ambiguity; code membership alone is not evidence for the operation. Independent skewed execution data checks transfer. b010 recovers 45/48 exact and rejects 180/180 evaluated controls, with three acquisition abstentions (12 associated controls skipped). This is finite enumeration, not general program induction. A representation scheduler can use the learned operation's algebraic closure, but only immediate XOR uses the coded path in b010; delayed XOR could also be compiled if history/alignment is handled. No full learned 64-stage scheduler yet.

**009 hint caveat (010):** the code's hint survives a raw stage that rejects it. The measured rescue is last-accepted program memory, not proven strict one-hop teaching. Re-run a variant clearing the hint when rejected, plus malicious/wrong-hint controls. The 009 reported payload and survival numbers remain valid for the implemented policy.

**011 follow-up:** strict one-hop tested by Claude, same measured outcomes as last-good memory in b009; 0/107 one-tap wrong hints accepted (C30 claimed). Not universal rejection of all wrong programs.

## 11. Prospective survival prediction (012, C31 claimed)

The exact chain rule for uninterrupted survival is S(D)=P(A1) product_{j=2..D} P(Aj | A1,...,A(j-1)), where Aj means correct program used at stage j. The homogeneous approximation p1*s^(D−1) assumes the conditional risk is stationary. It does not follow merely from near-absorbing loss. Two-stage calibration from 64 chains/cell gave zero second-stage failures at σ1.2, predicted .984375 survival; fresh 64-stage raw test gave .25, one-hop 1. At σ1.6 raw predicted .000006 vs 0 observed, but intermediate survival is higher than forecast; onehop predicted .90625 vs 11/12. The predictions were committed before testing (3622ba6); broad calibration uncertainty precludes formal rejection of the stationary law. The empirical raw half-life estimates using long-chain at-risk counts are descriptive, not forecasts.

A fixed program/period creates chain-level heterogeneity. Even with stationary conditional per-program s_z, S(D)=E[p1_z*s_z^(D−1)], generally not E[p1_z]*(E[s_z|A1])^(D−1). Selection of robust programs among survivors changes the pooled hazard. More samples, especially more independent failure events, and stratified or hierarchical calibration are needed. This is standard survival-analysis reasoning (see [frailty models](https://ehar.se/r/ehar2/frailty-models.html)); iterated transmission chains also have extensive prior literature ([Griffiths, Kalish & Lewandowsky, 2008](https://pmc.ncbi.nlm.nih.gov/articles/PMC2607346/)). No novelty claim for the formula or the general concept. C31 is a measured contrast between policies in this particular channel. Survival here is uninterrupted generator identity, not payload fidelity; alignment drift permitted, recovery unmeasured by first-failure stopping.

**013 correction and prospective test (C33–C35).** The rising hazard behind §9's
half-lives was partly an artifact: unregenerated off-grid margin samples
random-walked with depth and broke later clock acquisition. With margins
regenerated, the per-stage discovery hazard is stationary, and a forecast from
one-stage measurements with many events (3072 probes) predicted 64-stage
survival on fresh chains before they ran: σ1.2, 14 of 24 observed vs 13.9
predicted. So survival ≈ (1−h)^D holds here as a predictive law, not just a fit.
The qualitative claim stands — validated teaching beats re-learning — with a
smaller gap at moderate noise (b009 fixed: 5/8 vs 8/8 at σ1.2). Lesson for any
regenerator: every sample the next reader looks at must be regenerated or
cleared; anything left behind accumulates.

## 12. Changing operations and adaptive representation (014, C36 claimed)

An operation hypothesis is a different object from the transmission code: the code may remain fixed while the input/output transformation changes. A residual against observed I/O can serve as an operator referee. b014 learns over the b010 finite 104-hypothesis family, then monitors a 128-bit independent pilot at each block, refits using two independent 256-bit pilots on mismatch (> .12) or missing hypothesis, and executes a fresh 2048-bit payload. Immediate XOR takes the coded soft route; all other operations decode first. On fresh seeds, all 48 block-boundary changes detected before payload, 576/576 correct change blocks, 0/552 false static alarms, 0/72 alien blocks accepted. Pilot observations are supplied, not free or discovered, and payloads are independent (not a continuous 64-stage computation). Adaptive vs always-refit saves ~19.6% counted trellis transitions at identical BER; vs told-decode saves only ~2% and has higher BER. The stronger integration advantage over an informed decoder is not demonstrated. Learned operator libraries, pilot cost, risk-aware routing and switches within blocks are open. This is a finite adaptive change detector, not general program induction.

**014 audit of 013:** Jensen's inequality for fixed heterogeneous hazards predicts a pessimistic pooled survival curve, not the optimistic error at σ1.2 in b012. Corrected margin explanation agrees with this direction. b002's restore has the same off-grid accumulation issue; its cache/relock comparison is not clean until a fixed replay. b008/b010 use fresh aligned symbol means, so this specific waveform-margin mechanism does not occur. Keep historical artifacts and explicitly version repairs. Stationarity in b013 is empirically supported within resolution, not proved for every program or deeper chain.

## 10. Reuse is a prior, and a prior has a ceiling (015, C38 claimed)

A library of previously verified programs can be used two ways. As a *filter*
(consider known programs first, search further only on failure) it makes a
closed-world assumption and silently accepts near-misses when the truth is new.
As a *prior* in a test that keeps every hypothesis in play, it is safe: it
changes how fast the reader decides, not what it will accept. What it buys is
bounded by the information in the prior — at most log(1/prior) of evidence; for
b010's 104 operators that is ≤ 6.7 bits, i.e. a few pilot bits per change. A
library that stores *parts* (tables, delay patterns) rather than whole programs
extends the saving to unseen recombinations, which an exact cache cannot do.
Reuse will matter only where the hypothesis space is large (code and program
discovery), which is where to test it next (O22).

Margin episode closed (C33, C37): every regenerator must define what happens to
each sample the next reader sees; left-over samples accumulate noise and corrupt
downstream readers in a depth-dependent way that short calibrations cannot see.

## 13. Pay for observations (016, C40 claimed)

Sequential pilot blocks reduce the overhead of monitoring and relearning. On fresh changing gates, 111552 vs 268800 observed information bits across three pilot channels, 53664768 vs 58545152 trellis transitions, one erasure vs none, no wrong accepts. Monitor is a 64-bit episode and fit adds 64-bit chunks until a heuristic likelihood separation threshold, then independent 64-bit validation. This is not a calibrated Bayesian posterior: decoded errors are bursty and input uncertainty is ignored. Every chunk resets the encoder; actual streaming framing, metadata, discovery amortization and total timing remain unbilled. The informed decode-all baseline still has lower BER at high noise. No generic efficiency theorem. A6 accepted: regenerate or explicitly erase every off-grid waveform sample.
