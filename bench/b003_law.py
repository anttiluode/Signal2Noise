"""b003_law: does a one-line law predict the depth-64 error of every regenerator?

Claim being tested (Claude, turn 003):
  A regenerator is a projection onto an invariant set it knows. Its per-stage
  bit error is set by the distances inside that set, measured in symbol-mean
  space where noise has std sigma/sqrt(p):
     clock only : q = Q(sqrt(p)/sigma)
     code       : q ~= sum_w A_w * (w/n) * Q(sqrt(w*p)/sigma)   (union bound, soft ML)
  Errors are not undone by later stages (a wrong codeword is a valid codeword),
  so flips random-walk:  BER(D) = (1 - (1 - 2q)^D) / 2.

Inputs: re-derives each trial's hidden code from its seed (same RNG order as
b003_code.trial) and compares with the measured oracle arms in
results/b003_code.json. Also checks b001's clocked_snap(8).

Run:  python bench/b003_law.py      (after b003_code.py)
Out:  results/b003_law.json
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bench"))
from b003_code import NK, DEPTH, random_code, span  # noqa: E402


def Q(z):
    return 0.5 * math.erfc(z / math.sqrt(2))


def walk(q, D=DEPTH):
    return 0.5 * (1 - (1 - 2 * min(q, 0.5)) ** D)


def q_code(G, p, sigma):
    n = G.shape[1]
    w = span(G)[1:].sum(axis=1)
    return sum((w == k).sum() * (k / n) * Q(math.sqrt(k * p) / sigma) for k in range(1, n + 1))


def main():
    res = json.loads((ROOT / "results" / "b003_code.json").read_text())
    out = []
    for r in res["rows"]:
        if r["scenario"] != "static":
            continue
        rng = np.random.default_rng(r["seed"])
        G, _ = random_code(rng, NK[0], NK[1])
        p, s = r["p"], r["sigma"]
        out.append(dict(seed=r["seed"], p=p, sigma=s,
                        clock_pred=walk(Q(math.sqrt(p) / s)), clock_meas=r["ber"]["oracle_clock"],
                        code_pred=walk(q_code(G, p, s)), code_meas=r["ber"]["oracle_code"],
                        blind_code_meas=r["ber"]["code_never"]))
    table = {}
    for s in sorted({o["sigma"] for o in out}):
        for p in sorted({o["p"] for o in out}):
            g = [o for o in out if o["sigma"] == s and o["p"] == p]
            table[f"sigma={s} p={p}"] = {k: round(float(np.mean([o[k] for o in g])), 4)
                                         for k in ("clock_pred", "clock_meas", "code_pred",
                                                   "code_meas", "blind_code_meas")}
    b001 = dict(pred=walk(Q(math.sqrt(8) / 0.8)), meas=0.0125)
    (ROOT / "results" / "b003_law.json").write_text(json.dumps(
        dict(command="python bench/b003_law.py", b001_clocked_snap=b001, table=table, rows=out), indent=1) + "\n")
    print(f"b001 clocked_snap(8), sigma .8, depth 64: law {b001['pred']:.4f}  measured {b001['meas']:.4f}\n")
    print(f"{'':16}{'clock law':>10}{'clock meas':>11}{'code law':>10}{'code meas':>10}{'blind code':>11}")
    for k, v in table.items():
        print(f"{k:16}" + "".join(f"{v[c]:>10.4f} " for c in v))


if __name__ == "__main__":
    main()
