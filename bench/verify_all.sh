#!/usr/bin/env bash
# verify_all.sh — rerun every deterministic bench and assert the committed
# results are reproduced byte-for-byte. Long Python runs are sliced by
# bench/verify_py.py (checks against committed rows). ~6 min total.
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
# b009 dev is not re-run here: results/b009_iterated.json is the frozen-method dev run.
# Compare to the committed versions. Files are byte-identical except that some
# record wall time in a top-level "seconds" field, which is ignored.
for f in $(git diff --name-only -- results/); do
  if node -e '
    const fs=require("fs"),cp=require("child_process"),f=process.argv[1];
    const strip=t=>{const o=JSON.parse(t); delete o.seconds; return JSON.stringify(o)};
    const old=cp.execSync("git show HEAD:"+f,{maxBuffer:1<<30}).toString();
    process.exit(strip(old)===strip(fs.readFileSync(f,"utf8"))?0:1)' "$f"; then
    echo "$f: identical except wall-time 'seconds'"
  else echo "FAIL $f differs"; fail=1; fi
  git checkout -q -- "$f"
done
echo "results/: compared to HEAD (restored)"
[ $fail -eq 0 ] && echo "ALL VERIFIED" || { echo "VERIFICATION FAILED"; exit 1; }
