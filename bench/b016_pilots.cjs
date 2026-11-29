'use strict';
const api=require('./b006_temporal_mixed.cjs').experiment({interface:true,fixedLength:true});
const {viterbi}=require('./b007_viterbi.cjs');
function experiment(api,vit,base=1610001){
const B=24,C=64,N=2048,SIGMAS=[.8,1.2,1.6],REPS=8;
function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1}
function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return(s>>>0)/4294967296}}
function gauss(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
const hyp=[];for(let f=0;f<16;f++){let da=((f^(f>>1))&5)!==0,db=((f^(f>>2))&3)!==0;for(let a=0;a<=(da?2:0);a++)for(let b=0;b<=(db?2:0);b++)hyp.push({f,a,b})}
const X={f:6,a:0,b:0},A={f:8,a:0,b:0},L={f:6,a:2,b:1};
const key=h=>h?`${h.f}:${h.a}:${h.b}`:null,apply=(h,a,b)=>Array.from(a,(_,i)=>(h.f>>((a[i-h.a]??0)+2*(b[i-h.b]??0)))&1);
function errors(h,e){let k=0;for(let i=8;i<e.a.length-8;i++)k+=+(((h.f>>((e.a[i-h.a]??0)+2*(e.b[i-h.b]??0)))&1)!==e.z[i]);return k}
function ber(a,b){let k=0;for(let i=8;i<a.length-8;i++)k+=+(a[i]!==b[i]);return k/(a.length-16)}
function xorSoft(a,b,std){let la=2*a/(std*std),lb=2*b/(std*std),lse=(x,y)=>Math.max(x,y)+Math.log1p(Math.exp(-Math.abs(x-y)));return lse(la,lb)-lse(0,la+lb)}
function trial(seed,sigma,scenario){
let r=rng(seed),s=api.stream(seed,'temporal',2+seed%4,sigma),d=api.discover(s.x);
let exact=!!d.program&&d.lock[0]===s.p&&d.lock[1]===s.a&&d.program.phase===s.phase&&d.program.g.every((v,i)=>v===s.g[i]);
if(!d.program)return {seed,sigma,scenario,exact,abstain:true};
let g=d.program.g,m=d.program.m,std=sigma/Math.sqrt(s.p),readerStd=sigma/Math.sqrt(d.lock[0]),c1=6+Math.floor(r()*4),c2=15+Math.floor(r()*4);
function make(n,h,alien=false,skew=false){
let a=Array.from({length:n},()=>+(r()<(skew?.3:.5))),b=Array.from({length:n},()=>+(r()<(skew?.6:.5))),z=apply(h,a,b);
if(alien)z=z.map(v=>v^+(r()<.5));
let noisy=u=>Float64Array.from(api.encode(u,s.g),v=>2*v-1+std*gauss(r));return {x:noisy(a),y:noisy(b),o:noisy(z),truth:z,n}}
const names=['fixed','sequential','toldSelective','toldDecode'];
let st=Object.fromEntries(names.map(k=>[k,{h:null,w:{trellis:0,pilotBits:0,comparisons:0,softXor:0},log:[]}]));
function dec(x,w){w.trellis+=x.length*(1<<m);return vit(x,0,g,m).info}
function read(e,w){w.pilotBits+=3*e.n;return {a:dec(e.x,w),b:dec(e.y,w),z:dec(e.o,w)}}
function fitFixed(tr,va,w){let rank=hyp.map(h=>({h,e:errors(h,tr)/(tr.a.length-16)})).sort((a,b)=>a.e-b.e),a=rank[0];w.comparisons+=104*(tr.a.length-16)+va.a.length-16;return a.e<=.10&&rank[1].e-a.e>=.02&&errors(a.h,va)/(va.a.length-16)<=.10?a.h:null}
function identify(chunks,w){
let k=Array(104).fill(0),n=0;
for(let i=0;i<8;i++){
let e=read(chunks[i],w);n+=C-16;for(let j=0;j<104;j++)k[j]+=errors(hyp[j],e);w.comparisons+=104*(C-16);
let ll=k.map(x=>Math.log(.9/104)+x*Math.log(.06)+(n-x)*Math.log(.94)),alien=Math.log(.1)+n*Math.log(.5),best=ll.indexOf(Math.max(...ll)),mx=Math.max(alien,ll[best]),z=mx+Math.log(Math.exp(alien-mx)+ll.reduce((a,v)=>a+Math.exp(v-mx),0));
if(alien-z>=Math.log(.999))return null;
if(ll[best]-z>=Math.log(.999)){
let va=read(chunks[8],w);w.comparisons+=C-16;
return errors(hyp[best],va)/(C-16)<=.10?hyp[best]:null;
}
}return null;
}
for(let j=0;j<B;j++){
let h=scenario==='static'?X:j<c1?X:j<c2?A:L,alien=scenario==='alien'&&j>=c1&&j<c1+3;
let mon=make(128,h,alien),tr=make(256,h,alien),va=make(256,h,alien),short=make(C,h,alien),chunks=Array.from({length:9},()=>make(C,h,alien)),payload=make(N,h,alien,true);
for(let name of names){let q=st[name],w=q.w,alarm=false,refit=false,before=w.pilotBits;
if(name.startsWith('told'))q.h=alien?null:h;
else{
if(q.h){let e=read(name==='fixed'?mon:short,w);w.comparisons+=e.a.length-16;alarm=errors(q.h,e)/(e.a.length-16)>.12}
if(!q.h||alarm){refit=true;q.h=name==='fixed'?fitFixed(read(tr,w),read(va,w),w):identify(chunks,w)}
}
let correct=!!q.h&&!alien&&key(q.h)===key(h),be=null;
if(q.h){if(name!=='toldDecode'&&key(q.h)===key(X)){w.softXor+=payload.x.length;be=ber(dec(Float64Array.from(payload.x,(v,i)=>xorSoft(v,payload.y[i],readerStd)),w),payload.truth)}else be=ber(apply(q.h,dec(payload.x,w),dec(payload.y,w)),payload.truth)}
q.log.push({j,truth:alien?null:key(h),h:key(q.h),correct,alarm,refit,ber:be,pilotBits:w.pilotBits-before})
}
}
return {seed,sigma,scenario,exact,p:s.p,m:s.m,c1,c2,arms:st}
}
let rows=[];for(let sigma of SIGMAS)for(let scenario of ['change','static','alien'])for(let i=0;i<REPS;i++)rows.push(trial(base+10000*SIGMAS.indexOf(sigma)+i,sigma,scenario));
let summary=[];for(let sigma of SIGMAS)for(let scenario of ['change','static','alien']){
let all=rows.filter(x=>x.sigma===sigma&&x.scenario===scenario),a=all.filter(x=>!x.abstain),out={sigma,scenario,n:all.length,acquired:a.length,exact:all.filter(x=>x.exact).length,arms:{}};
for(let name of ['fixed','sequential','toldSelective','toldDecode']){
let logs=a.flatMap(x=>x.arms[name].log),real=logs.filter(x=>x.truth!==null),acc=real.filter(x=>x.h!==null),sum=k=>a.reduce((s,x)=>s+x.arms[name].w[k],0);
out.arms[name]={correct:real.filter(x=>x.correct).length,real:real.length,wrong:acc.filter(x=>!x.correct).length,erased:real.length-acc.length,alienAccepted:logs.filter(x=>x.truth===null&&x.h).length,alarms:logs.filter(x=>x.alarm).length,refits:logs.filter(x=>x.refit).length,ber:acc.length?acc.reduce((s,x)=>s+x.ber,0)/acc.length:null,pilotBits:sum('pilotBits'),trellis:sum('trellis'),comparisons:sum('comparisons'),softXor:sum('softXor')}
}summary.push(out)}
return {base,params:{B,C,N,SIGMAS,REPS},note:'independent reset-coded pilot chunks, all three channels charged; 6% pseudo-likelihood mismatch heuristic, uniform operator prior plus alien, independent validation; not a calibrated posterior; oracle gate metadata free',summary,rows}
}
const hold=process.argv.includes('--holdout');const result=experiment(api,viterbi,hold?2610001:1610001);
require('fs').writeFileSync(require('path').join(__dirname,hold?'../results/b016_pilots_holdout.json':'../results/b016_pilots.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
