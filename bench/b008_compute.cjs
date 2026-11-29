'use strict';
// Run: node bench/b008_compute.cjs
const api=require('./b006_temporal_mixed.cjs').experiment({interface:true,fixedLength:true});
const parity=api.parity;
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

function experiment(api,viterbi){
 const DEPTH=64,N=2048,SIGMAS=[0,.8,1.2,1.6],REPS=8;
 function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1}
 function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return(s>>>0)/4294967296}}
 function gauss(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
 const make=(r)=>Array.from({length:N},()=>r()<.5?0:1);
 const enc=(u,g)=>Float64Array.from(api.encode(u,g),b=>2*b-1);
 function decode(x,g,m){return viterbi(x,0,g,m)}
 const apply=(a,b,op)=>Array.from(a,(v,i)=>op==='XOR'?v^b[i]:v&b[i]);
 const ber=(a,b,trim=16)=>{let e=0;for(let i=trim;i<a.length-trim;i++)e+=+(a[i]!==b[i]);return e/(a.length-2*trim)};
 function xorSoft(a,b,noise){if(noise===0)return -Math.sign(a*b); // exact symbol XOR
 // LLR for XOR of two independent uniform bits; sign convention: + means bit 1.
 let la=2*a/(noise*noise),lb=2*b/(noise*noise);
 // stable logaddexp forms, log odds for XOR=1
 const lse=(x,y)=>Math.max(x,y)+Math.log1p(Math.exp(-Math.abs(x-y)));
 return lse(la,lb)-lse(0,la+lb);
 }
 function trial(seed,sigma,scenario){
 let r=rng(seed),s=api.stream(seed,'temporal',2+seed%4,sigma),d=api.discover(s.x);
 const correct=!!d.program&&d.lock[0]===s.p&&d.lock[1]===s.a&&d.program.phase===s.phase&&d.program.g.every((v,i)=>v===s.g[i]);
 const base={seed,sigma,scenario,p:s.p,m:s.m,g:s.g,discovery:correct,accepted:!!d.program};
 if(!d.program||!d.lock)return {...base,abstain:true};
 // Blind policies use d.program only. Oracle encoder creates external operand streams.
 let g=d.program.g,m=d.program.m,p=d.lock[0],std=sigma/Math.sqrt(s.p),initial=make(r),truth=initial;
 let arms={selective:enc(initial,s.g),decode_all:enc(initial,s.g),coded_only:enc(initial,s.g),coded_hard:enc(initial,s.g)};
 let unc=initial.map(b=>2*b-1);
 let work=Object.fromEntries(Object.keys(arms).map(k=>[k,{trellis:0,encode:0,symbolOps:0}]));
 let opCounts={XOR:0,AND:0},history=[];
 for(let t=0;t<DEPTH;t++){
 let op=scenario==='xor'?'XOR':(t%4===2?'AND':'XOR');opCounts[op]++;
 let operand=make(r),coded=enc(operand,s.g);
 truth=apply(truth,operand,op);
 let z1=Float64Array.from(coded,()=>std*gauss(r)),z2=Float64Array.from(coded,()=>std*gauss(r));
 let b=Float64Array.from(coded,(v,i)=>v+z2[i]);
 for(let k of Object.keys(arms)){
 let x=Float64Array.from(arms[k],(v,i)=>v+z1[i]),w=work[k];
 if(k==='decode_all'||(k==='selective'&&op==='AND')){
 let xdec=decode(x,g,m).info,bdec=decode(b,g,m).info;w.trellis+=2*N*(1<<m)*2;
 arms[k]=enc(apply(xdec,bdec,op),g);w.encode+=2*N;w.symbolOps+=N;
 }else{
 let y=Float64Array.from(x,(v,i)=>{if(op==='XOR')return k==='coded_hard'?-(v>=0?1:-1)*(b[i]>=0?1:-1):xorSoft(v,b[i],sigma/Math.sqrt(p));return (v>=0&&b[i]>=0)?1:-1});
 arms[k]=Float64Array.from(decode(y,g,m).code);w.trellis+=N*(1<<m)*2;w.symbolOps+=2*N;
 }
 }
 // uncoded same samples/info bit; averaging two independent Gaussian samples per coded pair
 unc=unc.map((v,i)=>{let a=v+(z1[2*i]+z1[2*i+1])/2,bv=2*operand[i]-1+(z2[2*i]+z2[2*i+1])/2;let aa=+(a>=0),bb=+(bv>=0);return 2*(op==='XOR'?aa^bb:aa&bb)-1});
 if([0,2,7,31,63].includes(t)){
 let es={};for(let k of Object.keys(arms))es[k]=ber(decode(arms[k],g,m).info,truth);es.uncoded=ber(unc.map(x=>+(x>=0)),truth);history.push({stage:t+1,op,ber:es});
 }
 }
 return {...base,abstain:false,opCounts,work,history,ber:history.at(-1).ber};
 }
 let rows=[];for(let sigma of SIGMAS)for(let scenario of ['xor','mixed'])for(let i=0;i<REPS;i++)rows.push(trial(810001+10000*SIGMAS.indexOf(sigma)+i,sigma,scenario));
 let summary=[];for(let sigma of SIGMAS)for(let scenario of ['xor','mixed']){let all=rows.filter(x=>x.sigma===sigma&&x.scenario===scenario),a=all.filter(x=>!x.abstain);let keys=Object.keys(a[0]?.ber||{});summary.push({sigma,scenario,n:all.length,discovered:a.length,exact:all.filter(x=>x.discovery).length,ber:Object.fromEntries(keys.map(k=>[k,a.reduce((s,x)=>s+x.ber[k],0)/a.length])),work:a[0]?.work});}
 return {note:'symbol means simulate Gaussian averaging exactly; separate noisy waveform discovery; no timing event; known operation schedule; rate matched uncoded; conditional BER, abstentions explicit',N,DEPTH,rows,summary};
}
const result=experiment(api,viterbi);
require('fs').writeFileSync(require('path').join(__dirname,'../results/b008_compute.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
