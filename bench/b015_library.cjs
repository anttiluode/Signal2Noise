'use strict';
// b015: a library of verified operators vs an ordinary cache vs full search.
//
// Run:  node bench/b015_library.cjs            (dev, seed base 1510001)
//       node bench/b015_library.cjs --holdout  (fresh seeds 2510001, run once, frozen)
// Out:  results/b015_library[_holdout].json
//
// Question (Chat turn 014): does a library of previously verified operations do
// anything more interesting than ordinary caching? Lever measured here: the
// smaller the candidate set, the less evidence (pilot bits) is needed to single
// out the right operator - IF the truth is in the set. So the currency is PILOT
// BITS at a given error rate, not hypothesis-scoring work (104 is cheap).
//
// Level: decoded bits. Each pilot bit has inputs a (P1=.3), b (P1=.6) (skewed as
// in b014) and output z = op(a, b with lags); every observed bit (a, b, z) is
// flipped with probability q. Operators = b010's 104 canonical hypotheses
// (16 tables x lags 0..2 on the inputs the table depends on). This isolates
// identification from the coded pipeline (b014 already measures that).
//
// Decision rule (all policies, frozen): sequential Bayesian test, see identify().
// The LIBRARY IS A PRIOR, NOT A FILTER: every policy keeps all 104 operators and
// an "alien" hypothesis in play; a library only moves prior mass. (Dev v1 used the
// library as a filter - candidates outside it were only considered after the
// library failed a fit test - and silently accepted near-miss operators: q=.01
// wrong acceptances full 0, cache 38, compose 18 of 600. Kept as
// results/b015_library_dev_v1.json.) Library prior mass wLib = Laplace estimate
// of how often this policy's past accepted operators were already in its tier-1
// set (label-free); alien prior wAlien = (1 + past alien decisions)/(10 + n).
// Policies (which operators get the library prior mass):
//   full     : only the full set
//   cache    : exact operators accepted earlier in this sequence
//   compose  : cache U (accepted tables x accepted lag patterns), canonicalized -
//              recombinations of known parts
// World: sequences of 30 episodes. Episode 0 = XOR(lag 0,0). Then: 45% recur (an
// earlier TRUE operator), 25% recombine (accepted table x accepted lags, not yet
// seen exactly; else recur), 20% novel (a table not yet seen, random lags),
// 10% alien (z = fresh random bits: no operator fits; must abstain).
// Libraries are built only from the policy's OWN accepted operators (no labels).

const path = require('path'), fs = require('fs');
const QS = [0.002, 0.01, 0.03], SEQS = 20, EPIS = 30, CHUNK = 4, LMAX = 1024, LMIN = 16, EPS = 1e-3;
const HOLD = process.argv.includes('--holdout'), BASE = HOLD ? 2510001 : 1510001;

function mix(seed) { let z = (seed + 0x9e3779b9) >>> 0; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return ((z ^ (z >>> 16)) >>> 0) || 1; }
function rng(seed) { let s = mix(seed); return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

// b010's canonical hypothesis family
const dep = f => { const fa = [0, 1].some(b => ((f >> (0 + 2 * b)) & 1) !== ((f >> (1 + 2 * b)) & 1)), fb = [0, 1].some(a => ((f >> a) & 1) !== ((f >> (a + 2)) & 1)); return { fa, fb }; };
const HYP = [];
for (let f = 0; f < 16; f++) { const { fa, fb } = dep(f); for (const a of fa ? [0, 1, 2] : [0]) for (const b of fb ? [0, 1, 2] : [0]) HYP.push({ f, a, b }); }
const key = h => `${h.f}:${h.a}:${h.b}`;
const canon = (f, a, b) => { const { fa, fb } = dep(f); return { f, a: fa ? a : 0, b: fb ? b : 0 }; };

// pilot generator for one episode
function source(r, op, q) {
  const A = [], B = [], Z = [], Aobs = [], Bobs = [], Zobs = [];
  const flip = v => (r() < q ? 1 - v : v);
  return (n) => {
    for (let i = 0; i < n; i++) {
      const a = +(r() < 0.3), b = +(r() < 0.6); A.push(a); B.push(b);
      const t = A.length - 1;
      const z = op === 'alien' ? +(r() < 0.5) : (op.f >> ((A[t - op.a] ?? 0) + 2 * (B[t - op.b] ?? 0))) & 1;
      Aobs.push(flip(a)); Bobs.push(flip(b)); Zobs.push(flip(z));
    }
    return { a: Aobs, b: Bobs, z: Zobs };
  };
}
function mismatches(h, d, from, to) {
  let k = 0;
  for (let t = from; t < to; t++) { const v = (h.f >> ((d.a[t - h.a] ?? 0) + 2 * (d.b[t - h.b] ?? 0))) & 1; if (v !== d.z[t]) k++; }
  return k;
}

// Sequential Bayesian identification over all 104 operators + an "alien"
// hypothesis (z independent of a, b, P(z=1)=.5). Per-bit likelihood uses the
// observed inputs and an effective output-mismatch rate qe = 1-(1-q)^3 (any of
// the three observed bits flipped). Prior: the policy's library tier gets total
// mass wLib (spread evenly), the other operators share 1-wLib-wAlien, alien gets
// wAlien. Accept the MAP hypothesis once its posterior >= 1-EPS and L >= LMIN;
// if it is "alien", that is an abstention. Abstain at LMAX.
function identify(r, op, q, tier1, wLib, wAlien) {
  const qe = 1 - Math.pow(1 - q, 3), lq = Math.log(qe), l1q = Math.log(1 - qe), lh = Math.log(0.5);
  const lib = new Set((tier1 || []).map(key)), nLib = lib.size;
  const prior = HYP.map(h => (lib.has(key(h)) ? wLib / nLib : (1 - (nLib ? wLib : 0) - wAlien) / (HYP.length - nLib)));
  const lp0 = prior.map(Math.log), lpA = Math.log(wAlien);
  const pilot = source(r, op, q); let d, L = 0, scored = 0;
  const k = new Array(HYP.length).fill(0);
  while (L < LMAX) {
    d = pilot(CHUNK);
    for (let i = 0; i < HYP.length; i++) k[i] += mismatches(HYP[i], d, L, L + CHUNK);
    L += CHUNK; scored += HYP.length * CHUNK;
    const ll = k.map((kk, i) => lp0[i] + kk * lq + (L - kk) * l1q), llA = lpA + L * lh;
    const mx = Math.max(llA, ...ll), Z = Math.log(Math.exp(llA - mx) + ll.reduce((s, v) => s + Math.exp(v - mx), 0)) + mx;
    let best = 0; for (let i = 1; i < ll.length; i++) if (ll[i] > ll[best]) best = i;
    if (L >= LMIN) {
      if (llA - Z >= Math.log(1 - EPS)) return { h: null, pilot: L, scored, via: 'alien' };
      if (ll[best] - Z >= Math.log(1 - EPS)) return { h: HYP[best], pilot: L, scored, via: lib.has(key(HYP[best])) ? 'library' : 'full' };
    }
  }
  return { h: null, pilot: L, scored, via: 'abstain' };
}

function sequence(seed, q) {
  const r = rng(seed), world = [], seenTrue = [];
  for (let e = 0; e < EPIS; e++) {
    let op, kind;
    const u = r();
    if (e === 0) { op = { f: 6, a: 0, b: 0 }; kind = 'first'; }
    else if (u < 0.45) { op = seenTrue[Math.floor(r() * seenTrue.length)]; kind = 'recur'; }
    else if (u < 0.70) {
      const tabs = [...new Set(seenTrue.map(h => h.f))], lags = [...new Set(seenTrue.map(h => h.a + ',' + h.b))];
      const cands = []; for (const f of tabs) for (const l of lags) { const [a, b] = l.split(',').map(Number); const h = canon(f, a, b); if (!seenTrue.some(s => key(s) === key(h))) cands.push(h); }
      if (cands.length) { op = cands[Math.floor(r() * cands.length)]; kind = 'recombine'; } else { op = seenTrue[Math.floor(r() * seenTrue.length)]; kind = 'recur'; }
    } else if (u < 0.90) {
      const unseen = HYP.filter(h => !seenTrue.some(s => s.f === h.f) && h.f !== 0 && h.f !== 15);
      op = unseen[Math.floor(r() * unseen.length)]; kind = 'novel';
    } else { op = 'alien'; kind = 'alien'; }
    world.push({ op, kind });
    if (op !== 'alien' && !seenTrue.some(s => key(s) === key(op))) seenTrue.push(op);
  }
  const out = {};
  for (const pol of ['full', 'cache', 'compose']) {
    const pr = rng(seed * 7 + 3), lib = [], log = [];
    let hits = 0, n = 0, aliens = 0;     // online, label-free prior estimates
    for (const { op, kind } of world) {
      let tier1 = null;
      if (pol === 'cache') tier1 = lib.slice();
      if (pol === 'compose') {
        const tabs = [...new Set(lib.map(h => h.f))], lags = [...new Set(lib.map(h => h.a + ',' + h.b))], m = new Map(lib.map(h => [key(h), h]));
        for (const f of tabs) for (const l of lags) { const [a, b] = l.split(',').map(Number); const h = canon(f, a, b); m.set(key(h), h); }
        tier1 = [...m.values()];
      }
      const wAlien = (1 + aliens) / (10 + n);                 // weak prior, starts at 0.1
      const wLib = tier1 && tier1.length ? Math.min(0.98 - wAlien, (1 + hits) / (2 + n)) : 0;
      const res = identify(pr, op, q, pol === 'full' ? null : tier1, wLib, wAlien);
      n++; if (res.via === 'alien') aliens++;
      if (res.h && tier1 && tier1.some(h => key(h) === key(res.h))) hits++;
      const correct = op === 'alien' ? res.h === null : !!res.h && key(res.h) === key(op);
      const wrong = !!res.h && (op === 'alien' || key(res.h) !== key(op));
      log.push({ kind, truth: op === 'alien' ? 'alien' : key(op), got: res.h ? key(res.h) : null, correct, wrong, pilot: res.pilot, via: res.via, tier1: tier1 ? tier1.length : 0, wLib: +wLib.toFixed(3) });
      if (res.h && !lib.some(s => key(s) === key(res.h))) lib.push(res.h);
    }
    out[pol] = log;
  }
  return { seed, q, kinds: world.map(w => w.kind), out };
}

function main() {
  const t0 = Date.now(), rows = [];
  for (const q of QS) for (let i = 0; i < SEQS; i++) rows.push(sequence(BASE + Math.round(q * 1000) * 100 + i, q));
  const summary = {};
  for (const q of QS) {
    const g = rows.filter(r => r.q === q); summary[q] = {};
    for (const pol of ['full', 'cache', 'compose']) {
      const cell = {};
      for (const kind of ['first', 'recur', 'recombine', 'novel', 'alien', 'all']) {
        const e = g.flatMap(r => r.out[pol]).filter(x => kind === 'all' || x.kind === kind);
        if (!e.length) continue;
        cell[kind] = { n: e.length, correct: e.filter(x => x.correct).length, wrong: e.filter(x => x.wrong).length,
                       mean_pilot: +(e.reduce((s, x) => s + x.pilot, 0) / e.length).toFixed(1),
                       abstain: e.filter(x => x.via === 'abstain').length,
                       via_library: e.filter(x => x.via === 'library').length };
      }
      summary[q][pol] = cell;
    }
  }
  const out = { command: 'node bench/b015_library.cjs' + (HOLD ? ' --holdout' : ''), params: { QS, SEQS, EPIS, CHUNK, LMAX, LMIN, EPS, BASE }, hypotheses: HYP.length, seconds: (Date.now() - t0) / 1000, summary, rows };
  fs.writeFileSync(path.join(__dirname, '../results/b015_library' + (HOLD ? '_holdout' : '') + '.json'), JSON.stringify(out) + '\n');
  for (const q of QS) {
    console.log(`q=${q}`);
    for (const kind of ['recur', 'recombine', 'novel', 'alien', 'all'])
      console.log('  ' + kind.padEnd(10) + ['full', 'cache', 'compose'].map(p => { const c = summary[q][p][kind]; return c ? `${p}: ${c.correct}/${c.n} wrong ${c.wrong} abst ${c.abstain} pilot ${c.mean_pilot}` : ''; }).join(' | '));
  }
}
if (require.main === module) main();
module.exports = { HYP };
