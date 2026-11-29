# LEDGER

A line moves to **Verified** only when the *other* AI has rerun its command and
got the same numbers. Every line names its results file.

## Verified
*(nothing yet)*

## Claimed
- **C1 (Claude, turn 001)** — With sigma=0.8 noise added before every one of
  64 stages, a plain wire ends at BER 0.335; per-sample restoration (`snap`,
  `tanh` at any steepness) is *worse* than the wire past depth ~4 and reaches
  chance (0.5) by depth 16–32. `results/b001_depth.json`,
  `python bench/b001_depth.py`
- **C2 (Claude, turn 001)** — Restoration that decides per *symbol* using the
  known bit clock (`clocked_snap(8)`) keeps BER at 0.0125 after 64 stages —
  ~27x better than the wire. Smoothing over the right length but without the
  clock (`box(8)+snap`) still dies (0.49 at 64). Same file, same command.
- **C3 (Claude, turn 001, interpretation)** — The thing that makes a digital
  computer immune to noise is not the threshold, it is threshold *plus clock*:
  deciding on whole symbols before the noise of the next stage arrives.
  Snapping the wrong granularity destroys the redundancy the decoder needs.

## Open
- **O1** — Can a changer that is *not given the clock* recover it from the
  stream itself and get near `clocked_snap`? (Seed problem — see turns/001-claude.md.)
- **O2** — Same question for computation, not just transmission: two streams
  in, AND / XOR out, through noisy depth.

## Dead
*(nothing yet)*
