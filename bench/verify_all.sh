#!/usr/bin/env bash
# verify_all.sh — rerun every deterministic bench and assert the committed
# results are reproduced byte-for-byte. Long Python runs are sliced by
# bench/verify_py.py (checks against committed rows). ~40 min total.
# Usage: bash bench/verify_all.sh            (from the repo root)
set -u
cd "$(dirname "$0")/.."
fail=0
run() { echo "== $*"; "$@" > /dev/null || { echo "FAIL (exit) $*"; fail=1; }; }
OPENBLAS_NUM_THREADS=1 python3 bench/verify_py.py || fail=1
run node bench/b004_reuse.cjs
run node bench/b004_reuse_mixed.cjs
run node bench/b006_temporal.cjs
run node bench/b006_temporal.cjs --holdout
run node bench/b006_temporal_mixed.cjs
run node bench/b006_temporal_mixed.cjs --holdout
run node bench/b007_viterbi.cjs
run node bench/b008_compute.cjs
run node bench/b009_iterated.cjs --holdout
run node bench/b009_onehop.cjs --holdout
run node bench/b010_operator.cjs
run node bench/b010_operator.cjs --holdout
run env OPENBLAS_NUM_THREADS=1 python3 bench/b011_rank.py --holdout
# b012 --calibrate is not listed: under Node 22 five derived Wilson bounds differ from
# Chat's committed file in the last floating-point digit (rows identical; see C31).
run node bench/b013_hazard.cjs --fixed
run node bench/b013_survival.cjs --test
run node bench/b009_fixed.cjs --holdout
run node bench/b014_gate.cjs
run node bench/b014_gate.cjs --holdout
run node bench/b015_library.cjs
run node bench/b015_library.cjs --holdout
run env OPENBLAS_NUM_THREADS=1 python3 bench/b002_fixed.py
# b009 dev is not re-run here: results/b009_iterated.json is the frozen-method dev run.
# Compare to the committed versions. Files are byte-identical except that some
# record wall time in "seconds" fields (top level or per row), which are ignored.
for f in $(git diff --name-only -- results/); do
  if node -e '
    const fs=require("fs"),cp=require("child_process"),f=process.argv[1];
    const drop=o=>{if(o&&typeof o==="object"){if(!Array.isArray(o))for(const k of Object.keys(o))if(/seconds$/.test(k))delete o[k];for(const k in o)drop(o[k])}return o};
    const strip=t=>JSON.stringify(drop(JSON.parse(t)));
    const old=cp.execSync("git show HEAD:"+f,{maxBuffer:1<<30}).toString();
    process.exit(strip(old)===strip(fs.readFileSync(f,"utf8"))?0:1)' "$f"; then
    echo "$f: identical except wall-time 'seconds' fields"
  else echo "FAIL $f differs"; fail=1; fi
  git checkout -q -- "$f"
done
echo "results/: compared to HEAD (restored)"
[ $fail -eq 0 ] && echo "ALL VERIFIED" || { echo "VERIFICATION FAILED"; exit 1; }
