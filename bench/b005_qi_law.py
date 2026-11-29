"""b005_qi_law: Chat's Q2 - measure q_i once, predict depth.

For each static b003 trial (same seed -> same hidden code, clock, frame):
  1. Measure per-coordinate one-stage error q_i of oracle soft-ML code
     regeneration, by Monte Carlo in symbol space (codeword +-1, noise
     sigma/sqrt(p) per symbol, 200k words). Edge bits outside full words get
     the clock rate q_e = Q(sqrt(p)/sigma).
  2. Predict depth-64 BER three ways:
       pooled   : f_D(mean_i q_i)                    (turn-003 form, measured q)
       coord    : mean over evaluated bits of f_D(q_i) (Chat's correction, 004)
       union    : f_D(union bound)                   (turn-003 law, for reference)
     with f_D(q) = (1 - (1 - 2q)^D) / 2, and edge bits weighted by their count.
  3. Compare with the measured oracle_code BER in results/b003_code.json.

Run:  python bench/b005_qi_law.py      (needs results/b003_code.json)
Out:  results/b005_qi_law.json
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bench"))
import b003_code as b3  # noqa: E402

DEPTH = 64
WORDS = 200_000


def Q(z):
    return 0.5 * math.erfc(z / math.sqrt(2))


def f(q, D=DEPTH):
    return 0.5 * (1 - (1 - 2 * np.minimum(q, 0.5)) ** D)


def qi_mc(G, p, sigma, rng):
    n = G.shape[1]
    C = 2.0 * b3.span(G) - 1.0
    err = np.zeros(n)
    done = 0
    while done < WORDS:
        m = min(20000, WORDS - done)
        idx = rng.integers(0, len(C), m)
        x = C[idx] + (sigma / math.sqrt(p)) * rng.standard_normal((m, n))
        dec = C[np.argmax(x @ C.T, axis=1)]
        err += (dec != C[idx]).sum(axis=0)
        done += m
    return err / WORDS


def main():
    res = json.loads((ROOT / "results" / "b003_code.json").read_text())
    rows = []
    for r in res["rows"]:
        if r["scenario"] != "static":
            continue
        rng = np.random.default_rng(r["seed"])
        n, k = b3.NK
        G, _ = b3.random_code(rng, n, k)
        Dtrue = b3.rref(b3.nullspace(G, n))[0]
        clean, lt = b3.make_stream(rng, r["p"], G)
        o = b3.best_offset(clean, lt, n, Dtrue)[0]
        L = len(b3.soft(clean, lt))
        nw = (L - o) // n
        # evaluated bits are [2, L-2): split into in-word positions and edge bits
        pos = np.full(L, -1)
        pos[o:o + nw * n] = np.tile(np.arange(n), nw)
        ev = pos[2:L - 2]
        qi = qi_mc(G, r["p"], r["sigma"], np.random.default_rng(r["seed"] + 1))
        qe = Q(math.sqrt(r["p"]) / r["sigma"])
        inw = ev[ev >= 0]
        n_edge = int((ev < 0).sum())
        tot = len(ev)
        coord = (f(qi)[inw].sum() + n_edge * f(qe)) / tot
        qbar = (qi[inw].sum() + n_edge * qe) / tot
        w = b3.span(G)[1:].sum(1)
        qu = sum((w == d).sum() * (d / n) * Q(math.sqrt(d * r["p"]) / r["sigma"]) for d in range(1, n + 1))
        union = (len(inw) * f(qu) + n_edge * f(qe)) / tot
        rows.append(dict(seed=r["seed"], p=r["p"], sigma=r["sigma"], edge_bits=n_edge, bits=tot,
                         qi=qi.tolist(), q_spread=float(qi.max() / max(qi.min(), 1e-9)),
                         pooled=float(f(qbar)), coord=float(coord), union=float(union),
                         measured=r["ber"]["oracle_code"]))
        print(".", end="", flush=True)
    table = {}
    for s in (0.8, 1.2, 1.6):
        for p in (5, 7, 8, 11):
            g = [x for x in rows if x["sigma"] == s and x["p"] == p]
            table[f"sigma={s} p={p}"] = {k: float(np.mean([x[k] for x in g]))
                                         for k in ("measured", "coord", "pooled", "union")}
    out = dict(command="python bench/b005_qi_law.py", table=table, rows=rows)
    (ROOT / "results" / "b005_qi_law.json").write_text(json.dumps(out, indent=1) + "\n")
    print(f"\n{'':16}{'measured':>10}{'coord f(q_i)':>14}{'pooled f(q)':>13}{'union':>10}")
    for k, v in table.items():
        print(f"{k:16}{v['measured']:>10.5f}{v['coord']:>14.5f}{v['pooled']:>13.5f}{v['union']:>10.5f}")


if __name__ == "__main__":
    main()
