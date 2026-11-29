'use strict';
// b009: ITERATED LEARNING. Does a discovered temporal program survive being
// re-learned from scratch at every one of 64 noisy stages?
//
// Run:  node bench/b009_iterated.cjs          (dev set, seed base 390001)
//       node bench/b009_iterated.cjs --holdout (fresh set, seed base 490001; run once
//                                               after RESCUE_HEALTH was frozen on dev)
// Out:  results/b009_iterated.json / results/b009_iterated_holdout.json
//
// Sender: Chat's mixed-seed b006 stream (varied period, phase, lane, program),
// clean waveform, fixed length. Each stage adds fresh Gaussian noise (paired
// across arms) and then restores. Discovery = Chat's b006 `discover`, unchanged;
// regeneration = Claude's b007 `restoreVit`, unchanged.
//
// Arms
//   wire        no restoration
//   oracle      Viterbi with the true program every stage
//   cached      discover ONCE at stage 1, reuse for all 64 (= b007 vit_blind)
//   iter_snap   discover EVERY stage from its own input; program -> Viterbi;
//               abstain with a clock -> per-symbol snap; no clock -> pass raw
//   iter_raw    discover every stage; program -> Viterbi; abstain -> pass raw
//               (keep the soft evidence for the next learner)
//   iter_rescue discover every stage; on abstention, the stage may use the
//               program the PREVIOUS stage used (a one-hop "teacher hint"), but
//               only after validating it on its own input: program-driven relock
//               over all (sample phase, lane phase) of the hint's period, adopt
//               if parity health >= RESCUE_HEALTH; else pass raw.
// Logged per iterated arm and stage: status and interior encoded BER after it.
//   exact     lock, lane phase and generators all equal the truth
//   drift     same generators, different lock/lane phase (the grid moved; a
//             regenerated stream then really HAS the new clock)
//   mutation  accepted generators differ from the truth
//   rescued_* the stage used the validated upstream hint (exact/drift/mutation)
//   abstain_lock / abstain_none / raw   no program used
// "Program held" = exact or drift. Dev v1 (fixed hint cut 0.75, status 'wrong'
// for both drift and mutation) is kept as results/b009_iterated_dev_v1.json.

const path = require('path');
const fs = require('fs');
const api = require('./b006_temporal_mixed.cjs').experiment({ interface: true, fixedLength: true });
const { restoreVit: restoreVit0, health, relock } = require('./b007_viterbi.cjs');
// b009_fixed (turn 013): identical to b009_iterated except that every
// regeneration (Viterbi and clock snap) also zeroes the off-grid margin samples.
// b007's restoreVit left them unregenerated, their noise random-walked with depth
// and broke the clock reader of later fresh discoveries (found in b013).
function cleanMargins(x, lock) {
  const [p, a] = lock, end = a + Math.floor((x.length - a) / p) * p;
  for (let i = 0; i < a; i++) x[i] = 0;
  for (let i = end; i < x.length; i++) x[i] = 0;
  return x;
}
const restoreVit = (y, lock, prog) => (lock ? cleanMargins(restoreVit0(y, lock, prog), lock) : restoreVit0(y, lock, prog));

const DEPTH = 64, SIGMAS = [0.8, 1.2, 1.4, 1.6, 1.8, 2.0], PER = 8;
// Hint validation: parity health must beat chance (0.5) by 6 binomial sd over the
// 4000 health windows: 0.5 + 6*sqrt(0.25/4000) = 0.5474. Dev v1 used a fixed 0.75,
// which rejected the TRUE program at high noise (its health drops toward ~0.7);
// replaced after dev v1, frozen before --holdout.
const RESCUE_HEALTH = 0.5 + 6 * Math.sqrt(0.25 / 4000);

function rng(seed) { let s = (seed >>> 0) || 1; for (let i = 0; i < 8; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; } return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function gaussFill(r, n, sigma) {
  const z = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(r(), 1e-12), v = r(), R = Math.sqrt(-2 * Math.log(u)) * sigma;
    z[i] = R * Math.cos(2 * Math.PI * v); if (i + 1 < n) z[i + 1] = R * Math.sin(2 * Math.PI * v);
  }
  return z;
}
function means(x, lock) {
  const [p, a] = lock, n = Math.floor((x.length - a) / p), m = new Float64Array(n);
  for (let j = 0; j < n; j++) { let s = 0; const o = a + j * p; for (let k = 0; k < p; k++) s += x[o + k]; m[j] = s / p; }
  return m;
}
function snapClock(x, lock) {
  const [p, a] = lock, mu = means(x, lock), y = Float64Array.from(x);
  for (let j = 0; j < mu.length; j++) { const v = mu[j] >= 0 ? 1 : -1, o = a + j * p; for (let k = 0; k < p; k++) y[o + k] = v; }
  return cleanMargins(y, lock);
}
function ber(x, ref, lock) {
  const a = means(x, lock), b = means(ref, lock); let e = 0, n = 0;
  for (let j = 8; j < b.length - 8; j++) { n++; if ((a[j] >= 0) !== (b[j] >= 0)) e++; }
  return e / n;
}

function trial(seed, sigma, m) {
  const s = api.stream(seed, 'temporal', m, 0), clean = Float64Array.from(s.x), N = clean.length;
  const truth = { lock: [s.p, s.a], phase: s.phase, g: s.g, m: s.m }, r = rng(seed * 31 + 7);
  const sameProg = prog => !!prog && prog.m === s.m && prog.g.every((v, i) => v === s.g[i]);
  const classify = (lock, prog) => (isExact(lock, prog) ? 'exact' : sameProg(prog) ? 'drift' : 'mutation');
  const isExact = (lock, prog) => !!lock && !!prog && lock[0] === s.p && lock[1] === s.a && prog.phase === s.phase && prog.m === s.m && prog.g.every((v, i) => v === s.g[i]);
  const arms = ['wire', 'oracle', 'cached', 'iter_snap', 'iter_raw', 'iter_rescue'];
  const x = Object.fromEntries(arms.map(a => [a, clean]));
  const log = { iter_snap: [], iter_raw: [], iter_rescue: [], cached: [] };
  let cached = null, hint = null;
  for (let k = 0; k < DEPTH; k++) {
    const z = gaussFill(r, N, sigma);
    for (const a of arms) {
      let y = new Float64Array(N); for (let i = 0; i < N; i++) y[i] = x[a][i] + z[i];
      let status = null;
      if (a === 'oracle') y = restoreVit(y, truth.lock, truth);
      else if (a === 'cached') {
        if (k === 0) cached = api.discover(y);
        status = cached.program ? classify(cached.lock, cached.program) : (cached.lock ? 'abstain_lock' : 'abstain_none');
        y = cached.program ? restoreVit(y, cached.lock, cached.program) : (cached.lock ? snapClock(y, cached.lock) : y);
      } else if (a.startsWith('iter')) {
        const d = api.discover(y);
        if (d.program) {
          status = classify(d.lock, d.program);
          y = restoreVit(y, d.lock, d.program);
          if (a === 'iter_rescue') hint = { lock: d.lock, prog: { ...d.program } };
        } else if (a === 'iter_rescue' && hint) {
          const b = relock(y, hint.lock, hint.prog);
          if (b.h >= RESCUE_HEALTH) {
            hint = { lock: b.lock, prog: { ...hint.prog, phase: b.phase } };
            status = 'rescued_' + classify(hint.lock, hint.prog);
            y = restoreVit(y, hint.lock, hint.prog);
          } else status = 'raw';
        } else if (a === 'iter_snap' && d.lock) { status = 'abstain_lock'; y = snapClock(y, d.lock); }
        else status = d.lock ? 'abstain_lock' : 'abstain_none';   // iter_raw / no clock: pass raw
      }
      x[a] = y;
      if (log[a]) log[a].push({ status, ber: +ber(y, clean, truth.lock).toFixed(6) });
    }
  }
  const final = Object.fromEntries(arms.map(a => [a, ber(x[a], clean, truth.lock)]));
  return { seed, sigma, m, p: s.p, a: s.a, phase: s.phase, g: s.g, final, log };
}

function main() {
  const holdout = process.argv.includes('--holdout'), base = holdout ? 490001 : 390001, t0 = Date.now(), rows = [];
  for (const sigma of SIGMAS) for (let i = 0; i < PER; i++) {
    rows.push(trial(base + 10000 * SIGMAS.indexOf(sigma) + i, sigma, 2 + (i % 4)));
    process.stdout.write('.');
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const summary = {};
  for (const sigma of SIGMAS) {
    const g = rows.filter(r => r.sigma === sigma), cell = { n: g.length, periods: [...new Set(g.map(r => r.p))].sort(), final_ber: {}, iter: {} };
    for (const a of Object.keys(g[0].final)) cell.final_ber[a] = mean(g.map(r => r.final[a]));
    for (const a of ['cached', 'iter_snap', 'iter_raw', 'iter_rescue']) {
      const st = g.flatMap(r => r.log[a].map(e => e.status)), count = {};
      for (const v of st) count[v] = (count[v] || 0) + 1;
      cell.iter[a] = {
        stage_status: count,
        trials_with_program_mutation: g.filter(r => r.log[a].some(e => e.status.endsWith('mutation'))).length,
        trials_with_alignment_drift: g.filter(r => r.log[a].some(e => e.status.endsWith('drift'))).length,
        trials_program_held_all_64: g.filter(r => r.log[a].every(e => /exact|drift/.test(e.status))).length,
        trials_program_held_last_stage: g.filter(r => /exact|drift/.test(r.log[a][DEPTH - 1].status)).length,
        recoveries: g.reduce((c, r) => { let lost = false, n = 0; for (const e of r.log[a]) { const ok = /exact|drift/.test(e.status); if (!ok) lost = true; else if (lost) { n++; lost = false; } } return c + n; }, 0),
      };
    }
    summary[sigma] = cell;
  }
  const out = { command: 'node bench/b009_fixed.cjs' + (holdout ? ' --holdout' : ''), RESCUE_HEALTH, seconds: (Date.now() - t0) / 1000, summary, rows };
  fs.writeFileSync(path.join(__dirname, '../results/b009_fixed' + (holdout ? '_holdout' : '') + '.json'), JSON.stringify(out) + '\n');
  console.log('\n' + JSON.stringify({ summary, seconds: out.seconds }, null, 1));
}
if (require.main === module) main();
module.exports = { trial };
