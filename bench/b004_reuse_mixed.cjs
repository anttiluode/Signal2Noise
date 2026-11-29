'use strict';
// Run: node bench/b004_reuse.cjs
function experiment(){
const N=15,K=7,M=300,QS=[.005,.03,.08],LIMIT=15;
function mix(seed){let z=(seed+0x9e3779b9)>>>0;z=Math.imul(z^(z>>>16),0x85ebca6b)>>>0;z=Math.imul(z^(z>>>13),0xc2b2ae35)>>>0;return ((z^(z>>>16))>>>0)||1;}
function rng(seed){let s=mix(seed);return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296}}
function parity(x){x^=x>>>16;x^=x>>>8;x^=x>>>4;return (0x6996>>>(x&15))&1}
function wt(x){let z=0;while(x){x&=x-1;z++}return z}
function basis(vs,n){let b=Array(n).fill(0);for(let v of vs){for(let i=n-1;i>=0&&v;i--)if(v&(1<<i)){if(b[i])v^=b[i];else{b[i]=v;break}}}for(let i=0;i<n;i++)if(b[i])for(let j=i+1;j<n;j++)if(b[j]&(1<<i))b[j]^=b[i];return b.filter(Boolean)}
function span(b){let a=[0];for(let v of b)a=a.concat(a.map(x=>x^v));return a}
function makeCode(seed){let r=rng(seed);for(;;){let g=basis(Array.from({length:K},()=>Math.floor(r()*(1<<N))),N);if(g.length!==K)continue;let c=span(g);if(c.slice(1).some(x=>wt(x)<4))continue;let d=basis(Array.from({length:1<<N},(_,i)=>i).filter(h=>g.every(v=>!parity(h&v))),N);return {g,c,d}}}
function stream(code,q,seed){let r=rng(seed),offset=Math.floor(r()*N),a=[];while(a.length<2*M*N+2*N){let v=code?code.c[Math.floor(r()*code.c.length)]:Math.floor(r()*(1<<N));for(let i=0;i<N;i++)a.push(((v>>i)&1)^(r()<q?1:0))}return {bits:a.slice(offset),phase:(N-offset)%N}}
function words(bits,n,o,start,m){let a=[];for(let j=start;j<start+m;j++){let v=0;for(let i=0;i<n;i++)v|=bits[o+j*n+i]<<i;a.push(v)}return a}
function scores(w,n){let a=new Int32Array(1<<n);for(let v of w)a[v]++;for(let step=1;step<a.length;step*=2)for(let i=0;i<a.length;i+=2*step)for(let j=i;j<i+step;j++){let u=a[j],v=a[j+step];a[j]=u+v;a[j+step]=u-v}return a}
function score(w,h){let s=0;for(let v of w)s+=parity(v&h)?-1:1;return s}
function equal(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i])}
function fresh(bits){let best=null,work={hist:0,add:0,scan:0,closure:0,directParity:0,validationParity:0};for(let n=5;n<=LIMIT;n++)for(let o=0;o<n;o++){let w=words(bits,n,o,0,M),s=scores(w,n);work.hist+=M;work.add+=n*(1<<n);work.scan+=(1<<n)-1;work.directParity+=M*((1<<n)-1);let hi=4.5*Math.sqrt(M),lo=2.5*Math.sqrt(M),c=[];for(let h=1;h<s.length;h++)if(s[h]>=hi)c.push(h);c.sort((a,b)=>s[b]-s[a]||a-b);let d=[];for(let h of c){if(d.length>=n-1)break;let b=basis([...d,h],n);if(b.length===d.length)continue;let sp=span(b).slice(1);work.closure+=sp.length;if(sp.filter(x=>s[x]>=lo).length>=.8*sp.length)d=b}if(!best||d.length/n>best.d.length/best.n)best={n,o,d}}
let pass=validate(bits,best,work);return {candidate:best,pass,work}}
function validate(bits,c,w){if(!c.d.length)return false;let a=words(bits,c.n,c.o,M,M);w.validationParity+=M*c.d.length;return c.d.every(h=>score(a,h)>=3.5*Math.sqrt(M))}
function lookup(bits,lib){let best=null,w={lookupParity:0,validationParity:0};for(let c of lib)for(let o=0;o<c.n;o++){let a=words(bits,c.n,o,0,M),s=c.d.map(h=>score(a,h));w.lookupParity+=M*c.d.length;let min=Math.min(...s);if(!best||min>best.min)best={n:c.n,o,d:c.d,min}}let pass=best&&best.min>=4.5*Math.sqrt(M)&&validate(bits,best,w);return {candidate:best,pass:!!pass,work:w}}
function exact(c,truth,phase){return !!(c&&truth&&c.n===N&&c.o===phase&&equal(c.d,truth.d))}
let audits=[];for(let n of [5,8,10,15]){let r=rng(90+n),w=Array.from({length:M},()=>Math.floor(r()*(1<<n))),s=scores(w,n);let mismatches=0;for(let h=0;h<s.length;h++)if(s[h]!==score(w,h))mismatches++;audits.push({n,masks:s.length,mismatches})}
let lib=[],train=[];for(let i=0;i<6;i++){let c=makeCode(101+i),x=stream(c,.005,500+i),f=fresh(x.bits);train.push({i,exact:exact(f.candidate,c,x.phase),pass:f.pass,work:f.work});if(f.pass)lib.push({n:f.candidate.n,d:f.candidate.d})}
let rows=[];for(let q of QS)for(let kind of ['repeat','novel','iid'])for(let i=0;i<6;i++){let truth=kind==='iid'?null:makeCode(kind==='repeat'?101+i:1001+i),x=stream(truth,q,5000+100*QS.indexOf(q)+10*['repeat','novel','iid'].indexOf(kind)+i),f=fresh(x.bits),l=lookup(x.bits,lib);rows.push({kind,q,i,phase:x.phase,fresh_exact:exact(f.candidate,truth,x.phase),fresh_pass:f.pass,library_exact:exact(l.candidate,truth,x.phase),library_pass:l.pass,hybrid_exact:l.pass?exact(l.candidate,truth,x.phase):f.pass&&exact(f.candidate,truth,x.phase),hybrid_accept:l.pass||f.pass,fresh_work:f.work,library_work:l.work})}
let summary=[];for(let q of QS)for(let kind of ['repeat','novel','iid']){let a=rows.filter(r=>r.q===q&&r.kind===kind);summary.push({q,kind,n:a.length,fresh_exact:a.filter(r=>r.fresh_exact).length,fresh_accept:a.filter(r=>r.fresh_pass).length,library_exact_accepted:a.filter(r=>r.library_exact&&r.library_pass).length,library_accept:a.filter(r=>r.library_pass).length,hybrid_exact:a.filter(r=>r.hybrid_exact).length,hybrid_accept:a.filter(r=>r.hybrid_accept).length})}
return {model:"symbol-domain BSC, clock assumed correct; independent validation words; library built by fresh discovery",audits,train,summary,rows,library_size:lib.length,example_fresh_work:rows[0].fresh_work,example_library_work:rows[0].library_work};
}
const result=experiment();
require('fs').writeFileSync(require('path').join(__dirname,'../results/b004_reuse_mixed.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({audits:result.audits,summary:result.summary,example_fresh_work:result.example_fresh_work,example_library_work:result.example_library_work},null,2));
