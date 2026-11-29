'use strict';
// b009_onehop (turn 011): b009 plus a STRICT one-hop rescue arm, and a direct
// test of the hint validation's rejection power against plausible wrong hints.
// Everything else is copied unchanged from b009_iterated.cjs, so the original
// arms reproduce b009's numbers exactly on the same seeds (pairing check).
// Chat (turn 010): b009's iter_rescue keeps the LAST ACCEPTED hint even through
// stages that rejected it, i.e. it is last-good memory + validation, not strict
// one-hop teaching. iter_onehop clears the hint whenever a stage does not use a
// program, so a stage can only be taught by its immediate predecessor.
// b009: ITERATED LEARNING. Does a discovered temporal program survive being
// re-learned from scratch at every one of 64 noisy stages?
//
// Run:  node bench/b009_onehop.cjs --holdout   (same seeds as b009 --holdout)
// Out:  results/b009_onehop_holdout.json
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
const { restoreVit, health, relock } = require('./b007_viterbi.cjs');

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
  return y;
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
  const arms = ['wire', 'oracle', 'cached', 'iter_snap', 'iter_raw', 'iter_rescue', 'iter_onehop'];
  const x = Object.fromEntries(arms.map(a => [a, clean]));
  const log = { iter_snap: [], iter_raw: [], iter_rescue: [], iter_onehop: [], cached: [] };
  let cached = null, hint = null, hint1 = null;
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
          if (a === 'iter_onehop') hint1 = { lock: d.lock, prog: { ...d.program } };
        } else if (a === 'iter_onehop') {
          let used = false;
          if (hint1) {
            const b = relock(y, hint1.lock, hint1.prog);
            if (b.h >= RESCUE_HEALTH) {
              hint1 = { lock: b.lock, prog: { ...hint1.prog, phase: b.phase } };
              status = 'rescued_' + classify(hint1.lock, hint1.prog);
              y = restoreVit(y, hint1.lock, hint1.prog);
              used = true;
            }
          }
          if (!used) { status = 'raw'; hint1 = null; }   // strict: nothing passed on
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

// Rejection power: for each trial stream, one noisy stage; validate (a) the
// true program and (b) every plausible wrong hint = true program with ONE
// interior tap flipped in g0 or g1 (endpoints kept, gcd 1 kept), via the same
// program-driven relock + threshold the rescue uses.
function wrongHints(seed, sigma, m) {
  const s = api.stream(seed, 'temporal', m, 0), r = rng(seed * 13 + 1), N = s.x.length;
  const y = new Float64Array(N), z = gaussFill(r, N, sigma);
  for (let i = 0; i < N; i++) y[i] = s.x[i] + z[i];
  const lock = [s.p, s.a];
  const mask = (g, L) => { let h = 0; for (let i = 0; i < L / 2; i++) { h |= ((g[1] >> (L / 2 - 1 - i)) & 1) << (2 * i); h |= ((g[0] >> (L / 2 - 1 - i)) & 1) << (2 * i + 1); } return h; };
  const gcd = (a, b) => { const deg = x => 31 - Math.clz32(x); while (b) { while (a && deg(a) >= deg(b)) a ^= b << (deg(a) - deg(b)); [a, b] = [b, a]; } return a; };
  const L = 2 * (s.m + 1), test = g => relock(y, lock, { phase: s.phase, m: s.m, g, h: mask(g, L) }).h;
  const hTrue = test(s.g), wrong = [];
  for (const lane of [0, 1]) for (let bit = 1; bit < s.m; bit++) {
    const g = s.g.slice(); g[lane] ^= 1 << bit;
    if (gcd(g[0], g[1]) !== 1) continue;
    wrong.push(test(g));
  }
  return { seed, sigma, m, p: s.p, true_health: hTrue, true_pass: hTrue >= RESCUE_HEALTH,
           wrong_n: wrong.length, wrong_pass: wrong.filter(h => h >= RESCUE_HEALTH).length, wrong_max: Math.max(...wrong, 0) };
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
    for (const a of ['cached', 'iter_snap', 'iter_raw', 'iter_rescue', 'iter_onehop']) {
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
  const wh = [];
  for (const sigma of SIGMAS) for (let i = 0; i < PER; i++) wh.push(wrongHints(base + 10000 * SIGMAS.indexOf(sigma) + i, sigma, 2 + (i % 4)));
  const whs = {};
  for (const sigma of SIGMAS) { const g = wh.filter(r => r.sigma === sigma); whs[sigma] = { true_pass: g.filter(r => r.true_pass).length, n: g.length, wrong_pass: g.reduce((c, r) => c + r.wrong_pass, 0), wrong_tested: g.reduce((c, r) => c + r.wrong_n, 0) }; }
  const out = { command: 'node bench/b009_onehop.cjs' + (holdout ? ' --holdout' : ''), RESCUE_HEALTH, seconds: (Date.now() - t0) / 1000, summary, wrong_hint_summary: whs, rows, wrong_hint_rows: wh };
  fs.writeFileSync(path.join(__dirname, '../results/b009_onehop' + (holdout ? '_holdout' : '') + '.json'), JSON.stringify(out) + '\n');
  console.log('\n' + JSON.stringify({ summary, wrong_hint_summary: whs, seconds: out.seconds }, null, 1));
}
if (require.main === module) main();
module.exports = { trial };
