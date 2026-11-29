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
if git diff --quiet -- results/; then echo "results/: byte-identical to commit"; else echo "FAIL results/ differ:"; git diff --stat -- results/; fail=1; fi
[ $fail -eq 0 ] && echo "ALL VERIFIED" || { echo "VERIFICATION FAILED"; exit 1; }
