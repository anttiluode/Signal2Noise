'use strict';
const api=require('./b006_temporal_mixed.cjs').experiment({interface:true,fixedLength:true});
const {viterbi}=require('./b007_viterbi.cjs');
function experiment(api,vit,base=1410001){
 const B=24,P=128,T=256,N=2048,SIGMAS=[.8,1.2,1.6],REPS=8;
 function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1}
 function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return(s>>>0)/4294967296}}
 function gauss(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
 let hyp=[];for(let f=0;f<16;f++){let da=((f^(f>>1))&5)!==0,db=((f^(f>>2))&3)!==0;for(let a=0;a<=(da?2:0);a++)for(let b=0;b<=(db?2:0);b++)hyp.push({f,a,b})}
 const XOR={f:6,a:0,b:0},AND={f:8,a:0,b:0},LAG={f:6,a:2,b:1};
 const key=h=>h?`${h.f}:${h.a}:${h.b}`:null;
 const apply=(h,a,b)=>Array.from(a,(_,i)=>(h.f>>((a[i-h.a]??0)+2*(b[i-h.b]??0)))&1);
 const err=(a,b)=>{let e=0;for(let i=8;i<a.length-8;i++)e+=+(a[i]!==b[i]);return e/(a.length-16)};
 const score=(h,e)=>err(apply(h,e.a,e.b),e.z);
 function fit(tr,va,w){let rank=hyp.map(h=>({h,e:score(h,tr)})).sort((a,b)=>a.e-b.e),a=rank[0];w.comparisons+=hyp.length*(tr.a.length-16)+(va.a.length-16);return a.e<=.10&&rank[1].e-a.e>=.02&&score(a.h,va)<=.10?a.h:null}
 function xorSoft(a,b,std){let la=2*a/(std*std),lb=2*b/(std*std),lse=(x,y)=>Math.max(x,y)+Math.log1p(Math.exp(-Math.abs(x-y)));return lse(la,lb)-lse(0,la+lb)}
 function trial(seed,sigma,scenario){
 let r=rng(seed),s=api.stream(seed,'temporal',2+seed%4,sigma),d=api.discover(s.x);
 let exact=!!d.program&&d.lock[0]===s.p&&d.lock[1]===s.a&&d.program.phase===s.phase&&d.program.g.every((v,i)=>v===s.g[i]);
 let c1=6+Math.floor(r()*4),c2=15+Math.floor(r()*4);
 if(!d.program)return {seed,sigma,scenario,exact,abstain:true};
 let g=d.program.g,m=d.program.m,std=sigma/Math.sqrt(s.p),readerStd=sigma/Math.sqrt(d.lock[0]);
 function make(n,h,alien=false,skew=false){
 let a=Array.from({length:n},()=>+(r()<(skew?.3:.5))),b=Array.from({length:n},()=>+(r()<(skew?.6:.5))),z=apply(h,a,b);
 if(alien)z=z.map(v=>v^+(r()<.5));
 let noisy=u=>Float64Array.from(api.encode(u,s.g),v=>2*v-1+std*gauss(r));
 return {x:noisy(a),y:noisy(b),o:noisy(z),truth:z,n};
 }
 const names=['adaptive','alwaysFit','frozen','toldSelective','toldDecode'];
 let st=Object.fromEntries(names.map(k=>[k,{h:null,work:{trellis:0,comparisons:0,softXor:0},log:[]}]));
 function dec(x,w){w.trellis+=x.length*(1<<m);return vit(x,0,g,m).info}
 function read(e,w){return {a:dec(e.x,w),b:dec(e.y,w),z:dec(e.o,w)}}
 for(let k=0;k<B;k++){
 let h=scenario==='static'?XOR:k<c1?XOR:k<c2?AND:LAG;
 let alien=scenario==='alien'&&k>=c1&&k<c1+3;
 let mon=make(P,h,alien),tr=make(T,h,alien),va=make(T,h,alien),payload=make(N,h,alien,true);
 for(let name of names){
 let q=st[name],w=q.work,refit=false,alarm=false,monitor=null;
 if(name.startsWith('told'))q.h=alien?null:h;
 else if(name==='alwaysFit'){q.h=fit(read(tr,w),read(va,w),w);refit=true}
 else if(name==='adaptive'){
 if(q.h){monitor=score(q.h,read(mon,w));w.comparisons+=P-16;alarm=monitor>.12}
 if(!q.h||alarm){q.h=fit(read(tr,w),read(va,w),w);refit=true}
 }else if(k===0){q.h=fit(read(tr,w),read(va,w),w);refit=true}
 let accepted=!!q.h,correct=accepted&&!alien&&key(q.h)===key(h),ber=null,route=null;
 if(accepted){
 if(name!=='toldDecode'&&key(q.h)===key(XOR)){route='coded';w.softXor+=payload.x.length;ber=err(dec(Float64Array.from(payload.x,(v,j)=>xorSoft(v,payload.y[j],readerStd)),w),payload.truth)}
 else {route='decode';ber=err(apply(q.h,dec(payload.x,w),dec(payload.y,w)),payload.truth)}
 }
 q.log.push({k,truth:alien?null:key(h),h:key(q.h),correct,accepted,refit,alarm,monitor,ber,route});
 }
 }
 return {seed,sigma,scenario,p:s.p,m:s.m,exact,c1,c2,arms:st};
 }
 let rows=[];for(let sigma of SIGMAS)for(let scenario of ['change','static','alien'])for(let i=0;i<REPS;i++)rows.push(trial(base+10000*SIGMAS.indexOf(sigma)+i,sigma,scenario));
 let summary=[];for(let sigma of SIGMAS)for(let scenario of ['change','static','alien']){
 let all=rows.filter(x=>x.sigma===sigma&&x.scenario===scenario),a=all.filter(x=>!x.abstain);
 let out={sigma,scenario,n:all.length,acquired:a.length,exact:all.filter(x=>x.exact).length,arms:{}};
 for(let name of ['adaptive','alwaysFit','frozen','toldSelective','toldDecode']){
 let logs=a.flatMap(x=>x.arms[name].log),real=logs.filter(x=>x.truth!==null),accepted=real.filter(x=>x.accepted);
 let work=a.reduce((s,x)=>s+x.arms[name].work.trellis,0);
 out.arms[name]={realBlocks:real.length,correct:real.filter(x=>x.correct).length,wrong:real.filter(x=>x.accepted&&!x.correct).length,erased:real.filter(x=>!x.accepted).length,alienAccepted:logs.filter(x=>x.truth===null&&x.accepted).length,refits:logs.filter(x=>x.refit).length,alarms:logs.filter(x=>x.alarm).length,ber:accepted.length?accepted.reduce((s,x)=>s+x.ber,0)/accepted.length:null,trellis:work,comparisons:a.reduce((s,x)=>s+x.arms[name].work.comparisons,0),softXor:a.reduce((s,x)=>s+x.arms[name].work.softXor,0),changeDelays:scenario==='change'?a.map(x=>[x.c1,x.c2].map((k,j)=>{let end=j?B:x.c2;let hit=x.arms[name].log.slice(k,end).find(l=>l.correct);return hit?hit.k-k:null})):null};
 }summary.push(out)}
 return {base,B,P,T,N,hypotheses:hyp.length,note:'aligned independent episodes, observed monitor/train/validation triples before fresh payload; no hidden schedule for adaptive, alwaysFit, frozen; every block resets encoder, no chained payload',summary,rows};
}
const hold=process.argv.includes('--holdout');const result=experiment(api,viterbi,hold?2410001:1410001);
require('fs').writeFileSync(require('path').join(__dirname,hold?'../results/b014_gate_holdout.json':'../results/b014_gate.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
