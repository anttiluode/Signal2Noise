'use strict';
// Run node bench/b012_survival.cjs --calibrate or --test [--sigma=1.2|1.6]
const api=require('./b006_temporal_mixed.cjs').experiment({interface:true,fixedLength:true});
const reg=require('./b007_viterbi.cjs');
function bench(api,reg,mode,onlySigma=null){
 const {restoreVit,relock}=reg, sigmas=[1.2,1.6], arms=['raw','onehop'], calN=64,testN=12, depth=mode==='calibrate'?2:64, count=mode==='calibrate'?calN:testN, base=mode==='calibrate'?7120001:8120001;
 const threshold=.5+6*Math.sqrt(.25/4000), checkpoints=[1,2,4,8,16,32,64].filter(d=>d<=depth);
 function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1}
 function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return(s>>>0)/4294967296}}
 function noise(r,n,sigma){let z=new Float64Array(n);for(let i=0;i<n;i+=2){let u=Math.max(r(),1e-12),v=r(),R=Math.sqrt(-2*Math.log(u))*sigma;z[i]=R*Math.cos(2*Math.PI*v);if(i+1<n)z[i+1]=R*Math.sin(2*Math.PI*v)}return z}
 function trial(seed,sigma,m){
  let s=api.stream(seed,'temporal',m,0),x={raw:s.x,onehop:s.x},r=rng(seed^0x31415926),hint=null,first={raw:null,onehop:null},log={raw:[],onehop:[]};
  const same=p=>!!p&&p.m===s.m&&p.g.length===s.g.length&&p.g.every((v,i)=>v===s.g[i]);
  for(let k=1;k<=depth;k++){
   if(arms.every(a=>first[a]!==null))break;
   let z=noise(r,s.x.length,sigma);
   for(let a of arms){if(first[a]!==null)continue;let y=Float64Array.from(x[a],(v,i)=>v+z[i]);let d=api.discover(y),p=d.program,l=d.lock,used='fresh';
    if(!p&&a==='onehop'&&hint){let h=relock(y,hint.lock,hint.prog);if(h.h>=threshold){l=h.lock;p={...hint.prog,phase:h.phase};used='hint'}}
    let ok=same(p);log[a].push({stage:k,status:ok?used:p?'mutation':'abstain',lock:l});
    if(!ok){first[a]=k;continue}
    x[a]=restoreVit(y,l,p);if(a==='onehop')hint={lock:l,prog:p};
   }
  }
  return {seed,sigma,m,p:s.p,g:s.g,firstFailure:first,log};
 }
 function wilson(k,n){if(!n)return [0,1];let z=2.2414,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,w=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.max(0,c-w),Math.min(1,c+w)]}
 let rows=[];for(let si=0;si<sigmas.length;si++){let sigma=sigmas[si];if(onlySigma!==null&&sigma!==onlySigma)continue;for(let i=0;i<count;i++)rows.push(trial(base+10000*si+i,sigma,2+i%4))}
 let summary=[];for(let sigma of sigmas){let group=rows.filter(x=>x.sigma===sigma);if(!group.length)continue;for(let arm of arms){let survived=d=>group.filter(x=>x.firstFailure[arm]===null||x.firstFailure[arm]>d).length,n=group.length,a=survived(1),b=survived(2),p=a/n,s=a?b/a:null;let ciP=wilson(a,n),ciS=wilson(b,a);
 summary.push({sigma,arm,n,stage1:a,stage2:b,p1:p,s,halfLife:s===null||s===0?0:s===1?null:Math.log(.5)/Math.log(s),survival:checkpoints.map(d=>({d,count:survived(d)})),prediction:mode==='calibrate'?[1,2,4,8,16,32,64].map(d=>({d,prob:s===null?0:p*s**(d-1),lo:ciP[0]*ciS[0]**(d-1),hi:ciP[1]*ciS[1]**(d-1)})):null})}}
 return {mode,depth,base,count,threshold,summary,rows};
}
const mode=process.argv.includes('--calibrate')?'calibrate':'test';
const arg=process.argv.find(s=>s.startsWith('--sigma='));
const sigma=arg?Number(arg.split('=')[1]):null;
const result=bench(api,reg,mode,sigma);
require('fs').writeFileSync(require('path').join(__dirname,'../results/b012_'+mode+(sigma===null?'':'_'+sigma)+'.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
