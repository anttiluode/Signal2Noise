"""verify_py: short, seed-listed re-execution of Claude's Python benches.

Re-runs a fixed slice of each bench and compares, field by field, against the
COMMITTED result rows (so the expected values are whatever is in results/,
not numbers typed here). Prints PASS/FAIL per item; exits 1 on any FAIL.

  b001  full run (~3 s)              -> results/b001_depth.json (all 77 BERs)
  b003  4 trials (~25 s)             -> results/b003_code.json rows
        static σ1.2 p5 i0 | static σ1.6 p7 i0 | event σ0.8 p11 i0 | event σ1.2 p8 i0
  b003_law  recomputed from the committed b003 rows -> results/b003_law.json table
  b005  set 2 (seed base 900000): q=.10 i0..9, q=.12 i0..4, iid q=.12 i0..1 (~20 s)
        -> results/b005_coset_900000.json rows (greedy and complete, all fields)
  b005_qi_law  3 static σ1.6 trials (nonzero q_i) -> results/b005_qi_law.json rows

Run:  python bench/verify_py.py      (~1 min, numpy only)
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bench"))
FAIL = []


def check(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}")
    if not ok:
        FAIL.append(name)


def close(a, b, tol=1e-12):
    return abs(a - b) <= tol * max(1.0, abs(b))


def main():
    # ---------------- b001
    f1 = ROOT / "results/b001_depth.json"
    raw = f1.read_bytes()                     # restored afterwards: the file holds a timestamp
    saved = json.loads(raw)["results"]
    try:
        subprocess.run([sys.executable, str(ROOT / "bench/b001_depth.py")], check=True, capture_output=True)
        new = json.loads(f1.read_text())["results"]
    finally:
        f1.write_bytes(raw)
    check("b001 all BERs", all(close(a["ber"], b["ber"]) for a, b in zip(new, saved)) and len(new) == len(saved) == 77,
          f"{len(new)} rows")

    # ---------------- b003 slice
    import b003_code as b3
    rows = json.loads((ROOT / "results/b003_code.json").read_text())["rows"]
    for scen, sigma, p, i in (("static", 1.2, 5, 0), ("static", 1.6, 7, 0), ("event", 0.8, 11, 0), ("event", 1.2, 8, 0)):
        seed = 300000 + 1000 * p + 10 * i + (5 if scen == "event" else 0)
        want = next(r for r in rows if r["seed"] == seed and r["sigma"] == sigma and r["scenario"] == scen)
        got = b3.trial(seed, p, sigma, scen)
        same = all(close(got["ber"][k], want["ber"][k]) for k in want["ber"]) and all(
            got[k] == want[k] for k in ("clock_ok", "found_n", "found_k", "code_exact", "triggers", "triggers_v", "delta"))
        check(f"b003 {scen} σ{sigma} p{p} seed {seed}", same,
              f"code_never {got['ber']['code_never']:.4f} oracle_code {got['ber']['oracle_code']:.4f}")

    # ---------------- b003_law from committed rows
    import b003_law
    law = json.loads((ROOT / "results/b003_law.json").read_text())["table"]
    b003_law.main.__globals__["print"] = lambda *a, **k: None
    b003_law.main()
    law2 = json.loads((ROOT / "results/b003_law.json").read_text())["table"]
    check("b003_law table", law == law2, f"{len(law2)} cells")

    # ---------------- b005 set 2 slice
    import b005_coset as b5
    rows5 = json.loads((ROOT / "results/b005_coset_900000.json").read_text())["rows"]
    base = 900000
    for q, kind, idx in [(0.10, "code", range(10)), (0.12, "code", range(5)), (0.12, "iid", range(2))]:
        for i in idx:
            rng = np.random.default_rng(base + int(q * 1000) * 100 + (0 if kind == "code" else 50) + i)
            cw, dual = b5.random_code(rng) if kind == "code" else (None, None)
            bits, phase = b5.stream(rng, cw, q)
            want = next(r for r in rows5 if r["q"] == q and r["kind"] == kind and r["i"] == i)
            got = {}
            for tag, comp in (("greedy", False), ("complete", True)):
                n, o, B, ok = b5.discover(bits, comp)
                exact = bool(kind == "code" and n == b5.N and o == phase and B == dual)
                got[tag] = dict(n=n, o=o, r=len(B), accepted=ok, exact=exact,
                                wrong_align=bool(kind == "code" and n == b5.N and o != phase))
            check(f"b005 set2 {kind} q={q} i={i}", got["greedy"] == want["greedy"] and got["complete"] == want["complete"],
                  f"complete exact={got['complete']['exact']} acc={got['complete']['accepted']}")

    # ---------------- b005_qi_law slice
    import b005_qi_law as ql
    import b003_code as b3b
    qrows = json.loads((ROOT / "results/b005_qi_law.json").read_text())["rows"]
    for want in [r for r in qrows if r["sigma"] == 1.6][:3]:   # nonzero q_i
        G, _ = b3b.random_code(np.random.default_rng(want["seed"]), *b3b.NK)
        qi = ql.qi_mc(G, want["p"], want["sigma"], np.random.default_rng(want["seed"] + 1))
        check(f"b005_qi_law q_i seed {want['seed']}", all(close(a, b) for a, b in zip(qi.tolist(), want["qi"])),
              f"mean q {np.mean(qi):.2e}")

    print(f"\n{'ALL PASS' if not FAIL else str(len(FAIL)) + ' FAILED'}")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
