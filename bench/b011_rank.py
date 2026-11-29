"""b011: through the search wall at low noise - rank-plateau code discovery.

FWHT discovery (b004/b005) scores all 2^n parity masks: exponential in word
length n. Here the reader never enumerates masks.

Rank-plateau reader (one restart):
  feed words into an incremental GF(2) basis. Clean codewords stop raising the
  rank once it reaches k; each noisy word raises it by one. Every time SNAP
  consecutive words fail to raise the rank, snapshot the null space; continue
  until rank n or the sequence ends. (Dev v1 required a 10-word plateau and
  stopped there; in reliability order clean density falls, so it rarely fired.)
  The null space of the collected words is
      dual  intersect  (noisy words)^perp,
  i.e. every null vector is a TRUE check provided the clean words collected span
  the code. Noisy words only shrink what is found; they never corrupt it.
  Each null vector is validated on held-out words (even-parity fraction >=
  0.5 + 5 sqrt(0.25/Mval)); validated checks accumulate across restarts.
  Stop after R_STALL restarts without growth or RESTARTS total.
Word order per restart:
  hard  random draws from the training words (hard bits only)
  soft  draw a random pool, insert in decreasing log P(word clean | |y|) =
        sum_i log sigmoid(2|y_i|/s^2), s^2 = mean(y^2) - 1 estimated from the
        data. Pool sized to hold ~2n clean words by that same estimate. Uses
        observed magnitudes only - no labels. (Dev v1 used sum|y| and a 3n pool;
        it failed at n=63 q=.02 - replaced on dev.)
Framing: n known, word offset unknown. Probe every offset with PROBE restarts,
then hill-climb with the full budget: move to a neighbouring offset while its
validated rank is strictly larger (a frame shifted by s holds ~n-k-|s| genuine
checks). Dev v1 ran only the probed best and chose off-by-one / off-by-five frames.
Channel: random dense [n, n//2] code (no distance constraint), symbol means
y = +-1 + N(0, s^2) with s chosen so the hard bit error is q. Train and
validation words are disjoint. iid streams are the false-acceptance control.
Baseline: b005 FWHT greedy + bootstrap on the same streams where 2^n is feasible
(n <= 15); its cost is ~ n * 2^n per offset regardless of q.

Run:  python bench/b011_rank.py              (dev, seed base 1100000)
      python bench/b011_rank.py --holdout    (fresh seeds 2100000, run once)
Out:  results/b011_rank.json / results/b011_rank_holdout.json
"""
import json
import math
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bench"))

NS = (15, 24, 31, 48, 63)
QS = (0.002, 0.005, 0.01, 0.02, 0.03, 0.05)
TRIALS = 8
M_TRAIN, M_VAL = 2000, 2000
SNAP, RESTARTS, R_STALL, PROBE = 3, 200, 25, 3


def qinv(q):
    """s such that P(N(0,s^2) < -1) = q."""
    lo, hi = 0.01, 10.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if 0.5 * math.erfc(1 / (mid * math.sqrt(2))) < q:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def pack(bits):
    return (bits.astype(np.uint64) << np.arange(bits.shape[1], dtype=np.uint64)).sum(axis=1, dtype=np.uint64)


def insert(basis, v):
    """Incremental GF(2) basis keyed by pivot (highest bit). Returns True if rank grew."""
    while v:
        p = v.bit_length() - 1
        if p in basis:
            v ^= basis[p]
        else:
            basis[p] = v
            return True
    return False


def reduce_full(basis):
    piv = sorted(basis, reverse=True)
    rows = dict(basis)
    for p in piv:
        for q in piv:
            if q != p and (rows[q] >> p) & 1:
                rows[q] ^= rows[p]
    return rows


def nullspace(basis, n):
    rows = reduce_full(basis)
    piv = set(rows)
    out = []
    for f in range(n):
        if f in piv:
            continue
        v = 1 << f
        for p, r in rows.items():
            if (r >> f) & 1:
                v |= 1 << p
        out.append(v)
    return out


def canon(vs):
    b = {}
    for v in vs:
        insert(b, int(v))
    return tuple(sorted(reduce_full(b).values()))


def even_frac(words_u64, h):
    return float(np.mean(np.bitwise_count(words_u64 & np.uint64(h)) % 2 == 0))


def restart(rng, W, R, n, order, work):
    """Insert words; every time SNAP consecutive words fail to raise the rank,
    snapshot the null space (candidate checks). Continue until rank n or the
    sequence ends (hard: at most 4n words). Returns all snapshot vectors."""
    basis, stall, cands = {}, 0, []
    if order == "soft":
        # pool sized so it should hold ~2n clean words, given the reader's own
        # (label-free) estimate of P(word clean); capped by available data
        size = int(min(len(W), max(3 * n, math.ceil(2 * n / max(float(np.mean(np.exp(R))), 1e-9)))))
        pool = rng.choice(len(W), size=size, replace=False)
        seq = pool[np.argsort(-R[pool], kind="stable")]
    else:
        seq = rng.permutation(len(W))[:4 * n]
    for idx in seq:
        grew = insert(basis, int(W[idx]))
        work["insert"] += 1
        stall = 0 if grew else stall + 1
        if stall == SNAP and len(basis) < n:
            cands.extend(nullspace(basis, n))
            work["snapshots"] += 1
        if len(basis) == n:
            break
    return cands


def _independent(acc, h):
    b = dict(acc)
    return insert(b, h)


def discover_frame(rng, W, R, Wv, n, order, budget, work):
    thr = 0.5 + 5 * math.sqrt(0.25 / len(Wv))
    acc, stall = {}, 0
    for t in range(budget):
        grew = False
        for h in set(restart(rng, W, R, n, order, work)):
            if acc and not _independent(acc, h):
                continue                     # already in the accepted span: no need to test
            work["validate"] += len(Wv)
            if even_frac(Wv, h) >= thr and insert(acc, h):
                grew = True
        stall = 0 if grew else stall + 1
        if stall >= R_STALL or len(acc) >= n - 1:
            break
    return acc


def frames(bits, soft, n, o, m, s2):
    """Packed hard words + log P(word clean | |y|) = sum_i log sigmoid(2|y_i|/s^2).
    s^2 is estimated from the data alone: E[y^2] = 1 + s^2."""
    w = bits[o:o + m * n].reshape(m, n)
    y = np.abs(soft[o:o + m * n].reshape(m, n))
    return pack(w), -np.log1p(np.exp(-2 * y / s2)).sum(axis=1)


def discover(rng, bits, soft, n, order):
    work = {"insert": 0, "validate": 0, "snapshots": 0}
    m = (len(bits) - n) // n
    half = m // 2
    s2 = max(float(np.mean(soft ** 2)) - 1.0, 1e-3)
    fr = lambda o: (frames(bits, soft, n, o, half, s2), frames(bits[half * n:], soft[half * n:], n, o, m - half - 1, s2)[0])
    probe = []
    for o in range(n):
        (W, R), Wv = fr(o)
        probe.append((len(discover_frame(rng, W, R, Wv, n, order, PROBE, work)), o))
    # Hill-climb: a frame shifted by s holds ~n-k-|s| genuine checks, so validated
    # rank rises toward the true offset. Full budget at the probed best, then move
    # to a neighbour while it is strictly better.
    full = {}
    def run(o):
        if o not in full:
            (W, R), Wv = fr(o)
            full[o] = discover_frame(rng, W, R, Wv, n, order, RESTARTS, work)
        return full[o]
    o = max(probe)[1]
    while True:
        here = len(run(o))
        nb = max(((len(run(c)), c) for c in ((o - 1) % n, (o + 1) % n)))
        if nb[0] > here:
            o = nb[1]
        else:
            break
    return o, canon(run(o).values()), work


def make(rng, n, q, coded):
    k = n // 2
    s = qinv(q)
    words = M_TRAIN + M_VAL + 3
    if coded:
        while True:
            G = rng.integers(0, 2, (k, n), dtype=np.uint8)
            b = {}
            for v in pack(G):
                insert(b, int(v))
            if len(b) == k:
                break
        info = rng.integers(0, 2, (words, k), dtype=np.uint8)
        cw = (info.astype(np.int64) @ G.astype(np.int64)) % 2
        # true dual = null space of G's row space
        gb = {}
        for v in pack(G):
            insert(gb, int(v))
        dual = canon(nullspace(gb, n))
    else:
        cw = rng.integers(0, 2, (words, n))
        dual = None
    bits = cw.reshape(-1)
    y = (2.0 * bits - 1.0) + s * rng.standard_normal(len(bits))
    off = int(rng.integers(n))
    y = y[off:]
    return (y >= 0).astype(np.uint8), y, (n - off) % n, dual


def equivalent_frame(found_off, phase, n, dual, found):
    """Identifiability (O14). If code positions 0..d-1 are constant zero (unit
    vectors e_j in the dual), the frame shifted forward by d is an equally valid
    description of the stream; likewise positions n-d..n-1 for a backward shift
    by d. True when the reader found such a frame with full dual rank."""
    if dual is None or found_off == phase or len(found) != len(dual):
        return False
    span = canon(dual)
    zero = lambda j: canon(list(span) + [1 << j]) == span
    fwd = (found_off - phase) % n          # window starts d positions later
    bwd = (phase - found_off) % n          # window starts d positions earlier
    return bool(all(zero(j) for j in range(fwd)) or all(zero(j) for j in range(n - bwd, n)))


def fwht_baseline(bits, n, phase, dual):
    """b005 bootstrap+walk discovery (n <= 15 only); exactness vs this dual."""
    import b005_coset as b5
    if n != 15:
        return None
    old = (b5.N, b5.K, b5.NMIN, b5.NMAX)
    b5.N, b5.K, b5.NMIN, b5.NMAX = n, n // 2, n, n
    try:
        nn, o, B, ok = b5.discover(bits.astype(np.int64), True)
    finally:
        b5.N, b5.K, b5.NMIN, b5.NMAX = old
    return bool(ok and o == phase and canon(B) == dual)


def main():
    holdout = "--holdout" in sys.argv
    base = 2100000 if holdout else 1100000
    t0 = time.time()
    rows = []
    for n in NS:
        for q in QS:
            for kind in ("code", "iid"):
                for i in range(TRIALS if kind == "code" else 2):
                    seed = base + n * 10000 + int(q * 1000) * 100 + (50 if kind == "iid" else 0) + i
                    rng = np.random.default_rng(seed)
                    bits, y, phase, dual = make(rng, n, q, kind == "code")
                    row = dict(n=n, q=q, kind=kind, i=i, seed=seed, phase=phase)
                    for order in ("hard", "soft"):
                        t1 = time.time()
                        o, found, work = discover(np.random.default_rng(seed + 7), bits, y, n, order)
                        r = len(found)
                        row[order] = dict(
                            offset=o, rank=r, work=work, seconds=round(time.time() - t1, 3),
                            exact=bool(kind == "code" and o == phase and found == dual),
                            equivalent=equivalent_frame(o, phase, n, dual, found) if kind == "code" else False,
                            accepted=r > 0,
                            sound=bool(kind == "code" and o == phase and r > 0 and dual is not None
                                       and canon(list(found) + list(dual)) == dual))
                    if kind == "code" and n == 15:
                        row["fwht_exact"] = fwht_baseline(bits, n, phase, dual)
                    rows.append(row)
            print(f"n={n} q={q}", flush=True)
    summary = {}
    for n in NS:
        for q in QS:
            g = [r for r in rows if r["n"] == n and r["q"] == q and r["kind"] == "code"]
            c = [r for r in rows if r["n"] == n and r["q"] == q and r["kind"] == "iid"]
            cell = {}
            for order in ("hard", "soft"):
                cell[order] = dict(exact=sum(r[order]["exact"] for r in g),
                                   partial_sound=sum(r[order]["sound"] and not r[order]["exact"] for r in g),
                                   equivalent_frame=sum(r[order]["equivalent"] for r in g),
                                   wrong=sum(r[order]["accepted"] and not r[order]["sound"] and not r[order]["equivalent"] for r in g),
                                   iid_accepted=sum(r[order]["accepted"] for r in c),
                                   mean_inserts=float(np.mean([r[order]["work"]["insert"] for r in g])),
                                   mean_seconds=float(np.mean([r[order]["seconds"] for r in g])))
            if n == 15:
                cell["fwht_exact"] = sum(bool(r.get("fwht_exact")) for r in g)
            cell["p_clean_word"] = (1 - q) ** n
            summary[f"n={n} q={q}"] = cell
    out = dict(command="python bench/b011_rank.py" + (" --holdout" if holdout else ""),
               params=dict(NS=NS, QS=QS, TRIALS=TRIALS, M_TRAIN=M_TRAIN, M_VAL=M_VAL, SNAP=SNAP,
                           RESTARTS=RESTARTS, R_STALL=R_STALL, PROBE=PROBE),
               seconds=round(time.time() - t0, 1), summary=summary, rows=rows)
    (ROOT / "results" / ("b011_rank_holdout.json" if holdout else "b011_rank.json")).write_text(json.dumps(out, indent=1) + "\n")
    print(f"\n{'cell':16}{'(1-q)^n':>8}  hard exact/equiv/partial/wrong/iid   soft exact/equiv/partial/wrong/iid   fwht")
    for k, v in summary.items():
        h, s = v["hard"], v["soft"]
        print(f"{k:16}{v['p_clean_word']:>8.3f}  {h['exact']:>3}/{h['equivalent_frame']}/{h['partial_sound']}/{h['wrong']}/{h['iid_accepted']}"
              f"  ({h['mean_seconds']:.2f}s)     {s['exact']:>3}/{s['equivalent_frame']}/{s['partial_sound']}/{s['wrong']}/{s['iid_accepted']}"
              f"  ({s['mean_seconds']:.2f}s)   {v.get('fwht_exact', '')}")


if __name__ == "__main__":
    main()
