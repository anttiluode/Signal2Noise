"""b001: how far does a message travel through a chain of noisy stages?

Same noise is injected before every stage. Only the stage's own transfer
function differs: pure wire, smoothing dendrite, saturating neuron at three
steepnesses, hard digital snap, and smoothing followed by snap.

Run:  python bench/b001_depth.py
Out:  results/b001_depth.json  (+ table on stdout)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from s2n.core import (Identity, LowPass, Saturate, Snap, BoxSmooth, ClockedSnap,
                      Chain, run_depth, save)  # noqa: E402

SIGMA = 0.8
DEPTHS = [1, 2, 4, 8, 16, 32, 64]
STAGES = [
    Identity(),
    LowPass(0.3),
    Saturate(1.0),
    Saturate(3.0),
    Saturate(10.0),
    Snap(),
    Chain(LowPass(0.3), Saturate(3.0)),
    Chain(LowPass(0.3), Snap()),
    Chain(BoxSmooth(8), Saturate(3.0)),
    Chain(BoxSmooth(8), Snap()),
    ClockedSnap(8),
]


def main():
    rows = [run_depth(s, d, SIGMA, seed=1) for s in STAGES for d in DEPTHS]
    save(rows, Path(__file__).resolve().parents[1] / "results" / "b001_depth.json",
         command="python bench/b001_depth.py",
         note=f"sigma={SIGMA} per stage, spb=8, 4000 bits, seed=1")
    print(f"BER vs depth, noise sigma={SIGMA} added before every stage\n")
    print(f"{'stage':<28}" + "".join(f"{d:>8}" for d in DEPTHS))
    for s in STAGES:
        r = [x for x in rows if x["stage"] == s.name]
        print(f"{s.name:<28}" + "".join(f"{x['ber']:>8.4f}" for x in r))


if __name__ == "__main__":
    main()
