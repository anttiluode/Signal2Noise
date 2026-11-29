'use strict';
// b013_hazard: WHY did b012's two-stage forecast fail? Measure the discovery
// hazard as a function of depth, with many events.
//
// Run:  node bench/b013_hazard.cjs [--fixed] [--base=9130001] [--chains=24]
// Out:  results/b013_hazard[_fixed][_<base>].json
//
// b012 calibrated on 2-stage chains (σ 1.2: 0 failures in 63) and forecast 98%
// survival at depth 64; observed 25%. Candidate explanations:
//   (a) finite calibration: a ~2% hazard gives 0/63 about 22% of the time;
//   (b) non-stationarity: the hazard at depth k > the hazard at depth 2;
//   (c) frailty (program heterogeneity) - but mixing fixed risks makes the pooled
//       forecast too PESSIMISTIC (Jensen), not too optimistic, so (c) cannot
//       explain an over-optimistic forecast on its own.
// Design. Each chain carries its stream with ORACLE regeneration (true program,
// true lock), so it never breaks and every depth is observed. At every stage k:
//   carried probe : blind discover() on y_k = x_{k-1} + noise  (what a stage
//                   at depth k actually sees, given all earlier stages were right)
//   fresh control : blind discover() on clean + independent noise (depth 0)
// Success = discovered generators equal the truth (b012 endpoint; alignment
// drift allowed). If carried success falls with depth while fresh stays flat,
// the stream degrades with depth (b). Same conventions as b012 (seed mixer,
// noise, discovery, Viterbi); oracle carrier = what a correct blind chain does.

const path = require('path'), fs = require('fs');
const api = require('./b006_temporal_mixed.cjs').experiment({ interface: true, fixedLength: true });
const { restoreVit: restoreVit0 } = require('./b007_viterbi.cjs');
// --fixed: margin fix. b007's restoreVit rewrites only the samples on the symbol
// grid; the few samples before the first and after the last full symbol keep
// their noisy values, so their noise random-walks with depth (std sigma*sqrt(k)).
// Those spikes swamp the squared-difference edge statistic of the clock reader.
// The fixed regenerator also sets every off-grid sample to 0 (no information).
const FIXED = process.argv.includes('--fixed');
function cleanMargins(x, lock) {
  const [p, a] = lock, end = a + Math.floor((x.length - a) / p) * p;
  for (let i = 0; i < a; i++) x[i] = 0;
  for (let i = end; i < x.length; i++) x[i] = 0;
  return x;
}
const restoreVit = (y, lock, prog) => (FIXED ? cleanMargins(restoreVit0(y, lock, prog), lock) : restoreVit0(y, lock, prog));

const SIGMAS = [1.2, 1.6], DEPTH = 64;
const argBase = process.argv.find(s => s.startsWith('--base=')), argN = process.argv.find(s => s.startsWith('--chains='));
const BASE = argBase ? Number(argBase.split('=')[1]) : 9130001, CHAINS = argN ? Number(argN.split('=')[1]) : 24;

function mix(seed) { let z = (seed + 0x9e3779b9) >>> 0; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return ((z ^ (z >>> 16)) >>> 0) || 1; }
function rng(seed) { let s = mix(seed); return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function noise(r, n, sigma) {
  const z = new Float64Array(n);
  for (let i = 0; i < n; i += 2) { const u = Math.max(r(), 1e-12), v = r(), R = Math.sqrt(-2 * Math.log(u)) * sigma; z[i] = R * Math.cos(2 * Math.PI * v); if (i + 1 < n) z[i + 1] = R * Math.sin(2 * Math.PI * v); }
  return z;
}
function means(x, lock) { const [p, a] = lock, n = Math.floor((x.length - a) / p), m = new Float64Array(n); for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < p; k++) s += x[a + j * p + k]; m[j] = s / p; } return m; }

function chain(seed, sigma, m) {
  const s = api.stream(seed, 'temporal', m, 0), lock = [s.p, s.a], prog = { phase: s.phase, g: s.g, m: s.m };
  const same = p => !!p && p.m === s.m && p.g.every((v, i) => v === s.g[i]);
  const r = rng(seed ^ 0x31415926), r0 = rng(seed ^ 0x27182818), ref = means(s.x, lock);
  let x = s.x; const log = [];
  for (let k = 1; k <= DEPTH; k++) {
    const z = noise(r, s.x.length, sigma), y = Float64Array.from(x, (v, i) => v + z[i]);
    const d = api.discover(y);
    const z0 = noise(r0, s.x.length, sigma), y0 = Float64Array.from(s.x, (v, i) => v + z0[i]);
    const d0 = api.discover(y0);
    x = restoreVit(y, lock, prog);
    const mu = means(x, lock); let e = 0, n = 0; for (let j = 8; j < ref.length - 8; j++) { n++; if ((mu[j] >= 0) !== (ref[j] >= 0)) e++; }
    log.push({ k, ok: same(d.program), why: same(d.program) ? null : (d.lock ? (d.program ? 'mutation' : 'no_program') : 'no_clock'),
               ok0: same(d0.program), ber_after: e / n });
  }
  return { seed, sigma, m, p: s.p, g: s.g, log };
}

function main() {
  const t0 = Date.now(), rows = [];
  for (let si = 0; si < SIGMAS.length; si++) for (let i = 0; i < CHAINS; i++) { rows.push(chain(BASE + 10000 * si + i, SIGMAS[si], 2 + (i % 4))); process.stdout.write('.'); }
  const bins = [[1, 1], [2, 2], [3, 8], [9, 16], [17, 32], [33, 64]], summary = {};
  for (const sigma of SIGMAS) {
    const g = rows.filter(r => r.sigma === sigma), cell = { chains: g.length, bins: [] };
    for (const [lo, hi] of bins) {
      const e = g.flatMap(r => r.log.filter(l => l.k >= lo && l.k <= hi));
      cell.bins.push({ depth: `${lo}-${hi}`, probes: e.length, carried_fail: e.filter(l => !l.ok).length, fresh_fail: e.filter(l => !l.ok0).length,
                       mean_ber_before: e.length ? e.reduce((s, l) => s + l.ber_after, 0) / e.length : null });
    }
    const all = g.flatMap(r => r.log);
    cell.total = { probes: all.length, carried_fail: all.filter(l => !l.ok).length, fresh_fail: all.filter(l => !l.ok0).length,
                   why: all.filter(l => !l.ok).reduce((c, l) => (c[l.why] = (c[l.why] || 0) + 1, c), {}) };
    cell.per_chain_failures = g.map(r => ({ p: r.p, m: r.m, carried: r.log.filter(l => !l.ok).length, fresh: r.log.filter(l => !l.ok0).length }));
    summary[sigma] = cell;
  }
  const out = { command: 'node bench/b013_hazard.cjs' + (FIXED ? ' --fixed' : '') + (argBase ? ' ' + argBase : '') + (argN ? ' ' + argN : ''), BASE, CHAINS, FIXED, seconds: (Date.now() - t0) / 1000, summary, rows };
  fs.writeFileSync(path.join(__dirname, '../results/b013_hazard' + (FIXED ? '_fixed' : '') + (argBase ? '_' + BASE : '') + '.json'), JSON.stringify(out) + '\n');
  console.log('\n' + JSON.stringify({ summary: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, { bins: v.bins, total: v.total }])), seconds: out.seconds }, null, 1));
}
if (require.main === module) main();
module.exports = { chain };
