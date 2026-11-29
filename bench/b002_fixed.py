"""Blind integer symbol clock, cached regeneration, and a tiny joint logic reader.
Run: python bench/b002_fixed.py   (b002_blind.py + margin fix in restore; Claude turn 015)
No true clock, bits or message lengths passed to reader. Fixed-rate NRZ only.
"""
import json
from pathlib import Path
import numpy as np

PERIODS = range(4, 17)
N = 8192 + 17
ACQUIRE = 4096
DEPTH = 64

def acquire(x, method="weighted"):
    # Squared adjacent differences have extra energy at symbol boundaries.
    e = np.diff(x[:ACQUIRE]) ** 2
    idx = np.arange(1, len(e) + 1)
    scores = []
    for p in PERIODS:
        count = np.bincount(idx % p, minlength=p)
        sums = np.bincount(idx % p, weights=e, minlength=p)
        s = sums / count - (e.sum() - sums) / (len(e) - count)
        if method == "weighted":
            # Square of this score is between-group variance explained.
            f = count / len(e)
            s = s * np.sqrt(f*(1-f))
        scores.extend((float(v), p, a) for a, v in enumerate(s))
    scores.sort(reverse=True)
    best, second = scores[:2]
    # Fixed heuristic abstention; not a calibrated probability.
    floor, gap = (.18, .04) if method == "weighted" else (.75, .15)
    lock = (best[1], best[2]) if best[0] >= floor and best[0]-second[0] >= gap else None
    return lock, len(e)*len(PERIODS)

def windows(x, clock):
    p, a = clock
    return x[a:a+((len(x)-a)//p)*p].reshape(-1, p)

def read(x, clock):
    return (windows(x, clock).mean(axis=1) >= 0).astype(np.int8)

def restore(x, clock):
    if clock is None:
        return x
    p, a = clock
    out = x.copy()
    bits = read(x, clock)
    out[a:a+len(bits)*p] = np.repeat(2.*bits-1., p)
    # MARGIN FIX (b002_fixed, Claude turn 015): off-grid samples were left noisy in
    # b002 and random-walked with depth, feeding the edge reader of blind_relock.
    out[:a] = 0.
    out[a+len(bits)*p:] = 0.
    return out

def signal(rng, clock, constant=False):
    p, a = clock
    # Fixed sample length independent of clock. Random leading partial symbol.
    bits = rng.integers(0, 2, N//p+3)
    if constant:
        bits[:] = 1
    return 2.*bits[(np.arange(N)-a)//p+1]-1.

def trial(seed, p, sigma, method):
    rng = np.random.default_rng(seed)
    clock = (p, int(rng.integers(p)))
    clean = signal(rng, clock)
    truth = read(clean, clock)
    arms = ('wire', 'snap', 'oracle', 'blind_cached', 'blind_relock')
    x = {k: clean.copy() for k in arms}
    work = dict.fromkeys(arms, 0)
    correct = dict.fromkeys(arms, 0)
    cache = None
    for d in range(DEPTH):
        noise = sigma*rng.standard_normal(N)
        for k in arms:
            y = x[k]+noise
            if k == 'wire':
                pass
            elif k == 'snap':
                y = np.where(y>=0, 1., -1.)
            elif k == 'oracle':
                y = restore(y, clock)
            else:
                if k == 'blind_relock' or d == 0:
                    lock, w = acquire(y, method)
                    work[k] += w
                    if k == 'blind_cached':
                        cache = lock
                else:
                    lock = cache
                correct[k] += int(lock == clock)
                y = restore(y, lock)
            x[k] = y
    return dict(seed=seed, period=p, phase=clock[1], sigma=sigma,
                first_lock=cache, correct_stages=correct, edge_scan_visits=work,
                ber={k:float(np.mean(read(v, clock)!=truth)) for k,v in x.items()})

def joint(seed, sigma, method):
    # Synchronized input/output channels; 3-input unknown truth table.
    # No syntax recovery: learned executable mapping by eight conditional votes.
    rng = np.random.default_rng(seed)
    table = rng.integers(0, 2, 8, dtype=np.int8)
    def episode():
        p = int(rng.integers(5, 13)); clock=(p,int(rng.integers(p)))
        inputs=np.array([signal(rng, clock) for _ in range(3)])
        code=((inputs>0)*np.array([1,2,4])[:,None]).sum(axis=0)
        output=2.*table[code]-1.
        observed=np.vstack([inputs,output])+sigma*rng.standard_normal((4,N))
        return clock, observed, read(output,clock)
    c1, x, _ = episode(); c2, z, truth = episode()
    l1,w1=acquire(x[0], method); l2,w2=acquire(z[0], method)
    row=dict(seed=seed,sigma=sigma,train_clock_ok=l1==c1,test_clock_ok=l2==c2,
             edge_scan_visits=w1+w2, exact_table=False, test_ber=None, vote_counts=None)
    if l1 is None or l2 is None:
        return row # no oracle retry
    codes = np.array([read(v,l1) for v in x[:3]]).T @ np.array([1,2,4])
    y=read(x[3],l1)
    counts=np.bincount(codes,minlength=8)
    votes=np.bincount(codes,weights=y,minlength=8)
    row['vote_counts']=counts.tolist()
    if np.any(counts==0) or np.any(2*votes==counts):
        return row
    learned=(2*votes>counts).astype(np.int8)
    row['exact_table']=bool(np.array_equal(learned,table))
    codes=np.array([read(v,l2) for v in z[:3]]).T @ np.array([1,2,4])
    if l2 == c2: # evaluator only: no oracle signal supplied to reader
        row['test_ber']=float(np.mean(learned[codes]!=truth))
    return row

def run(method, offset):
    rows=[trial(offset+2000+100*p+i,p,s,method) for p in (5,7,8,11) for s in (.8,1.2) for i in range(12)]
    controls=[]
    for i in range(48):
        rng=np.random.default_rng(offset+9000+i)
        for kind in ('constant','noise_only'):
            x=.8*rng.standard_normal(N)+(1 if kind=='constant' else 0)
            lock,w=acquire(x, method)
            controls.append(dict(seed=offset+9000+i,kind=kind,lock=lock,edge_scan_visits=w))
    joints=[joint(offset+12000+i,s,method) for s in (.8,1.2) for i in range(64)]
    summary={}
    for s in (.8,1.2):
        group=[r for r in rows if r['sigma']==s]
        j=[r for r in joints if r['sigma']==s]
        summary[str(s)]=dict(n=len(group),first_lock_exact=sum(r['first_lock']==(r['period'],r['phase']) for r in group),
            first_lock_abstain=sum(r['first_lock'] is None for r in group),
            relock_exact=sum(r['correct_stages']['blind_relock'] for r in group),
            ber={k:float(np.mean([r['ber'][k] for r in group])) for k in group[0]['ber']},
            joint_n=len(j),joint_exact_table=sum(r['exact_table'] for r in j),
            joint_train_clock_ok=sum(r['train_clock_ok'] for r in j),joint_test_clock_ok=sum(r['test_clock_ok'] for r in j),
            joint_resolved=sum(r['test_ber'] is not None for r in j),
            joint_mean_ber=float(np.mean([r['test_ber'] for r in j if r['test_ber'] is not None])))
    result=dict(summary=summary,control_false_locks=sum(r['lock'] is not None for r in controls),
                rows=rows,controls=controls,joints=joints)
    return result

def main():
    result={'development_raw':run('raw',0),'holdout_raw':run('raw',100000),'holdout_weighted':run('weighted',100000)}
    root=Path(__file__).resolve().parents[1]
    (root/'results'/'b002_fixed.json').write_text(json.dumps(result,indent=1)+'\n')
    print(json.dumps({k:{a:v[a] for a in ('summary','control_false_locks')} for k,v in result.items()},indent=2))

if __name__=='__main__':
    main()
