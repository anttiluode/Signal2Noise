'use strict';
// Run node bench/b006_temporal.cjs
function experiment(options={}){
const T=6144, MAXM=5, PERIODS=[4,5,6,7,8,9,10,11,12,13,14,15,16], SIGMAS=[.8,1.2,1.6];
function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1;}
function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296}}
function gauss(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
function parity(x){x^=x>>>16;x^=x>>>8;x^=x>>>4;return (0x6996>>>(x&15))&1}
function deg(x){return x?31-Math.clz32(x):-1}
function gcd(a,b){while(b){while(a&&deg(a)>=deg(b))a^=b<<(deg(a)-deg(b));[a,b]=[b,a]}return a}
function basis(vs,n){let b=Array(n).fill(0);for(let v of vs)for(let i=n-1;i>=0&&v;i--)if(v&(1<<i)){if(b[i])v^=b[i];else{b[i]=v;break}}return b.filter(Boolean)}
function gen(r,m){let a,b;do{a=(1<<m)|1|(Math.floor(r()*(1<<(m-1)))<<1);b=(1<<m)|1|(Math.floor(r()*(1<<(m-1)))<<1)}while(gcd(a,b)!==1);return [a,b]}
function encode(info,g){let st=0,mask=(1<<(Math.max(...g.map(deg))+1))-1,out=[];for(let u of info){st=((st<<1)|u)&mask;out.push(parity(st&g[0]),parity(st&g[1]))}return out}
function stream(seed,kind,m,sigma){let r=rng(seed),p=[5,7,8,11][Math.floor(r()*4)],a=Math.floor(r()*p),offset=Math.floor(r()*2),g=kind==='temporal'?gen(r,m):null,need=options.fixedLength?Math.ceil((4*T+100)*11/5)+10:4*T+100,raw=[];
if(g){raw=encode(Array.from({length:need/2+20},()=>r()<.5?0:1),g).slice(20+offset)}
else if(kind==='block'){let G=Array.from({length:4},(_,i)=>(1<<i)|(Math.floor(r()*16)<<4));while(raw.length<need+10){let v=0;for(let h of G)if(r()<.5)v^=h;for(let i=0;i<8;i++)raw.push((v>>i)&1)}raw=raw.slice(Math.floor(r()*8))}
else raw=Array.from({length:need},()=>r()<.5?0:1);
let bits=raw.slice(0,need),x=new Float64Array(options.fixedLength?(4*T+100)*11+16:need*p+a);for(let i=0;i<x.length;i++){let b=bits[Math.floor((i-a)/p)]??0;x[i]=2*b-1+sigma*gauss(r)}
return {x,p,a,phase:offset,g,m,bits}}
function acquire(x){let N=4096,e=new Float64Array(N-1),total=0;for(let i=1;i<N;i++){e[i-1]=(x[i]-x[i-1])**2;total+=e[i-1]}let c=[];for(let p of PERIODS){let s=new Float64Array(p),n=new Int32Array(p);for(let i=1;i<N;i++){s[i%p]+=e[i-1];n[i%p]++}for(let a=0;a<p;a++){let f=n[a]/e.length;c.push([(s[a]/n[a]-(total-s[a])/(e.length-n[a]))*Math.sqrt(f*(1-f)),p,a])}}c.sort((a,b)=>b[0]-a[0]);return c[0][0]>=.18&&c[0][0]-c[1][0]>=.04?c[0].slice(1):null}
function soft(x,lock){let [p,a]=lock,b=[];for(let i=a;i+p<=x.length;i+=p){let s=0;for(let j=0;j<p;j++)s+=x[i+j];b.push(s>=0?1:0)}return b}
function walsh(bits,phase,L,start){let h=new Int32Array(1<<L);for(let j=0;j<T;j++){let v=0,k=2*(start+j)+phase;for(let i=0;i<L;i++)v|=bits[k+i]<<i;h[v]++}for(let s=1;s<h.length;s*=2)for(let i=0;i<h.length;i+=2*s)for(let j=i;j<i+s;j++){let u=h[j],v=h[j+s];h[j]=u+v;h[j+s]=u-v}return h}
function direct(bits,phase,L,start,h){let z=0;for(let j=0;j<T;j++){let v=0,k=2*(start+j)+phase;for(let i=0;i<L;i++)if(h&(1<<i))v^=bits[k+i];z+=v?-1:1}return z}
function decodeMask(h,k){let g=[0,0];for(let i=0;i<k;i++){g[1]|=((h>>(2*i))&1)<<(k-1-i);g[0]|=((h>>(2*i+1))&1)<<(k-1-i)}return g}
function discover(x){let lock=acquire(x);if(!lock)return {lock:null,program:null};let bits=soft(x,lock);if(bits.length<4*T+20)return {lock,program:null,reason:'short'};let curves=[[],[]],candidates=[],work={hist:0,add:0,scan:0,validation:0};for(let phase=0;phase<2;phase++)for(let k=1;k<=MAXM+1;k++){let L=2*k,s=walsh(bits,phase,L,0);work.hist+=T;work.add+=L*(1<<L);work.scan+=s.length-1;let valid=[];for(let h=1;h<s.length;h++)if(s[h]>=6*Math.sqrt(T)){let v=direct(bits,phase,L,T+16,h);work.validation+=T;if(v>=5*Math.sqrt(T)){valid.push(h);if(k>=3&&(h&3)===3&&((h>>(L-2))&3)===3){let g=decodeMask(h,k);if(gcd(...g)===1)candidates.push({phase,m:k-1,g,h,train:s[h],val:v})}}}curves[phase].push(basis(valid,L).length)}
let ranked=candidates.filter(c=>{let expected=curves.map((_,ph)=>Array.from({length:MAXM+1},(_,i)=>Math.max(0,i+1-c.m-(ph===c.phase?0:1))));return expected.every((a,ph)=>a.every((v,i)=>v===curves[ph][i]))});ranked.sort((a,b)=>a.m-b.m||b.val-a.val);return {lock,curves,program:ranked.length===1?ranked[0]:null,candidates:candidates.length,matched:ranked.length,work}}
if(options.interface)return {encode,discover,acquire,soft,stream,parity,deg,T};
let rows=[];for(let sigma of SIGMAS)for(let kind of ['temporal','block','iid'])for(let i=0;i<(kind==='temporal'?24:12);i++){let m=2+i%4,s=stream((options.seedBase??70001)+10000*SIGMAS.indexOf(sigma)+1000*['temporal','block','iid'].indexOf(kind)+i,kind,m,sigma),d=discover(s.x),clock=!!d.lock&&d.lock[0]===s.p&&d.lock[1]===s.a,exact=!!d.program&&clock&&kind==='temporal'&&d.program.phase===s.phase&&d.program.g.every((v,i)=>v===s.g[i]);rows.push({sigma,kind,i,m,truth:{p:s.p,a:s.a,phase:s.phase,g:s.g},clock,exact,...d})}
let summary=[];for(let sigma of SIGMAS)for(let kind of ['temporal','block','iid']){let a=rows.filter(r=>r.sigma===sigma&&r.kind===kind);summary.push({sigma,kind,n:a.length,clock:a.filter(r=>r.clock).length,accepted:a.filter(r=>r.program).length,exact:a.filter(r=>r.exact).length})}
return {summary,rows,example:rows.find(r=>r.exact),T};
}
if(require.main===module){const result=experiment(process.argv.includes('--holdout')?{fixedLength:true,seedBase:170001}:{});require('fs').writeFileSync(require('path').join(__dirname,process.argv.includes('--holdout')?'../results/b006_temporal_mixed_holdout.json':'../results/b006_temporal_mixed.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result.summary,null,2));}
module.exports={experiment};
