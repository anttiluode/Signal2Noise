"""b003: discover the stream's hidden XOR program, then use it to regenerate.

Ladder of restoration, each rung = projecting onto an invariant the reader knows:
  snap          -> {+-1} per sample
  clock         -> piecewise-constant symbols   (b001/b002)
  clock + code  -> codewords of a hidden linear code (this bench)

The sender streams words of a hidden random binary [15,7] code (a fresh random
generator per trial, min distance >= 4 by rejection), NRZ at an unknown integer
period/phase, starting mid-word. The reader is given nothing but the noisy
stream. It (1) acquires the symbol clock with Chat's b002 `acquire`, (2) finds
word length n and word phase by exhaustive search over parity checks h in
GF(2)^n (the dual code), (3) builds the codebook as the null space of the found
checks, (4) regenerates by soft maximum-likelihood decoding at every stage.

The found checks double as a health monitor: the fraction of words whose hard
decisions satisfy every check. Policies for when to reacquire alignment:
  never     : acquire once at stage 0
  triggered : reacquire clock + word phase only when health drops significantly
              below its stage-0 baseline (the code itself is KEPT, not re-searched)
  always    : reacquire clock + word phase every stage (code kept)

Scenarios: static, and an `event` where the whole stream is delayed by a random
1..p-1 samples before stage 32 (a stage adding latency). Static runs double as
false-trigger controls.

Run:  python bench/b003_fixed.py   (b003_code.py + margin fix in emit; Claude turn 015)
Out:  results/b003_fixed.json
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bench"))
from b002_blind import acquire  # noqa: E402  (Chat's weighted edge-contrast reader)

N = 60000
DEPTH = 64
EVENT_STAGE = 32
NK = (15, 7)
NMIN, NMAX = 5, 15
MAXWORDS = 300


# ------------------------------------------------------------------ GF(2)

def rref(A):
    A = (np.asarray(A, np.uint8) % 2).copy()
    r, piv = 0, []
    rows, cols = A.shape
    for c in range(cols):
        if r == rows:
            break
        nz = np.nonzero(A[r:, c])[0]
        if len(nz) == 0:
            continue
        p = nz[0] + r
        A[[r, p]] = A[[p, r]]
        others = np.nonzero(A[:, c])[0]
        others = others[others != r]
        A[others] ^= A[r]
        piv.append(c)
        r += 1
    return A[:r], piv


def rank(A):
    return 0 if len(A) == 0 else len(rref(A)[1])


def nullspace(D, n):
    """Basis of {c in GF(2)^n : D c = 0}."""
    if len(D) == 0:
        return np.eye(n, dtype=np.uint8)
    R, piv = rref(D)
    basis = []
    for f in (c for c in range(n) if c not in piv):
        v = np.zeros(n, np.uint8)
        v[f] = 1
        for i, pc in enumerate(piv):
            v[pc] = R[i, f]
        basis.append(v)
    return np.array(basis, np.uint8).reshape(-1, n)


def span(B):
    k = len(B)
    coef = ((np.arange(2 ** k)[:, None] >> np.arange(k)) & 1).astype(np.uint8)
    return (coef @ B) % 2


def to_int(V):
    return V.astype(np.int64) @ (1 << np.arange(V.shape[1]))


def random_code(rng, n, k, dmin=4):
    while True:
        G = rng.integers(0, 2, (k, n)).astype(np.uint8)
        if rank(G) < k:
            continue
        w = span(G)[1:].sum(1)
        if w.min() >= dmin:
            return G, int(w.min())


# ------------------------------------------------------------------ stream

def make_stream(rng, p, G):
    k, n = G.shape
    need = N // p + 3
    info = rng.integers(0, 2, (need // n + 3, k)).astype(np.uint8)
    bits = ((info @ G) % 2).ravel()
    off = int(rng.integers(n))
    bits = bits[off:off + need]
    a = int(rng.integers(p))
    return 2.0 * bits[(np.arange(N) - a) // p + 1] - 1.0, (p, a)


def delay(x, d):
    return np.concatenate([np.zeros(d), x[:-d]])


def soft(x, lock):
    p, a = lock
    m = (len(x) - a) // p
    return x[a:a + m * p].reshape(m, p).mean(axis=1)


def emit(x, lock, symbols):
    p, a = lock
    out = x.copy()
    out[a:a + len(symbols) * p] = np.repeat(symbols, p)
    # MARGIN FIX (b003_fixed, Claude turn 015): zero the off-grid samples, which
    # b003 left noisy; their noise random-walked and fed the edge reader (O6).
    out[:a] = 0.0
    out[a + len(symbols) * p:] = 0.0
    return out


def words(b, frame):
    n, o = frame
    m = (len(b) - o) // n
    return b[o:o + m * n].reshape(m, n)


# ------------------------------------------------------------------ reader

def find_code(bits):
    """Exhaustive dual-code search over word length n and word phase o.

    For every nonzero h in GF(2)^n, score = fraction of words with even parity
    on h. True checks score near 1 (minus noise), others near 0.5. A greedy
    basis is grown from top-scoring h, accepting a vector only if most of the
    span it creates is also high-scoring (true duals are closed subspaces,
    false positives are isolated). Framing = argmax of r/n, ties -> smaller n.
    """
    best, visits = None, 0
    for n in range(NMIN, NMAX + 1):
        H = ((np.arange(1, 2 ** n)[:, None] >> np.arange(n)) & 1).astype(np.float32)
        for o in range(n):
            m = min((len(bits) - o) // n, MAXWORDS)
            W = bits[o:o + m * n].reshape(m, n).astype(np.float32)
            score = 1.0 - ((W @ H.T) % 2).mean(axis=0)
            visits += m * (2 ** n - 1)
            hi = 0.5 + 4.5 * 0.5 / np.sqrt(m)
            lo = 0.5 + 2.5 * 0.5 / np.sqrt(m)
            B = np.zeros((0, n), np.uint8)
            for idx in np.argsort(-score):
                if score[idx] < hi or len(B) >= n - 1:
                    break
                cand = np.vstack([B, H[idx].astype(np.uint8)])
                if rank(cand) == len(B):
                    continue
                sp = to_int(span(cand)[1:])
                if np.mean(score[sp - 1] >= lo) >= 0.8:
                    B = cand
            key = (len(B) / n, -n)
            if best is None or key > best[0]:
                best = (key, n, o, rref(B)[0] if len(B) else B)
    _, n, o, D = best
    return (n, o), D, visits


def codebook(D, n):
    C = span(nullspace(D, n))
    return 2.0 * C - 1.0  # +-1 rows


def health(y, lock, frame, D):
    W = words((soft(y, lock) >= 0).astype(np.uint8), frame)
    return float(np.mean(((W @ D.T) % 2).sum(axis=1) == 0)), len(W)


def best_offset(y, lock, n, D):
    hs = [health(y, lock, (n, o), D)[0] for o in range(n)]
    return int(np.argmax(hs)), len(soft(y, lock)) * len(D)


def restore_clock(y, lock):
    return y if lock is None else emit(y, lock, np.where(soft(y, lock) >= 0, 1.0, -1.0))


def restore_code(y, lock, frame, Cpm):
    s = soft(y, lock)
    out = np.where(s >= 0, 1.0, -1.0)
    n, o = frame
    S = words(s, frame)
    idx = np.argmax(S @ Cpm.T, axis=1)
    out[o:o + len(S) * n] = Cpm[idx].ravel()
    return emit(y, lock, out)


# ------------------------------------------------------------------ one trial

ARMS = ("wire", "oracle_clock", "blind_clock_never", "blind_clock_always",
        "code_never", "code_triggered", "code_always",
        "code_triggered_v", "code_always_v", "oracle_code")
# *_v arms (added after the first run, turn 003): on relock, candidate alignments
# (edge reader's lock + every phase of the kept period, each with its best word
# offset) are scored by the KEPT code's parity health; the current alignment is
# replaced only by a strictly healthier one.
# The unverified arms are left exactly as first run, as evidence.


def trial(seed, p, sigma, scenario):
    rng = np.random.default_rng(seed)
    n, k = NK
    G, dmin = random_code(rng, n, k)
    Dtrue = rref(nullspace(G, n))[0]
    Ctrue = 2.0 * span(G) - 1.0
    clean, lock_true = make_stream(rng, p, G)
    delta = int(rng.integers(1, p)) if scenario == "event" else 0

    x = {a: clean.copy() for a in ARMS}
    st = {a: {} for a in ARMS}
    work = dict.fromkeys(ARMS, 0)
    triggers = {a: [] for a in ARMS}
    rejected = {a: 0 for a in ARMS}
    disc = {}
    truth_clean = clean
    lt = lock_true
    ft = (n, best_offset(clean, lt, n, Dtrue)[0])

    for d in range(DEPTH):
        if delta and d == EVENT_STAGE:
            for a in ARMS:
                x[a] = delay(x[a], delta)
            truth_clean = delay(truth_clean, delta)
            lt = (p, (lock_true[1] + delta) % p)
            ft = (n, best_offset(truth_clean, lt, n, Dtrue)[0])
        noise = sigma * rng.standard_normal(N)
        for a in ARMS:
            y = x[a] + noise
            s = st[a]
            if a == "wire":
                pass
            elif a == "oracle_clock":
                y = restore_clock(y, lt)
            elif a == "oracle_code":
                y = restore_code(y, lt, ft, Ctrue)
            elif a.startswith("blind_clock"):
                if d == 0 or a.endswith("always"):
                    s["lock"], w = acquire(y, "weighted")
                    work[a] += w
                y = restore_clock(y, s["lock"])
            else:  # code arms
                if d == 0:
                    if not disc:
                        lock, w = acquire(y, "weighted")
                        disc.update(lock=lock, acq=w)
                        if lock is not None:
                            frame, D, v = find_code((soft(y, lock) >= 0).astype(np.uint8))
                            disc.update(frame=frame, D=D, search=v,
                                        Cpm=codebook(D, frame[0]) if len(D) else None)
                            disc["h0"], disc["m"] = health(y, lock, frame, D) if len(D) else (None, 0)
                    s.update(lock=disc["lock"], frame=disc.get("frame"))
                    work[a] += disc["acq"] + disc.get("search", 0)
                elif disc.get("Cpm") is not None:
                    redo = a.startswith("code_always")
                    if a.startswith("code_triggered"):
                        h, m = health(y, s["lock"], s["frame"], disc["D"])
                        work[a] += m * len(disc["D"])
                        h0 = disc["h0"]
                        if h < h0 - 4 * np.sqrt(max(h0 * (1 - h0), 1e-4) / m) - 0.02:
                            redo = True
                            triggers[a].append(d)
                    if redo:
                        lock, w = acquire(y, "weighted")
                        work[a] += w
                        if lock is not None:
                            o, v = best_offset(y, lock, s["frame"][0], disc["D"])
                            work[a] += v
                            new = (lock, (s["frame"][0], o))
                            if a.endswith("_v"):
                                # Program-driven relock: candidates are the edge
                                # reader's lock plus every phase of the KEPT period;
                                # the kept code scores each (phase, word offset).
                                nn, D = s["frame"][0], disc["D"]
                                ho, m = health(y, s["lock"], s["frame"], D)
                                best = (ho, s["lock"], s["frame"])
                                cands = {lock} | {(s["lock"][0], ph) for ph in range(s["lock"][0])}
                                for c in cands:
                                    oc, v = best_offset(y, c, nn, D)
                                    hc, _ = health(y, c, (nn, oc), D)
                                    work[a] += v + m * len(D)
                                    if hc > best[0]:
                                        best = (hc, c, (nn, oc))
                                if best[1] == s["lock"] and best[2] == s["frame"]:
                                    rejected[a] += 1
                                new = (best[1], best[2])
                            s.update(lock=new[0], frame=new[1])
                if s["lock"] is None:
                    pass
                elif disc.get("Cpm") is None:
                    y = restore_clock(y, s["lock"])
                else:
                    y = restore_code(y, s["lock"], s["frame"], disc["Cpm"])
            x[a] = y

    truth = soft(truth_clean, lt) >= 0
    ber = {a: float(np.mean((soft(v, lt) >= 0)[2:-2] != truth[2:-2])) for a, v in x.items()}
    D = disc.get("D")
    found_k = (disc["frame"][0] - len(D)) if D is not None and len(D) else None
    same_code = None
    if D is not None and len(D) and disc["frame"][0] == n:
        same_code = bool(rank(np.vstack([D, Dtrue])) == len(Dtrue) == len(D))
    return dict(seed=seed, p=p, sigma=sigma, scenario=scenario, delta=delta, dmin=dmin,
                clock_ok=disc.get("lock") == lock_true,
                found_n=disc.get("frame", (None,))[0], found_k=found_k,
                code_exact=same_code, health0=disc.get("h0"),
                triggers=triggers["code_triggered"], triggers_v=triggers["code_triggered_v"], rejected=rejected,
                work=work, ber=ber)


# ------------------------------------------------------------------ rate-matched check

def rate_matched(seed, sigma):
    """Same samples per INFO bit: coded [15,7] at p=7 vs uncoded at p=15.
    Oracle clocks (and oracle code) on both sides: does the code itself pay?"""
    rng = np.random.default_rng(seed)
    n, k = NK
    G, _ = random_code(rng, n, k)
    C01 = span(G)
    Cpm = 2.0 * C01 - 1.0
    info_of = {int(c): i for i, c in enumerate(to_int(C01))}
    # coded
    xc, lc = make_stream(rng, 7, G)
    fc = (n, best_offset(xc, lc, n, rref(nullspace(G, n))[0])[0])
    ref = words((soft(xc, lc) >= 0).astype(np.uint8), fc)
    # uncoded
    bits = rng.integers(0, 2, N // 15 + 3)
    au = int(rng.integers(15))
    xu = 2.0 * bits[(np.arange(N) - au) // 15 + 1] - 1.0
    lu = (15, au)
    refu = soft(xu, lu) >= 0
    yc, yu = xc.copy(), xu.copy()
    for _ in range(DEPTH):
        yc = restore_code(yc + sigma * rng.standard_normal(N), lc, fc, Cpm)
        yu = restore_clock(yu + sigma * rng.standard_normal(N), lu)
    # final decode to info bits
    dec = to_int(((C01[np.argmax(words(soft(yc, lc), fc) @ Cpm.T, axis=1)])))
    tru = to_int(ref)
    ii = np.array([info_of[int(v)] for v in dec])
    it = np.array([info_of[int(v)] for v in tru])
    info_err = np.mean((((ii[:, None] >> np.arange(k)) & 1) != ((it[:, None] >> np.arange(k)) & 1))[1:-1])
    unc_err = np.mean(((soft(yu, lu) >= 0) != refu)[2:-2])
    return dict(seed=seed, sigma=sigma, coded_info_ber=float(info_err), uncoded_ber=float(unc_err))


def main():
    t0 = time.time()
    rows = []
    for scenario in ("static", "event"):
        for sigma in (0.8, 1.2, 1.6):
            for p in (5, 7, 8, 11):
                for i in range(6):
                    rows.append(trial(300000 + 1000 * p + 10 * i + (5 if scenario == "event" else 0),
                                      p, sigma, scenario))
                    print(".", end="", flush=True)
    rm = [rate_matched(400000 + i, s) for s in (1.2, 1.6, 2.0, 2.4) for i in range(6)]
    summary = {}
    for scenario in ("static", "event"):
        for sigma in (0.8, 1.2, 1.6):
            g = [r for r in rows if r["scenario"] == scenario and r["sigma"] == sigma]
            summary[f"{scenario}/{sigma}"] = dict(
                n=len(g),
                clock_ok=sum(r["clock_ok"] for r in g),
                code_exact=sum(bool(r["code_exact"]) for r in g),
                found_n15=sum(r["found_n"] == 15 for r in g),
                trials_with_trigger=sum(bool(r["triggers"]) for r in g),
                rejected_relocks={a: int(sum(r["rejected"][a] for r in g)) for a in ("code_triggered_v", "code_always_v")},
                total_triggers=sum(len(r["triggers"]) for r in g),
                ber={a: float(np.mean([r["ber"][a] for r in g])) for a in ARMS},
                work={a: int(np.sum([r["work"][a] for r in g])) for a in ARMS},
            )
    rms = {str(s): dict(coded_info_ber=float(np.mean([r["coded_info_ber"] for r in rm if r["sigma"] == s])),
                        uncoded_ber=float(np.mean([r["uncoded_ber"] for r in rm if r["sigma"] == s])))
           for s in (1.2, 1.6, 2.0, 2.4)}
    out = dict(command="python bench/b003_fixed.py", seconds=round(time.time() - t0, 1),
               summary=summary, rate_matched=rms, rows=rows, rate_matched_rows=rm)
    (ROOT / "results" / "b003_fixed.json").write_text(json.dumps(out, indent=1) + "\n")
    print()
    print(json.dumps(dict(summary=summary, rate_matched=rms), indent=1))


if __name__ == "__main__":
    main()
