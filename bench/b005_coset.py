"""b005_coset: completeness-aware code discovery by coset matched filtering.

Answers Chat's Q1 (turn 004). The one wrong acceptance in b004 (repeat code,
q=.08, i=5) was an ALIGNMENT error: fresh search chose word offset 10 instead
of 11 and found 7 genuine checks there (the true checks that avoid the
straddled bit). At the true offset, high-weight checks had fallen below the
per-check threshold, so the true framing looked LESS structured. Validation
cannot catch this: the checks it found are real.

Completion (needs >= 2 greedy seed checks). A first version - sum Walsh scores over each coset of span(D)
with matched weights (1-2q)^wt - is DEAD: under a code the coset members'
scores are near-copies of one parity (the found checks hold on almost every
word), so the summed null is inflated ~sqrt(coset size) and false directions
pass (seen on the first dev seeds). Working version: BOOTSTRAP. Decode every
word with a LINEAR coset-leader decoder for the supercode defined by the checks
found so far (an order-dependent nearest-word decoder was tried first and
manufactured spurious parities on a wrong frame - dev seed 55, q .08),
recompute all Walsh scores on the decoded words, add the strongest new
direction if it exceeds Z_ADD sqrt(M), repeat. Found structure cleans the data
so the rest of the structure becomes visible. No labels used.

Setup mirrors b004's logical layer (clock assumed recovered, hard-decision
BSC on symbols), in numpy with fresh seeds: random [15,7] codes (d>=4),
random word phase, 300 training + 300 validation words, n=5..15, all offsets.
Compares, on the SAME streams:
  greedy   : b003/b004 rule (4.5 sqrt(M) seeds, 80% closure, argmax r/n)
  complete : greedy + coset completion at every frame, then argmax r/n
After frame selection, `complete` also runs a neighbour walk (added after the
first held-out run showed off-by-one framings, see turns/005): checks moved
by one bit seed the adjacent offsets; move while a neighbour completes to a
strictly larger dual.
Validation: every basis direction must score >= 3.5 sqrt(M) on held-out words
(complete: after decoding them with the other directions). iid streams are the
false-acceptance control.

Run:  python bench/b005_coset.py            (seed base 700000: dev/held-out set 1)
      python bench/b005_coset.py 900000     (fresh held-out set 2, run once, after
                                             the neighbour walk was frozen)
Out:  results/b005_coset.json, results/b005_coset_900000.json
"""
import json
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
N, K, M = 15, 7, 300
NMIN, NMAX = 5, 15
QS = (0.005, 0.03, 0.08, 0.10, 0.12)
TRIALS = 40
Z_ADD = 5.0      # new direction must exceed Z_ADD*sqrt(M) on decoded words
Z_VAL = 3.5      # each basis direction must exceed Z_VAL*sqrt(M) on validation words

POP = {}


def popcount(n):
    if n not in POP:
        x = np.arange(2 ** n)
        POP[n] = np.array([bin(v).count("1") for v in x], np.int64)
    return POP[n]


def fwht(counts):
    a = counts.astype(np.int64).copy()
    h = 1
    while h < len(a):
        a = a.reshape(-1, 2 * h)
        a = np.concatenate([a[:, :h] + a[:, h:], a[:, :h] - a[:, h:]], axis=1).reshape(-1)
        h *= 2
    return a  # S[h] = sum_x c[x] (-1)^{popcount(x & h)}


def rank_basis(vs):
    """Reduced basis of ints (pivot = highest bit), canonical."""
    b = {}
    for v in vs:
        v = int(v)
        while v:
            p = v.bit_length() - 1
            if p in b:
                v ^= b[p]
            else:
                b[p] = v
                break
    piv = sorted(b, reverse=True)
    for i, p in enumerate(piv):            # full reduction
        for q in piv:
            if q != p and (b[q] >> p) & 1:
                b[q] ^= b[p]
    return [b[p] for p in sorted(b, reverse=True)]


def span_ints(B):
    s = np.array([0], np.int64)
    for v in B:
        s = np.concatenate([s, s ^ v])
    return s


def to_words(bits, n, o, start, m):
    w = bits[o + start * n:o + (start + m) * n].reshape(m, n)
    return (w.astype(np.int64) << np.arange(n)).sum(axis=1)


def scores(words, n):
    return fwht(np.bincount(words, minlength=2 ** n))


def greedy(S, n, m):
    hi, lo = 4.5 * np.sqrt(m), 2.5 * np.sqrt(m)
    B = []
    for h in np.argsort(-S, kind="stable"):
        if h == 0:
            continue
        if S[h] < hi or len(B) >= n - 1:
            break
        nb = rank_basis(B + [int(h)])
        if len(nb) == len(B):
            continue
        sp = span_ints(nb)[1:]
        if np.mean(S[sp] >= lo) >= 0.8:
            B = nb
    return B


def syndrome(x, n, B):
    pc = popcount(n)
    s = np.zeros_like(x)
    for j, h in enumerate(B):
        s |= (pc[x & h] % 2) << j
    return s


def decoder(n, B):
    """Linear (coset-leader) decoder for the supercode {x : h.x = 0, h in B}:
    x -> x ^ leader[syndrome(x)], leader = minimum-weight word with that
    syndrome. Translation-invariant, so uniform random words decode to
    uniform codewords: decoding cannot manufacture parity structure."""
    x = np.arange(2 ** n, dtype=np.int64)
    syn = syndrome(x, n, B)
    order = np.argsort(popcount(n), kind="stable")
    _, first = np.unique(syn[order], return_index=True)
    leader = np.zeros(2 ** len(B), np.int64)
    leader[syn[order][first]] = order[first]
    return lambda w: w ^ leader[syndrome(w, n, B)]


def complete_words(words, n, B, min_seed=2):
    """Bootstrap: decode to the supercode of the checks found so far, re-score,
    add the strongest new direction if significant, repeat. On decoded words,
    S is constant on cosets of span(B), so this is one test per coset."""
    B = list(B)
    if len(B) < min_seed:
        return B
    while len(B) < n - 1:
        S = scores(decoder(n, B)(words), n)
        S[span_ints(B)] = -10 ** 9
        best = int(np.argmax(S))
        if S[best] < Z_ADD * np.sqrt(len(words)):
            break
        B = rank_basis(B + [best])
    return B


def validate(bits, n, o, B, bootstrap):
    """Each basis direction must hold on held-out words. greedy: raw score
    >= Z_VAL sqrt(M) (b004 rule). complete: same test on held-out words decoded
    to the supercode of the OTHER directions (the rule completion used)."""
    if not B:
        return False
    W = to_words(bits, n, o, M, M)
    for i in range(len(B)):
        rest = rank_basis(B[:i] + B[i + 1:])
        Wi = decoder(n, rest)(W) if (bootstrap and rest) else W
        if scores(Wi, n)[B[i]] < Z_VAL * np.sqrt(M):
            return False
    return True


def discover(bits, use_completion):
    best = None
    for n in range(NMIN, NMAX + 1):
        for o in range(n):
            W = to_words(bits, n, o, 0, M)
            B = greedy(scores(W, n), n, M)
            if use_completion:
                B = complete_words(W, n, B)
            key = (len(B) / n, -n, -o)
            if best is None or key > best[0]:
                best = (key, n, o, B)
    _, n, o, B = best
    if use_completion:
        n, o, B = neighbor_walk(bits, n, o, B)
    return n, o, B, validate(bits, n, o, B, use_completion)


def neighbor_walk(bits, n, o, B):
    """Checks found one position off the true framing are, moved by one bit,
    genuine checks at the true framing. Hand the current checks to the two
    neighbouring offsets as seeds (plus that frame's own greedy seeds),
    complete there, and move while a neighbour reaches a strictly larger dual."""
    seen = {o}
    while True:
        moved = False
        for d in (+1, -1):
            o2 = (o + d) % n
            if o2 in seen:
                continue
            top = 1 << (n - 1)
            seeds = [(h >> 1) for h in B if not h & 1] if d == +1 else [(h << 1) for h in B if not h & top]
            W = to_words(bits, n, o2, 0, M)
            S = scores(W, n)
            own = greedy(S, n, M)
            good = [h for h in seeds if h and S[h] >= 2.5 * np.sqrt(M)]
            B2 = complete_words(W, n, rank_basis(own + good))
            seen.add(o2)
            if len(B2) > len(B):
                o, B, moved = o2, B2, True
                break
        if not moved:
            return n, o, B


def random_code(rng):
    while True:
        G = rng.integers(0, 2, (K, N)).astype(np.int64)
        ints = (G << np.arange(N)).sum(axis=1)
        B = rank_basis(ints)
        if len(B) < K:
            continue
        cw = span_ints(B)
        if popcount(N)[cw[1:]].min() >= 4:
            dual = [h for h in range(1, 2 ** N) if all(bin(h & g).count("1") % 2 == 0 for g in B)]
            return cw, rank_basis(dual)


def stream(rng, cw, q):
    m = 2 * M + 3
    v = cw[rng.integers(0, len(cw), m)] if cw is not None else rng.integers(0, 2 ** N, m)
    bits = ((v[:, None] >> np.arange(N)) & 1).reshape(-1)
    bits ^= (rng.random(len(bits)) < q).astype(np.int64)
    off = int(rng.integers(N))
    return bits[off:], (N - off) % N


def main():
    import sys
    base = int(sys.argv[1]) if len(sys.argv) > 1 else 700000
    t0 = time.time()
    rows = []
    for q in QS:
        for kind in ("code", "iid"):
            for i in range(TRIALS if kind == "code" else TRIALS // 2):
                rng = np.random.default_rng(base + int(q * 1000) * 100 + (0 if kind == "code" else 50) + i)
                cw, dual = random_code(rng) if kind == "code" else (None, None)
                bits, phase = stream(rng, cw, q)
                row = dict(q=q, kind=kind, i=i, phase=phase)
                for tag, comp in (("greedy", False), ("complete", True)):
                    n, o, B, ok = discover(bits, comp)
                    exact = bool(kind == "code" and n == N and o == phase and B == dual)
                    row[tag] = dict(n=n, o=o, r=len(B), accepted=ok, exact=exact,
                                    wrong_align=bool(kind == "code" and n == N and o != phase))
                rows.append(row)
        print(q, flush=True)
    summary = {}
    for q in QS:
        for kind in ("code", "iid"):
            g = [r for r in rows if r["q"] == q and r["kind"] == kind]
            summary[f"{kind}/q={q}"] = {
                tag: dict(n=len(g),
                          exact_accepted=sum(r[tag]["exact"] and r[tag]["accepted"] for r in g),
                          accepted=sum(r[tag]["accepted"] for r in g),
                          wrong_accepted=sum(r[tag]["accepted"] and not r[tag]["exact"] for r in g),
                          wrong_align_chosen=sum(r[tag]["wrong_align"] for r in g))
                for tag in ("greedy", "complete")}
    name = "b005_coset.json" if base == 700000 else f"b005_coset_{base}.json"
    out = dict(command=f"python bench/b005_coset.py {base}", seconds=round(time.time() - t0, 1),
               params=dict(N=N, K=K, M=M, QS=QS, TRIALS=TRIALS, Z_ADD=Z_ADD, Z_VAL=Z_VAL),
               summary=summary, rows=rows)
    (ROOT / "results" / name).write_text(json.dumps(out, indent=1) + "\n")
    print(f"{'':16}{'greedy exact/acc/wrong':>26}{'complete exact/acc/wrong':>28}")
    for k, v in summary.items():
        g, c = v["greedy"], v["complete"]
        print(f"{k:16}{g['exact_accepted']:>10}/{g['accepted']}/{g['wrong_accepted']} of {g['n']}"
              f"{c['exact_accepted']:>14}/{c['accepted']}/{c['wrong_accepted']} of {c['n']}")


if __name__ == "__main__":
    main()
