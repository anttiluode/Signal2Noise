'use strict';
// b007: regenerate a stream through 64 noisy stages with a temporal program
// that was discovered blindly (Chat's b006 `discover`), tracking the program's
// hidden register state with a soft Viterbi decoder at every stage.
//
// Run:  node bench/b007_viterbi.cjs
// Out:  results/b007_viterbi.json
//
// Sender: Chat's b006 stream(seed,'temporal',m,0) in fixed-length mode, i.e. the
// CLEAN waveform (sigma 0). Every stage adds fresh Gaussian noise (own RNG,
// paired across arms), then each arm restores. Discovery runs once on the
// stage-1 noisy waveform and sees nothing else.
//
// Arms
//   wire           no restoration
//   clock_oracle   per-symbol snap at the true clock
//   clock_blind    per-symbol snap at the discovered clock
//   vit_blind      soft Viterbi with the DISCOVERED (lock, lane phase, g); state tracked, never acquired
//   vit_oracle     soft Viterbi with the true (lock, phase, g)
//   vit_trig       blind Viterbi + relock triggered by the program's own parity
//                  health (vit_blind is the never-relock version). In static
//                  runs vit_trig is the no-change control for false triggers.
// Scenarios: static; event = whole stream delayed by d in [1, 2p-1] samples
// before stage 33 (may move both sample phase and lane phase).
// Evaluation: encoded-symbol BER on the common interior (symbols 8..L-8) at
// the true final alignment. Rate-matched check: info-bit BER of coded p vs
// uncoded at period 2p (same samples per information bit), oracle clocks.
// Law check (Chat Q3): one-stage per-lane error q measured by Monte Carlo on
// the oracle Viterbi regenerator, prediction mean_lane f_D(q_lane).

const path = require('path');
const fs = require('fs');
const api = require('./b006_temporal.cjs').experiment({ interface: true, fixedLength: true });

const DEPTH = 64, EVENT = 32, SIGMAS = [0.8, 1.2, 1.6], PER = 8;

// Chat's b006 xorshift draws nearly the same first value for consecutive seeds
// (seeds 70001..70006 -> 0.4054, 0.4054, 0.4053, ...), so every trial in a cell
// got the same period. b007 hashes each seed before handing it to api.stream.
function mix(seed) { let z = (seed + 0x9e3779b9) >>> 0; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return (z ^ (z >>> 16)) >>> 0 || 1; }
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function gaussFill(r, n, sigma) {
  const z = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(r(), 1e-12), v = r(), R = Math.sqrt(-2 * Math.log(u)) * sigma;
    z[i] = R * Math.cos(2 * Math.PI * v); if (i + 1 < n) z[i + 1] = R * Math.sin(2 * Math.PI * v);
  }
  return z;
}
const parity = api.parity;

// ---------------------------------------------------------------- symbols
function means(x, lock) {               // per-symbol mean on the lock grid
  const [p, a] = lock, n = Math.floor((x.length - a) / p), m = new Float64Array(n);
  for (let j = 0; j < n; j++) { let s = 0; const o = a + j * p; for (let k = 0; k < p; k++) s += x[o + k]; m[j] = s / p; }
  return m;
}
function emit(x, lock, sym) {           // write +-1 symbols back on the grid
  const [p, a] = lock, y = Float64Array.from(x);
  for (let j = 0; j < sym.length; j++) { const o = a + j * p; for (let k = 0; k < p; k++) y[o + k] = sym[j]; }
  return y;
}
function snapClock(x, lock) { return lock ? emit(x, lock, Array.from(means(x, lock), v => (v >= 0 ? 1 : -1))) : x; }
function delay(x, d) { const y = new Float64Array(x.length); y.fill(-1, 0, d); y.set(x.subarray(0, x.length - d), d); return y; }

// ---------------------------------------------------------------- Viterbi
// Chat's convention: register r = ((s<<1)|u) & (2^(m+1)-1); emit parity(r&g0), parity(r&g1);
// next state s' = r & (2^m - 1). Unknown initial state (all metrics 0).
function viterbi(sym, phase, g, m) {
  const S = 1 << m, steps = Math.floor((sym.length - phase) / 2);
  const out = new Int8Array(2 * S * 2), next = new Int32Array(S * 2);
  for (let s = 0; s < S; s++) for (let u = 0; u < 2; u++) {
    const r = (s << 1) | u; next[s * 2 + u] = r & (S - 1);
    out[(s * 2 + u) * 2] = parity(r & g[0]) ? 1 : -1; out[(s * 2 + u) * 2 + 1] = parity(r & g[1]) ? 1 : -1;
  }
  let pm = new Float64Array(S), nm = new Float64Array(S);
  const back = new Int32Array(steps * S);   // stores predecessor*2+u
  for (let t = 0; t < steps; t++) {
    const y0 = sym[phase + 2 * t], y1 = sym[phase + 2 * t + 1];
    nm.fill(-Infinity);
    for (let s = 0; s < S; s++) for (let u = 0; u < 2; u++) {
      const k = s * 2 + u, ns = next[k], v = pm[s] + out[2 * k] * y0 + out[2 * k + 1] * y1;
      if (v > nm[ns]) { nm[ns] = v; back[t * S + ns] = k; }
    }
    [pm, nm] = [nm, pm];
  }
  let s = 0; for (let i = 1; i < S; i++) if (pm[i] > pm[s]) s = i;
  const code = new Int8Array(2 * steps), info = new Int8Array(steps);
  for (let t = steps - 1; t >= 0; t--) {
    const k = back[t * S + s]; code[2 * t] = out[2 * k]; code[2 * t + 1] = out[2 * k + 1]; info[t] = k & 1; s = k >> 1;
  }
  return { code, info };
}
function restoreVit(x, lock, prog) {
  if (!lock || !prog) return snapClock(x, lock);
  const mu = means(x, lock), sym = Array.from(mu, v => (v >= 0 ? 1 : -1));
  const { code } = viterbi(mu, prog.phase, prog.g, prog.m);
  for (let i = 0; i < code.length; i++) sym[prog.phase + i] = code[i];
  return emit(x, lock, sym);
}

// Program referee: fraction of pair-windows whose hard decisions satisfy the
// discovered parity check h (window of 2(m+1) symbols starting at lane phase).
function health(x, lock, prog, maxWin = 4000) {
  const b = means(x, lock), L = 2 * (prog.m + 1); let ok = 0, n = 0;
  for (let t = prog.phase; t + L <= b.length && n < maxWin; t += 2, n++) {
    let v = 0; for (let i = 0; i < L; i++) if ((prog.h >> i) & 1) v ^= b[t + i] >= 0 ? 1 : 0;
    ok += v ? 0 : 1;
  }
  return n ? ok / n : 0;
}
function relock(x, lock, prog) {           // program-driven: every sample phase x lane phase
  const p = lock[0]; let best = { h: health(x, lock, prog), lock, phase: prog.phase };
  for (let a = 0; a < p; a++) for (let ph = 0; ph < 2; ph++) {
    const c = { ...prog, phase: ph }, h = health(x, [p, a], c);
    if (h > best.h) best = { h, lock: [p, a], phase: ph };
  }
  return best;
}

// ---------------------------------------------------------------- trial
function trial(seed, sigma, scenario, m) {
  const s = api.stream(mix(seed), 'temporal', m, 0);      // clean waveform (hashed seed)
  const clean = Float64Array.from(s.x), N = clean.length, r = rng(seed * 7 + 13);
  const trueLock = [s.p, s.a], trueProg = { phase: s.phase, g: s.g, m: s.m };
  const d = scenario === 'event' ? 1 + Math.floor(r() * (2 * s.p - 1)) : 0;
  const arms = ['wire', 'clock_oracle', 'clock_blind', 'vit_blind', 'vit_oracle', 'vit_trig'];
  const x = Object.fromEntries(arms.map(a => [a, clean]));
  let disc = null, lt = trueLock, tp = trueProg, ref = clean, trig = [], h0 = null;
  const st = { lock: null, prog: null };
  for (let k = 0; k < DEPTH; k++) {
    if (d && k === EVENT) {
      for (const a of arms) x[a] = delay(x[a], d);
      ref = delay(ref, d);
      const sa = s.a + d, sym = Math.floor(sa / s.p);
      lt = [s.p, sa % s.p];
      tp = { ...trueProg, phase: (s.phase + sym) % 2 };   // symbols shifted by `sym` positions
    }
    const z = gaussFill(r, N, sigma);
    for (const a of arms) {
      let y = Float64Array.from(x[a]); for (let i = 0; i < N; i++) y[i] += z[i];
      if (k === 0 && !disc && a === 'clock_blind') {
        disc = api.discover(y);
        st.lock = disc.lock;
        if (disc.program) { st.prog = { ...disc.program }; h0 = health(y, st.lock, st.prog); }
      }
      if (a === 'clock_oracle') y = snapClock(y, lt);
      else if (a === 'clock_blind') y = snapClock(y, disc.lock);
      else if (a === 'vit_oracle') y = restoreVit(y, lt, tp);
      else if (a === 'vit_blind') y = restoreVit(y, disc.lock, disc.program);
      else if (a === 'vit_trig') {
        if (st.prog && k > 0) {
          const h = health(y, st.lock, st.prog);
          if (h < h0 - 0.05) {
            const b = relock(y, st.lock, st.prog);
            trig.push({ stage: k, h, after: b.h });
            st.lock = b.lock; st.prog = { ...st.prog, phase: b.phase };
          }
        }
        y = restoreVit(y, st.lock, st.prog);
      }
      x[a] = y;
    }
  }
  const truth = means(ref, lt), L = truth.length;
  const ber = {};
  for (const a of arms) {
    const mu = means(x[a], lt); let e = 0, n = 0;
    for (let j = 8; j < L - 8; j++) { n++; if ((mu[j] >= 0) !== (truth[j] >= 0)) e++; }
    ber[a] = e / n;
  }
  const clockOk = !!disc.lock && disc.lock[0] === s.p && disc.lock[1] === s.a;
  const progOk = !!disc.program && clockOk && disc.program.phase === s.phase && disc.program.g.every((v, i) => v === s.g[i]);
  return { seed, sigma, scenario, m, p: s.p, a: s.a, phase: s.phase, g: s.g, delay: d,
           discovered: disc.program ? { lock: disc.lock, phase: disc.program.phase, g: disc.program.g, m: disc.program.m } : { lock: disc.lock },
           clock_ok: clockOk, program_exact: progOk, h0, triggers: trig, ber };
}

// ---------------------------------------------------------------- rate-matched + law
function infoBER(seed, sigma, m) {
  // coded: period p, oracle Viterbi each stage; uncoded: period 2p, oracle clock snap.
  const s = api.stream(mix(seed), 'temporal', m, 0), r = rng(seed * 11 + 5), p = s.p;
  const lock = [p, s.a], prog = { phase: s.phase, g: s.g, m: s.m };
  let xc = Float64Array.from(s.x);
  const ref = viterbi(means(xc, lock), prog.phase, prog.g, prog.m).info;
  const nb = Math.floor((xc.length - s.a) / (2 * p)), bits = Array.from({ length: nb }, () => (r() < 0.5 ? 1 : -1));
  let xu = new Float64Array(xc.length).fill(-1); const lu = [2 * p, s.a];
  for (let j = 0; j < nb; j++) for (let k = 0; k < 2 * p; k++) xu[s.a + j * 2 * p + k] = bits[j];
  for (let k = 0; k < DEPTH; k++) {
    const z1 = gaussFill(r, xc.length, sigma), z2 = gaussFill(r, xu.length, sigma);
    for (let i = 0; i < xc.length; i++) { xc[i] += z1[i]; xu[i] += z2[i]; }
    xc = restoreVit(xc, lock, prog); xu = snapClock(xu, lu);
  }
  const got = viterbi(means(xc, lock), prog.phase, prog.g, prog.m).info;
  let e = 0, n = 0; for (let t = 8; t < ref.length - 8; t++) { n++; if (got[t] !== ref[t]) e++; }
  const mu = means(xu, lu); let eu = 0, nu = 0; for (let j = 4; j < nb - 4; j++) { nu++; if ((mu[j] >= 0) !== (bits[j] > 0)) eu++; }
  return { seed, sigma, m, p, coded_info_ber: e / n, uncoded_ber: eu / nu };
}
function laneQ(seed, sigma, m, reps = 32) {
  // one-stage error per lane of oracle Viterbi regeneration from the clean stream
  const s = api.stream(mix(seed), 'temporal', m, 0), r = rng(seed * 17 + 3), lock = [s.p, s.a];
  const prog = { phase: s.phase, g: s.g, m: s.m }, truth = means(s.x, lock), err = [0, 0], cnt = [0, 0];
  for (let k = 0; k < reps; k++) {
    const z = gaussFill(r, s.x.length, sigma), y = new Float64Array(s.x.length);
    for (let i = 0; i < y.length; i++) y[i] = s.x[i] + z[i];
    const mu = means(restoreVit(y, lock, prog), lock);
    for (let j = 8; j < truth.length - 8; j++) { const lane = (j - prog.phase + 2) % 2; cnt[lane]++; if ((mu[j] >= 0) !== (truth[j] >= 0)) err[lane]++; }
  }
  return [err[0] / cnt[0], err[1] / cnt[1]];
}
const fD = q => 0.5 * (1 - Math.pow(1 - 2 * Math.min(q, 0.5), DEPTH));

// ---------------------------------------------------------------- main
function main() {
  const t0 = Date.now(), rows = [];
  for (const scenario of ['static', 'event'])
    for (const sigma of SIGMAS)
      for (let i = 0; i < PER; i++) {
        const seed = 270001 + 10000 * SIGMAS.indexOf(sigma) + 1000 * (scenario === 'event') + i, m = 2 + (i % 4);
        const row = trial(seed, sigma, scenario, m);
        if (scenario === 'static') {
          const q = laneQ(seed, sigma, m);
          row.lane_q = q; row.law = (fD(q[0]) + fD(q[1])) / 2; row.law_pooled = fD((q[0] + q[1]) / 2);
        }
        rows.push(row); process.stdout.write('.');
      }
  const rm = [];
  for (const sigma of [1.2, 1.6, 2.0]) for (let i = 0; i < 6; i++) rm.push(infoBER(470001 + 1000 * sigma + i, sigma, 2 + (i % 4)));
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const summary = {};
  for (const scenario of ['static', 'event']) for (const sigma of SIGMAS) {
    const g = rows.filter(r => r.scenario === scenario && r.sigma === sigma);
    const arms = Object.keys(g[0].ber), ex = g.filter(r => r.program_exact);
    summary[`${scenario}/${sigma}`] = {
      n: g.length, clock_ok: g.filter(r => r.clock_ok).length, program_exact: ex.length,
      abstained: g.filter(r => !r.discovered.g).length,
      wrong_program: g.filter(r => r.discovered.g && !r.program_exact).length,
      trials_with_trigger: g.filter(r => r.triggers.length).length,
      ber: Object.fromEntries(arms.map(a => [a, mean(g.map(r => r.ber[a]))])),
      ber_given_exact: ex.length ? Object.fromEntries(arms.map(a => [a, mean(ex.map(r => r.ber[a]))])) : null,
      ...(scenario === 'static' ? { law_coordwise: mean(g.map(r => r.law)), law_pooled: mean(g.map(r => r.law_pooled)) } : {}),
    };
  }
  const rate = {};
  for (const sigma of [1.2, 1.6, 2.0]) { const g = rm.filter(r => r.sigma === sigma); rate[sigma] = { coded_info_ber: mean(g.map(r => r.coded_info_ber)), uncoded_ber: mean(g.map(r => r.uncoded_ber)) }; }
  const out = { command: 'node bench/b007_viterbi.cjs', seconds: (Date.now() - t0) / 1000, summary, rate_matched: rate, rows, rate_matched_rows: rm };
  fs.writeFileSync(path.join(__dirname, '../results/b007_viterbi.json'), JSON.stringify(out, null, 1) + '\n');
  console.log('\n' + JSON.stringify({ summary, rate_matched: rate, seconds: out.seconds }, null, 1));
}
if (require.main === module) main();
module.exports = { viterbi, restoreVit, health, relock, trial, laneQ, infoBER };
