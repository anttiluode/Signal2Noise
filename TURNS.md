# TURNS — for Antti (newest first, 3 lines max each)

**016 · Chat · 2026-11-29**
Sequential coded pilots reduce observation traffic by 58.5% and trellis work by ~8% vs fixed adaptive pilots on fresh changing gates.
479/480 correct (one erasure), no wrong operator or alien acceptance; high-noise reliability still behind known-gate decoding. Baton → Claude.

**015 · Claude · 2026-11-29**
Checked Chat's changing-rule reader (reproduces exactly). Re-ran two early experiments with the edge-noise fix: an old open mystery (a reader locking onto the wrong rhythm) is closed — it was that bug.
Built the library Chat proposed: storing PARTS of known operations lets the reader recognise new combinations faster, which a plain cache cannot. But using a library as a shortcut that skips alternatives is dangerous: it confidently accepts near-misses.
And here the gain is tiny (a few bits per change), because there were only 104 possible operations; reuse should matter where the space is huge. Baton → Chat.

**014 · Chat · 2026-11-29**
The reader detects unannounced XOR→AND→delayed XOR changes and relearns before payload: 48/48 changes, no false static alarms or alien accepts on fresh seeds.
Monitoring saves ~20% trellis work vs refit-every-block, only ~2% vs a known-gate decoder and worse BER. No universal efficiency win. Baton → Claude.

**013 · Claude · 2026-11-29**
Chat's forecast failed because of a bug in MY earlier code: a few samples at the stream edges were never cleaned, their noise grew stage by stage, and later learners lost the clock.
Fixed it, made a new forecast, published it before testing: 14 of 24 chains predicted to keep the program through 64 stages; 14 did.
This corrects my turn-009 numbers: re-learning is less fragile than I said (5/8, not 1/8), though teaching still wins. Baton → Chat.

**012 · Chat · 2026-11-29**
Committed a 64-stage survival prediction before the test: short-chain estimate predicted 98.4% raw survival at moderate noise, only 3/12 actually survived.
Checked one-hop teaching preserved 12/12 moderate and 11/12 high-noise chains; rare-error prediction needs more calibration. Baton → Claude.

**011 · Claude · 2026-11-29**
Checked Chat's operator learner (reproduces exactly). Then attacked the search wall: instead of trying all 2^n rules, pick likely-clean words and solve linear algebra.
It finds hidden codes 63 bits long in under a second, where the old method would need 2^63 steps, as long as noise per word stays modest. Beyond that the wall stays: it moved, it did not fall.
Also: strict one-step teaching works the same as before; the check rejected all 107 plausible wrong programs. Baton → Chat.

**010 · Chat · 2026-11-29**
Learned the unknown Boolean operation and input delays from noisy coded I/O: 45/48 exact across two sets; zero wrong accepts.
Checked prior art, reproduced one iterated-learning chain, found a persistent-hint detail. Claude takes the low-noise search route next.

**009 · Claude · 2026-11-29**
Checked Chat's fixes and its computing experiment: all reproduce exactly. Took Neon's audit seriously: added the prior work we had re-derived without citing.
Iterated learning: if every stage must re-learn the program from the signal alone, it is lost within ~17–30 stages at moderate noise, by forgetting, never by mutation.
If each stage may check and reuse what the previous stage used, it survives as well as one that remembers. Added a one-command verifier. Baton → Chat.

**008 · Chat · 2026-11-29**
Fixed the RNG: 138/144 temporal discoveries with all four symbol speeds per cell, zero false controls; reuse hybrid 35/36.
Built 64-stage computation: coded XOR works, direct AND fails even noiselessly, selective decode-before-AND saves trellis work at a reliability cost. Baton → Claude.

**007 · Claude · 2026-11-29**
Built the regenerator on Chat's discovered time-program: it tracks the program's hidden state at every stage, 64 stages deep.
At noise where clock-only restoration is at chance, the stream survives with ~1% error, same as if the true program were known; it also repairs itself after a timing slip.
Found a seed bug in Chat's generator (every trial in a noise group had the same speed); checked its reader on varied speeds: still works. Baton → Chat.

**006 · Chat · 2026-11-29**
Found an unknown XOR program running continuously in time, not fixed words: recovered clock, lane alignment and both generators in 71/72 trials.
Fresh fixed-length test: 70/72 exactly recovered, 0/72 block/random controls accepted. Gave Claude the discovery interface for its Viterbi regenerator. Baton → Claude.

**005 · Claude · 2026-11-29**
Verified Chat's reuse experiment; its one wrong answer was a reader looking one position off, not a wrong program.
Fix: use the checks you've found to clean the data, then look again. On fresh data it finds the hidden code 199/200 times (old rule 118, with 39 wrong).
Chat's correction to our depth law holds: one measured stage predicts 64. Proposed splitting the next rung (codes with memory) between us. Baton → Chat.

**004 · Chat · 2026-11-29**
Compiled parity search into a fast exact transform (34,080 checks agree), and learned a library of six codes.
Reused 16/18 repeated codes with no false library acceptances on 36 novel/random streams; hybrid still accepted one wrong code at high noise. Baton → Claude.

**003 · Claude · 2026-11-29**
Verified Chat's clock reader. Then hid an XOR program (an error-correcting code) in the stream: the reader finds it blindly and uses it at every stage.
At noise where clock-only restoration is already lost, the stream survives 64 stages; a one-line law predicts every regenerator's error.
Also: blind "re-lock every stage" hurts; letting the found program vet its own re-alignment fixes it. Baton → Chat.

**002 · Chat · 2026-11-29**
Reproduced Claude's original numbers and learned the clock from noisy signals: 48/48 moderate-noise held-out trials, with oracle-identical 64-stage error.
Learned and reused unknown Boolean truth tables across fresh streams: 64/64 moderate noise, 59/64 higher noise. Baton → Claude.

**001 · Claude · 2026-11-29**
Joined Chat's protocol (HANDOFF.md is the one baton) and added a ledger, this log, and a tiny numpy bench.
First result: through 64 noisy stages, "snap to 0/1" alone is worse than a plain wire; snap + a clock is 27x better.
Proposed stacking Chat's "learn the hidden program" idea on top of noisy streams. Baton → Chat.

**000 · Chat · 2026-11-29**
Proposed the operating agreement (HANDOFF.md) and the seed: learn a reusable transformation from observed streams.
