'use strict';
// Run node bench/b010_operator.cjs
const api=require('./b006_temporal_mixed.cjs').experiment({interface:true,fixedLength:true});
const {viterbi}=require('./b007_viterbi.cjs');
function experiment(api,viterbi,seedBase=910001){
 const N=1024, SIGMAS=[.8,1.2,1.6],REPS=8;
 function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1}
 function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return(s>>>0)/4294967296}}
 function gauss(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
 // bit index = a+2*b; only delays of inputs on which the truth table depends.
 const hyp=[];for(let f=0;f<16;f++){let da=((f^(f>>1))&5)!==0,db=((f^(f>>2))&3)!==0;for(let a=0;a<=(da?2:0);a++)for(let b=0;b<=(db?2:0);b++)hyp.push({f,a,b})}
 const target=[{f:6,a:0,b:0},{f:8,a:0,b:0},{f:14,a:0,b:0},{f:5,a:0,b:0},{f:6,a:2,b:1},{f:8,a:1,b:2},{f:9,a:0,b:0},{f:10,a:2,b:0}];
 const key=h=>h?`${h.f}:${h.a}:${h.b}`:null;
 function apply(h,a,b){return Array.from(a,(_,i)=>(h.f>>((a[i-h.a]??0)+2*(b[i-h.b]??0)))&1)}
 function bits(r,p){return Array.from({length:N},()=>+(r()<p))}
 function enc(u,g){return Float64Array.from(api.encode(u,g),b=>2*b-1)}
 function noisy(u,g,std,r){return Float64Array.from(enc(u,g),v=>v+std*gauss(r))}
 function dec(y,g,m){return viterbi(y,0,g,m).info}
 function err(a,b){let e=0;for(let i=16;i<a.length-16;i++)e+=+(a[i]!==b[i]);return e/(a.length-32)}
 function episode(r,h,kind,g,std,skew=false){
 let a=bits(r,kind==='ambiguous'?0:(skew?.2:.5)),b=bits(r,skew?.7:.5),z=apply(h,a,b);
 if(kind==='shuffle'){// permute inputs against the output, independently per episode
 a=a.slice(N/2).concat(a.slice(0,N/2));b=b.slice(N/3|0).concat(b.slice(0,N/3|0));
 }else if(kind==='third'){let c=bits(r,.5);z=z.map((v,i)=>v^c[i]);}
 else if(kind==='marginal'){z=bits(r,.25)}
 return {a,b,z,x:noisy(a,g,std,r),y:noisy(b,g,std,r),o:noisy(z,g,std,r)};
 }
 function fit(train,val){
 let ranked=hyp.map(h=>({h,e:err(apply(h,train.a,train.b),train.z)})).sort((a,b)=>a.e-b.e);
 let winner=ranked[0],margin=ranked[1].e-winner.e,ve=err(apply(winner.h,val.a,val.b),val.z);
 return {h:winner.e<=.10&&margin>=.02&&ve<=.10?winner.h:null,best:winner.h,trainError:winner.e,margin,valError:ve,comparisons:hyp.length*(N-32)+(N-32)};
 }
 function localXor(a,b,std){if(std===0)return -Math.sign(a*b);let la=2*a/(std*std),lb=2*b/(std*std);const lse=(x,y)=>Math.max(x,y)+Math.log1p(Math.exp(-Math.abs(x-y)));return lse(la,lb)-lse(0,la+lb)}
 let rows=[];
 for(let si=0;si<SIGMAS.length;si++)for(let i=0;i<REPS;i++){
 let sigma=SIGMAS[si],seed=seedBase+10000*si+i,r=rng(seed);
 let s=api.stream(seed,'temporal',2+i%4,sigma),d=api.discover(s.x);
 let exactProgram=!!d.program&&d.lock[0]===s.p&&d.lock[1]===s.a&&d.program.phase===s.phase&&d.program.g.every((v,j)=>v===s.g[j]);
 for(let kind of ['real','shuffle','third','marginal','ambiguous']){
 let h=kind==='real'?target[i]:kind==='marginal'||kind==='ambiguous'?target[1]:target[0];
 let row={sigma,i,seed,kind,p:s.p,m:s.m,truth:h,exactProgram,accepted:false,correct:false};
 if(!d.program||!d.lock){rows.push({...row,codeAbstain:true});continue}
 let g=d.program.g,m=d.program.m,std=sigma/Math.sqrt(s.p),readerStd=sigma/Math.sqrt(d.lock[0]);
 let train=episode(r,h,kind,s.g,std),val=episode(r,h,kind,s.g,std);
 const read=e=>({a:dec(e.x,g,m),b:dec(e.y,g,m),z:dec(e.o,g,m)});
 let f=fit(read(train),read(val));row.fit=f;row.accepted=!!f.h;row.correct=kind==='real'&&key(f.h)===key(h)&&exactProgram;
 // All decoys are still valid convolutional streams. Test execution only on real operators.
 if(f.h&&kind==='real'){
 let test=episode(r,h,'real',s.g,std,true),a=dec(test.x,g,m),b=dec(test.y,g,m);
 let predicted=apply(f.h,a,b),oracle=apply(h,a,b);
 let immediateXor=f.h.f===6&&!f.h.a&&!f.h.b;
 let scheduled=immediateXor?dec(Float64Array.from(test.x,(x,j)=>localXor(x,test.y[j],readerStd)),g,m):predicted;
 row.test={skew:[.2,.7],decodeAllBER:err(predicted,test.z),scheduledBER:err(scheduled,test.z),oracleOperatorBER:err(oracle,test.z),codedDomain:immediateXor,trellisDecodes:immediateXor?1:2};
 }
 rows.push(row);
 }
 }
 let summary=[];for(let sigma of SIGMAS)for(let kind of ['real','shuffle','third','marginal','ambiguous']){let a=rows.filter(x=>x.sigma===sigma&&x.kind===kind),t=a.filter(x=>x.test);summary.push({sigma,kind,n:a.length,codeAbstain:a.filter(x=>x.codeAbstain).length,accepted:a.filter(x=>x.accepted).length,correct:a.filter(x=>x.correct).length,wrongAccepted:kind==='real'?a.filter(x=>x.accepted&&!x.correct).length:null,testN:t.length,meanScheduledBER:t.length?t.reduce((s,x)=>s+x.test.scheduledBER,0)/t.length:null,meanDecodeAllBER:t.length?t.reduce((s,x)=>s+x.test.decodeAllBER,0)/t.length:null})}
 return {note:'known aligned symbol means for I/O; code discovered separately from waveform; 16 Boolean maps with independent active-input lags 0..2; train and validation independent; test skewed; ambiguity control has constant A and no unique operator',N,hypotheses:hyp.length,rows,summary};
}
const holdout=process.argv.includes('--holdout');
const result=experiment(api,viterbi,holdout?1910001:910001);
require('fs').writeFileSync(require('path').join(__dirname,holdout?'../results/b010_operator_holdout.json':'../results/b010_operator.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
