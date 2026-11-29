'use strict';
// b013_survival: predict-then-run, round 2, with the margin-fixed regenerator.
//
//   node bench/b013_survival.cjs --predict   -> results/b013_prediction.json
//   (commit + push the prediction)                    BEFORE
//   node bench/b013_survival.cjs --test      -> results/b013_test.json
//
// Calibration = results/b013_hazard_fixed.json (seeds 9130001+, 24 chains x 64
// stages x 2 probes per sigma, margin-fixed carrier). Since the fixed-carrier
// hazard is stationary in depth (carried ~= fresh in every depth bin), every
// probe (carried and fresh) is a draw of the same per-stage event "blind
// discovery finds the true generators".
//
// Test = b012's raw arm (pure re-learning, stop at first non-true generator;
// alignment drift allowed) and onehop arm, with b007 restoreVit + margin fix,
// 24 NEW chains per sigma (seed base 9330001), depth 64, m cycled 2..5.
// Predictions (raw arm), committed before the test:
//   homogeneous: S64 = (1-h)^64, h = pooled failure rate
//   stratified : S64_i = (1-h_p)^64 with h_p the calibration hazard for the
//                chain's period p (period is a SENDER property computed from the
//                seed before any test run); expected count = sum_i S64_i
// Intervals: posterior predictive (Beta(1+f, 1+n-f) on h or h_p, then binomial
// survival per chain), central 90%, by Monte Carlo with a fixed seed.

const path = require('path'), fs = require('fs');
const api = require('./b006_temporal_mixed.cjs').experiment({ interface: true, fixedLength: true });
const { restoreVit: restoreVit0, relock } = require('./b007_viterbi.cjs');

const SIGMAS = [1.2, 1.6], DEPTH = 64, N_TEST = 24, BASE = 9330001;
const THRESHOLD = 0.5 + 6 * Math.sqrt(0.25 / 4000);
function cleanMargins(x, lock) {
  const [p, a] = lock, end = a + Math.floor((x.length - a) / p) * p;
  for (let i = 0; i < a; i++) x[i] = 0;
  for (let i = end; i < x.length; i++) x[i] = 0;
  return x;
}
const restoreVit = (y, lock, prog) => cleanMargins(restoreVit0(y, lock, prog), lock);
function mix(seed) { let z = (seed + 0x9e3779b9) >>> 0; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return ((z ^ (z >>> 16)) >>> 0) || 1; }
function rng(seed) { let s = mix(seed); return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function noise(r, n, sigma) { const z = new Float64Array(n); for (let i = 0; i < n; i += 2) { const u = Math.max(r(), 1e-12), v = r(), R = Math.sqrt(-2 * Math.log(u)) * sigma; z[i] = R * Math.cos(2 * Math.PI * v); if (i + 1 < n) z[i + 1] = R * Math.sin(2 * Math.PI * v); } return z; }

// ---------------------------------------------------------------- prediction
function betaSample(r, a, b) {           // via two gammas (Marsaglia-Tsang)
  const gam = k => { if (k < 1) return gam(k + 1) * Math.pow(r(), 1 / k); const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) { let x, v; do { const u1 = Math.max(r(), 1e-12), u2 = r(); x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); v = 1 + c * x; } while (v <= 0);
      v = v * v * v; const u = r(); if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v; } };
  const x = gam(a), y = gam(b); return x / (x + y);
}
function predict() {
  const cal = require('../results/b013_hazard_fixed.json'), out = { calibration: 'results/b013_hazard_fixed.json', base_test: BASE, n_test: N_TEST, depth: DEPTH, sigma: {} };
  for (const sigma of SIGMAS) {
    const rows = cal.rows.filter(r => r.sigma === sigma);
    const ev = rows.flatMap(r => r.log.flatMap(l => [{ p: r.p, ok: l.ok }, { p: r.p, ok: l.ok0 }]));
    const n = ev.length, f = ev.filter(e => !e.ok).length, h = f / n;
    const byP = {}; for (const e of ev) { (byP[e.p] = byP[e.p] || { n: 0, f: 0 }); byP[e.p].n++; if (!e.ok) byP[e.p].f++; }
    const testP = [];   // sender periods of the test chains, from seeds only
    for (let i = 0; i < N_TEST; i++) testP.push(api.stream(BASE + 10000 * SIGMAS.indexOf(sigma) + i, 'temporal', 2 + (i % 4), 0).p);
    const homo = N_TEST * Math.pow(1 - h, DEPTH);
    const strat = testP.reduce((s, p) => s + Math.pow(1 - byP[p].f / byP[p].n, DEPTH), 0);
    const r = rng(424242 + Math.round(sigma * 10)), sims = 20000, hs = [], ss = [];
    for (let t = 0; t < sims; t++) {
      const hh = betaSample(r, 1 + f, 1 + n - f); let c = 0; for (let i = 0; i < N_TEST; i++) if (r() < Math.pow(1 - hh, DEPTH)) c++; hs.push(c);
      const hp = {}; for (const p of Object.keys(byP)) hp[p] = betaSample(r, 1 + byP[p].f, 1 + byP[p].n - byP[p].f);
      let c2 = 0; for (const p of testP) if (r() < Math.pow(1 - hp[p], DEPTH)) c2++; ss.push(c2);
    }
    const q = (a, x) => { const s = a.slice().sort((u, v) => u - v); return s[Math.floor(x * (s.length - 1))]; };
    out.sigma[sigma] = { calibration_probes: n, calibration_failures: f, hazard: h, hazard_by_period: Object.fromEntries(Object.entries(byP).map(([p, v]) => [p, { ...v, h: v.f / v.n }])),
      test_periods: testP, homogeneous: { expected_survivors_of_24: homo, interval90: [q(hs, 0.05), q(hs, 0.95)] },
      stratified: { expected_survivors_of_24: strat, interval90: [q(ss, 0.05), q(ss, 0.95)] } };
  }
  fs.writeFileSync(path.join(__dirname, '../results/b013_prediction.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify(out, (k, v) => (k === 'test_periods' ? v.join(',') : v), 1));
}

// ---------------------------------------------------------------- test (b012 trial, fixed regenerator)
function trial(seed, sigma, m) {
  const s = api.stream(seed, 'temporal', m, 0), x = { raw: s.x, onehop: s.x }, r = rng(seed ^ 0x31415926), first = { raw: null, onehop: null }, log = { raw: [], onehop: [] };
  let hint = null; const same = p => !!p && p.m === s.m && p.g.every((v, i) => v === s.g[i]);
  for (let k = 1; k <= DEPTH; k++) {
    if (first.raw !== null && first.onehop !== null) break;
    const z = noise(r, s.x.length, sigma);
    for (const a of ['raw', 'onehop']) {
      if (first[a] !== null) continue;
      const y = Float64Array.from(x[a], (v, i) => v + z[i]);
      const d = api.discover(y); let p = d.program, l = d.lock, used = 'fresh';
      if (!p && a === 'onehop' && hint) { const h = relock(y, hint.lock, hint.prog); if (h.h >= THRESHOLD) { l = h.lock; p = { ...hint.prog, phase: h.phase }; used = 'hint'; } }
      const ok = same(p); log[a].push({ stage: k, status: ok ? used : p ? 'mutation' : 'abstain' });
      if (!ok) { first[a] = k; continue; }
      x[a] = restoreVit(y, l, p); if (a === 'onehop') hint = { lock: l, prog: p };
    }
  }
  return { seed, sigma, m, p: s.p, firstFailure: first, log };
}
function test() {
  const pred = require('../results/b013_prediction.json'), t0 = Date.now(), rows = [];
  for (const sigma of SIGMAS) for (let i = 0; i < N_TEST; i++) { rows.push(trial(BASE + 10000 * SIGMAS.indexOf(sigma) + i, sigma, 2 + (i % 4))); process.stdout.write('.'); }
  const cmp = {};
  for (const sigma of SIGMAS) {
    const g = rows.filter(r => r.sigma === sigma), surv = a => g.filter(r => r.firstFailure[a] === null).length;
    cmp[sigma] = { raw_survivors_of_24: surv('raw'), onehop_survivors_of_24: surv('onehop'),
      predicted_homogeneous: pred.sigma[sigma].homogeneous, predicted_stratified: pred.sigma[sigma].stratified,
      raw_at_risk_transitions: g.reduce((c, r) => c + r.log.raw.length, 0), raw_failures: g.filter(r => r.firstFailure.raw !== null).length,
      hints_used: g.reduce((c, r) => c + r.log.onehop.filter(l => l.status === 'hint').length, 0),
      mutations: g.reduce((c, r) => c + r.log.raw.concat(r.log.onehop).filter(l => l.status === 'mutation').length, 0) };
  }
  const out = { command: 'node bench/b013_survival.cjs --test', seconds: (Date.now() - t0) / 1000, comparison: cmp, rows };
  fs.writeFileSync(path.join(__dirname, '../results/b013_test.json'), JSON.stringify(out) + '\n');
  console.log('\n' + JSON.stringify(cmp, null, 1));
}
if (require.main === module) (process.argv.includes('--predict') ? predict : test)();
