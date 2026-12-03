{
/* ================= utilities ================= */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>n>=1e6?(n/1e6).toFixed(1).replace(/\.0$/,'')+'M':n>=1e4?Math.round(n/1e3)+'k':n>=1e3?(n/1e3).toFixed(1).replace(/\.0$/,'')+'k':String(Math.round(n));
const pct=(x,d=0)=>(x*100).toFixed(d)+'%';
const sgn=x=>(x>=0?'+':'')+Math.round(x*100)+'%';
const today=new Date();today.setHours(12,0,0,0);
const D=730;
const dayDate=i=>{const d=new Date(today);d.setDate(d.getDate()-(D-1-i));return d};
const MO=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dlab=(i,y)=>{const d=dayDate(i);return MO[d.getMonth()]+' '+d.getDate()+(y?', '+d.getFullYear():'')};
const noIds=s=>String(s??'').replace(/\s*\((?:#\d+(?:,\s*)?)+\)/g,'').replace(/#(\d+)\b/g,'').replace(/\s+([.,;:])/g,'$1').replace(/\s{2,}/g,' ');
const fdate=s=>{if(!s)return'';const d=new Date(s);return isNaN(d)?'':MO[d.getMonth()]+' '+d.getDate()+', '+d.getFullYear()};
const alpha=(hex,a)=>{const h=hex.replace('#','');return`rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${a})`};
const api=async(path,opt)=>{const r=await fetch(path,opt);if(!r.ok){let m=r.status+'';try{m=(await r.json()).detail||m}catch(e){}throw new Error(m)}return r.json()};
const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),4000)}

/* ================= platforms ================= */
const PKEYS=['x','instagram','youtube','tiktok','news','blogs','forums','web'];
const PNAMES={x:'X',instagram:'Instagram',youtube:'YouTube',tiktok:'TikTok',news:'News sites',blogs:'Blogs',forums:'Forums & reviews',web:'Company & other sites'};
const PCOLS={x:'#7a7a74',instagram:'#c2408f',youtube:'#d42a2a',tiktok:'#00b8b0',news:'#9a7440',blogs:'#8a5cf0',forums:'#2e9e4f',web:'#3b6fe0'};
const LENS={self:'You',competitor:'Competitors',tech:'Market & tech'};
let PLAT=[],PK=[];
const ptag=(j,cls='plat')=>`<span class="${cls}" style="--pc:${PCOLS[PK[j]]}">${PLAT[j]}</span>`;

/* ======== data adapter: Candor report -> view model ======== */
function adapt(rep){
  const present=new Set(rep.points.map(p=>p.platform||'web'));
  PK=PKEYS.filter(k=>present.has(k));PLAT=PK.map(k=>PNAMES[k]);
  const pidx=Object.fromEntries(PK.map((k,j)=>[k,j]));
  const nar=Object.fromEntries(rep.narratives.map(n=>[n.id,n]));
  const tops=[...rep.topics].sort((a,b)=>b.size-a.size);
  const main=tops.slice(0,5),tk={};main.forEach((t,k)=>tk[t.id]=k);
  const N=main.map((t,k)=>({id:'t'+t.id,tid:t.id,k,label:t.label,summary:t.summary||'',
    narratives:t.narrative_ids.map(i=>nar[i]).filter(Boolean).sort((a,b)=>b.size-a.size)}));
  const rest=tops.slice(5);
  N.push({id:'other',tid:null,k:5,label:'Other',summary:'Smaller topics and sources that did not fit a narrative.',
    narratives:rest.flatMap(t=>t.narrative_ids.map(i=>nar[i])).filter(Boolean).sort((a,b)=>b.size-a.size)});
  N.forEach(n=>{const kw={};n.narratives.forEach(x=>(x.keywords||[]).slice(0,6).forEach(w=>kw[w]=(kw[w]||0)+x.size));n.kw=Object.entries(kw).sort((a,b)=>b[1]-a[1]).slice(0,8).map(e=>e[0])});
  const V=N.map(()=>Array.from({length:D},()=>new Array(PK.length).fill(0)));
  const now=today.getTime();let id=0;
  const refs=rep.points.map(p=>{
    const k=p.topic_id!=null&&p.topic_id in tk?tk[p.topic_id]:5;
    const t=p.published_at?new Date(p.published_at).getTime():NaN;
    let day=isNaN(t)?null:D-1-Math.round((now-t)/864e5);if(day!=null&&day>D-1)day=D-1;
    const j=pidx[p.platform||'web'];
    if(day!=null&&day>=0)V[k][day][j]++;
    const n=nar[p.narrative_id];
    return{id:'r'+(++id),k,p:j,day:day!=null&&day>=0?day:null,date:p.published_at,x:p.x,y:p.y,url:p.url,
      title:p.title||p.text.slice(0,90),text:p.text,domain:p.domain||'',lens:p.lens,entity:p.entity,
      nid:p.narrative_id,nlabel:n?n.label:'Unclustered',stance:n?n.stance:null};
  });
  return{rep,t:rep.company.name,N,V,refs,nar};
}

/* ================= state ================= */
const S={data:null,range:365,mode:'step',f:{n:[],p:[],d0:null,d1:null,nar:null},q:'',sort:'new',page:25,mapUntil:null,val:{}};
const css=()=>{const c=getComputedStyle(document.documentElement),g=v=>c.getPropertyValue(v).trim();return{bg:g('--bg'),plane:g('--plane'),line:g('--line'),ink:g('--ink'),ink2:g('--ink2'),ink3:g('--ink3'),seq:g('--seq'),dark:g('--dark')==='1',s:[1,2,3,4,5,6].map(i=>g('--s'+i))}};
let C=css();
const NK=()=>S.data.N.length,ALLK=()=>S.data.N.map(n=>n.k);
const W0=()=>D-S.range, W1=()=>D-1;
const F0=()=>S.f.d0??W0(), F1=()=>S.f.d1??W1();
const vol=(k,i0,i1,p)=>{let s=0;const V=S.data.V[k],a=p==null?null:Array.isArray(p)?p:[p];for(let i=Math.max(0,i0);i<=i1;i++){const r=V[i];if(!a){for(let j=0;j<r.length;j++)s+=r[j]}else for(const j of a)s+=r[j]}return s};
const PF=()=>S.f.p.length?S.f.p:null,pHas=j=>!S.f.p.length||S.f.p.includes(j),pNames=()=>S.f.p.length>2?S.f.p.length+' platforms':S.f.p.map(j=>PLAT[j]).join(' + ');
function togP(j){S.f.p=S.f.p.includes(j)?S.f.p.filter(x=>x!==j):[...S.f.p,j].sort((a,b)=>a-b);S.page=25;renderAll()}
const nSet=()=>S.f.n.length?S.f.n:ALLK(),NF=()=>S.f.n.length?S.f.n:null,nOn=k=>!S.f.n.length||S.f.n.includes(k),det=()=>S.f.n.length===1?S.f.n[0]:null;
function buckets(){const out=[],w0=W0(),step=S.range>=730?14:S.range>=365?7:S.range>=90?3:1;for(let i=w0;i<=W1();i+=step)out.push({i0:i,i1:Math.min(i+step-1,W1())});return out}
const growth=(k,i0,i1,p)=>{const L=i1-i0+1,q=Math.max(1,Math.floor(L/4)),ks=k==null?ALLK():Array.isArray(k)?k:[k],sum=(x,y)=>ks.reduce((a,kk)=>a+vol(kk,x,y,p),0);const r=sum(i1-q+1,i1),pr=sum(i1-2*q+1,i1-q);return pr<1?(r>0?1:0):(r-pr)/pr};

/* ================= screen 1 ================= */
let MODE='startup';
const COPY={startup:{h:'Know what the market is saying about you',p:"Paste your startup's website. Candor reads X, Instagram, news and blogs about you, your competitors and your tech. It groups what people say into narratives and turns them into decisions you can test with real payments.",ph:'yourstartup.com or startup name',b:'Continue'},
  topic:{h:'See how any story is told across the internet',p:'Enter a topic. Candor finds the competing narratives, shows how each one grows and where it lives, and points out the openings for builders.',ph:'e.g. AI coding agents, heat pumps, GLP-1',b:'Analyze'}};
function setMode(m){MODE=m;document.querySelectorAll('#mode button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===m));const c=COPY[m];$('#h1').textContent=c.h;$('#lede').textContent=c.p;$('#q').placeholder=c.ph;$('#gobtn').textContent=c.b;$('#pcard').hidden=true;$('#err').textContent='';renderChips()}
$('#mode').onclick=e=>{const b=e.target.closest('button');if(b)setMode(b.dataset.v)};
async function renderChips(){
  let reps=[];try{reps=await api('/api/reports')}catch(e){}
  const ex=MODE==='topic'?['AI coding agents','Social listening','Creator economy']:[];
  $('#chips').innerHTML=reps.slice(0,6).map(r=>`<button class="chip" type="button" data-id="${esc(r.id)}">Open report: ${esc(r.company)}</button>`).join('')+ex.map(e=>`<button class="chip" type="button" data-t="${esc(e)}">${esc(e)}</button>`).join('');
}
$('#chips').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;if(b.dataset.id)return openReport(b.dataset.id);$('#q').value=b.dataset.t;$('#sform').requestSubmit()};
let busy=false;
$('#sform').onsubmit=async e=>{e.preventDefault();const v=$('#q').value.trim();$('#err').textContent='';
  if(!v){const b=$('.sbox');b.classList.remove('shake');void b.offsetWidth;b.classList.add('shake');return}
  if(busy)return;
  if(MODE==='topic')return start({mode:'topic',name:v});
  busy=true;steps(['Reading your site and the web','Working out your competitors and tech'],0);
  try{const p=await post('/api/profile',{input:v});fillProfile(p)}catch(err){$('#err').textContent='Could not read that: '+err.message+'. You can fill in the details yourself.';fillProfile({name:v})}
  finally{busy=false;$('#steps').hidden=true}};
function fillProfile(p){$('#p-name').value=p.name||'';$('#p-site').value=p.site||'';$('#p-one').value=p.one_liner||'';$('#p-aud').value=p.audience||'';$('#p-comp').value=(p.competitors||[]).join(', ');$('#p-tech').value=(p.tech||[]).join(', ');$('#pcard').hidden=false;$('#chips').hidden=true}
$('#p-cancel').onclick=()=>{$('#pcard').hidden=true;$('#chips').hidden=false};
const split=s=>s.split(',').map(x=>x.trim()).filter(Boolean);
$('#pcard').onsubmit=e=>{e.preventDefault();start({mode:'startup',name:$('#p-name').value.trim(),site:$('#p-site').value.trim(),one_liner:$('#p-one').value.trim(),audience:$('#p-aud').value.trim(),competitors:split($('#p-comp').value),tech:split($('#p-tech').value)})};
const STEPS=['Planning searches','Searching X, Instagram, news and blogs (Keenable)','Embedding by meaning','Clustering narratives','Describing narratives','Finding opportunities'];
function steps(list,cur){const ol=$('#steps');ol.hidden=false;ol.innerHTML=list.map((s,i)=>`<li class="${i<cur?'ok':i===cur?'on':''}"><b></b>${esc(s)}</li>`).join('')}
async function start(profile){
  busy=true;$('#pcard').hidden=true;$('#chips').hidden=true;steps(STEPS,0);$('#err').textContent='';
  try{
    const j=await post('/api/reports',profile);
    for(;;){await new Promise(r=>setTimeout(r,1500));const s=await api(`/api/reports/${j.id}/status`);
      const p=s.progress||0,cur=p<.08?0:p<.35?1:p<.55?2:p<.65?3:p<.85?4:5;steps(STEPS,cur);
      if(s.message)$('#det').textContent=s.message;
      if(s.status==='failed')throw new Error(s.error||'analysis failed');
      if(s.status==='done'){$('#det').textContent='';$('#steps').hidden=true;busy=false;return openReport(j.id)}}
  }catch(err){busy=false;$('#steps').hidden=true;$('#chips').hidden=false;$('#err').textContent='Analysis failed: '+err.message}
}
function cloud(){const s=$('#cloud'),w=s.clientWidth||1200,h=s.clientHeight||800;let a=7;const R=()=>{a=(a*16807)%2147483647;return a/2147483647};const g=()=>{let u=R()||.5,v=R();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};let o='';
  for(let k=0;k<5;k++){const cx=w*(.12+.76*R()),cy=h*(.15+.7*R());for(let j=0;j<46;j++)o+=`<circle cx="${(cx+g()*w*.05).toFixed(1)}" cy="${(cy+g()*h*.06).toFixed(1)}" r="${(2+R()*4).toFixed(1)}" fill="var(--s${k+1})" opacity="${(.25+R()*.5).toFixed(2)}"/>`}
  s.setAttribute('viewBox',`0 0 ${w} ${h}`);s.innerHTML=o}
new ResizeObserver(cloud).observe($('#v-search'));

/* ================= screen 2 ================= */
async function openReport(id){
  try{const rep=await api('/api/reports/'+encodeURIComponent(id));S.data=adapt(rep)}catch(e){$('#err').textContent='Could not load report: '+e.message;return}
  S.f={n:[],p:[],d0:null,d1:null,nar:null};S.q='';S.page=25;S.mapUntil=null;$('#rq').value='';
  history.replaceState(null,'','?report='+encodeURIComponent(id)+'#results');
  await loadVal();route();
}
async function loadVal(){try{S.val=await api(`/api/reports/${S.data.rep.id}/validation`)}catch(e){S.val={}}}
$('#rng').innerHTML=[[90,'90d'],[365,'1y'],[730,'2y']].map(([v,l])=>`<button data-v="${v}">${l}</button>`).join('');
$('#rng').onclick=e=>{const b=e.target.closest('button');if(!b)return;S.range=+b.dataset.v;S.f.d0=S.f.d1=null;S.mapUntil=null;renderAll()};
$('#gmode').innerHTML='<button data-v="step">Per period</button><button data-v="cum">Cumulative</button>';
$('#gmode').onclick=e=>{const b=e.target.closest('button');if(!b)return;S.mode=b.dataset.v;renderGrowth();pressed()};
const pressed=()=>{document.querySelectorAll('#rng button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.v===S.range));document.querySelectorAll('#gmode button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===S.mode))};
$('#bk').onclick=()=>{history.replaceState(null,'','/#search');route()};
function togN(k){S.f.n=S.f.n.includes(k)?S.f.n.filter(x=>x!==k):[...S.f.n,k].sort((a,b)=>a-b);S.f.nar=null;S.page=25;renderAll()}
function setDates(a,b){if(a==null){S.f.d0=S.f.d1=null}else{S.f.d0=Math.min(a,b);S.f.d1=Math.max(a,b)}S.mapUntil=null;S.page=25;renderAll()}
function focusNarrative(nid){const r=S.data.refs.find(x=>x.nid===nid);if(!r)return;S.f.n=[r.k];S.f.nar=nid;S.page=25;renderAll();$('#npanel').scrollIntoView({behavior:'smooth',block:'center'})}

function renderAll(){if(!S.data)return;C=css();pressed();renderFilters();renderHead();renderOpps();renderKPIs();renderGrowth();renderPanel();renderPlatforms();renderMatrix();renderMap();renderRefSelects();renderRefs()}

function renderFilters(){
  const f=S.f,N=S.data.N,c=[];
  if(f.n.length)c.push(`<span class="fchip">${f.n.length>2?f.n.length+' topics':f.n.map(k=>`<span class="sw" style="background:${C.s[k]}"></span>${esc(N[k].label)}`).join(' + ')}<button data-x="n" aria-label="Remove topic filter">✕</button></span>`);
  if(f.nar!=null)c.push(`<span class="fchip">${esc(S.data.nar[f.nar]?.label||'')}<button data-x="nar" aria-label="Remove narrative filter">✕</button></span>`);
  if(f.p.length)c.push(`<span class="fchip">${pNames()}<button data-x="p" aria-label="Remove platform filter">✕</button></span>`);
  if(f.d0!=null)c.push(`<span class="fchip">${dlab(f.d0)} – ${dlab(f.d1)}<button data-x="d" aria-label="Remove date filter">✕</button></span>`);
  $('#fbar').innerHTML=`<span class="lab">Drill path:</span><span class="crumb">${esc(S.data.t)} · last ${S.range===365?'year':S.range===730?'2 years':S.range+' days'}</span>`+(c.length?' › '+c.join(' › ')+'<button class="reset" data-x="all">Reset all</button>':'<span class="crumb">· Click any chart, bar or cell to drill down</span>');
}
$('#fbar').onclick=e=>{const b=e.target.closest('[data-x]');if(!b)return;const x=b.dataset.x;if(x==='n'){S.f.n=[];S.f.nar=null}if(x==='nar')S.f.nar=null;if(x==='p')S.f.p=[];if(x==='d'){S.f.d0=S.f.d1=null}if(x==='all'){S.f={n:[],p:[],d0:null,d1:null,nar:null}}S.mapUntil=null;renderAll()};

function renderHead(){
  const r=S.data.rep,c=r.company,st=r.stats;
  $('#who').textContent=c.mode==='topic'?'Topic: '+c.name:c.name+(c.site?' · '+c.site:'');
  $('#src').innerHTML=(c.mode==='topic'?'Topic':'Startup')+`: <b>${esc(c.name)}</b>`+(c.competitors?.length?` · vs ${esc(c.competitors.join(', '))}`:'')+` · ${fmt(st.mentions)} sources, ${st.narratives} narratives`;
  const bp=noIds(r.big_picture||''),m=bp.match(/^(.+?[.!?])\s+(.*)$/s);
  if(m){$('#finding').textContent=m[1];$('#bp').textContent=m[2]}
  else{const rising=[...r.narratives].filter(n=>n.momentum==='rising').sort((a,b)=>b.size-a.size)[0];$('#finding').textContent=rising?`“${rising.label}” is the biggest rising narrative`:'What the market is saying';$('#bp').textContent=''}
}

/* ---- opportunities + CREEM ---- */
function renderOpps(){
  const ops=S.data.rep.opportunities||[],nar=S.data.nar;
  $('#opps').innerHTML=ops.map(o=>{const st=o.smoke_test,v=S.val[o.id],price=(st.price_cents/100).toLocaleString(undefined,{style:'currency',currency:st.currency,maximumFractionDigits:st.price_cents%100?2:0});
    return`<article class="opp" data-o="${o.id}"><div class="tg"><span class="ty">${esc(o.type)}</span><span>${esc(o.confidence)} confidence</span></div>
    <h3>${esc(o.title)}</h3><p class="rat" title="Click to expand">${esc(noIds(o.rationale))}</p>
    <div class="ev">${o.narrative_ids.filter(i=>nar[i]).slice(0,4).map(i=>`<button data-n="${i}" title="Show this narrative">${esc(nar[i].label)} · ${nar[i].size}</button>`).join('')}</div>
    <div class="smk"><div class="pr2"><span>${esc(st.product_name)}</span><b>${price}${st.billing_type==='recurring'?'/mo':''}</b></div>
      <div class="pitch">“${esc(st.pitch)}”</div>
      ${v?`<div class="lnk"><input readonly value="${esc(location.origin+`/api/reports/${S.data.rep.id}/opportunities/${o.id}/checkout`)}" aria-label="Shareable pre-order link"><button class="ib" data-copy>Copy</button></div>
      <div class="pr2"><span class="paid">${v.paid} paid pre-order${v.paid===1?'':'s'}</span><a class="ib" href="/api/reports/${S.data.rep.id}/opportunities/${o.id}/checkout" target="_blank" rel="noopener">Open checkout ↗</a></div>`
      :`<button class="go" data-val>Validate demand with CREEM</button>`}</div></article>`}).join('')||'<p class="sample">No opportunities generated for this report.</p>';
}
$('#opps').onclick=async e=>{
  const n=e.target.closest('[data-n]');if(n)return focusNarrative(+n.dataset.n);
  const rt=e.target.closest('.rat');if(rt)return rt.classList.toggle('open');
  const card=e.target.closest('.opp');if(!card)return;const oid=+card.dataset.o;
  if(e.target.closest('[data-copy]')){const i=card.querySelector('.lnk input');try{await navigator.clipboard.writeText(i.value);toast('Link copied. Share it to collect pre-orders.')}catch(err){i.select()}return}
  const b=e.target.closest('[data-val]');if(!b)return;b.disabled=true;b.textContent='Creating CREEM product…';
  try{const r=await post(`/api/reports/${S.data.rep.id}/opportunities/${oid}/validate`);S.val[oid]={product_id:r.product_id,paid:r.paid};renderOpps();toast('CREEM product created (test mode). Share the link or open the checkout.')}
  catch(err){b.disabled=false;b.textContent='Validate demand with CREEM';toast('CREEM error: '+err.message)}};
setInterval(async()=>{if(S.data&&!$('#v-results').hidden&&Object.keys(S.val).length){const before=JSON.stringify(S.val);await loadVal();if(JSON.stringify(S.val)!==before)renderOpps()}},5000);

function renderKPIs(){
  const i0=F0(),i1=F1(),L=i1-i0+1,ks=nSet(),p=PF(),st=S.data.rep.stats;
  const cur=ks.reduce((a,k)=>a+vol(k,i0,i1,p),0),prev=ks.reduce((a,k)=>a+vol(k,Math.max(0,i0-L),i0-1,p),0),ch=prev?(cur-prev)/prev:0;
  const pv=PLAT.map((_,j)=>ks.reduce((a,k)=>a+vol(k,i0,i1,j),0)),pt=pv.reduce((a,b)=>a+b,0)||1,pj=pv.indexOf(Math.max(...pv)),ps=p?p.reduce((a,j)=>a+pv[j],0):pv[pj];
  const rising=S.data.rep.narratives.filter(n=>n.momentum==='rising').length;
  const K=[['Dated sources in window',fmt(cur),prev?`<span class="${ch>=0?'up':'dn'}">${sgn(ch)}</span> vs previous ${L} days`:'no earlier sources'],
    ['Sources analyzed',fmt(filtRefs(false).length),`of ${fmt(st.mentions)} found · ${st.noise_pct}% unclustered`],
    [p?'Selected platforms':'Top platform',p?(p.length===1?PLAT[p[0]]:p.length+' platforms'):(PLAT[pj]||'–'),`${pct(ps/pt)} of dated sources`],
    ['Rising narratives',String(rising),`of ${st.narratives} narratives, last 30 days`]];
  $('#kpis').innerHTML=K.map(k=>`<div class="kpi"><div class="k">${k[0]}</div><div class="v">${k[1]}</div><div class="d">${k[2]}</div></div>`).join('');
}

/* ---- growth chart ---- */
let gChart=null,drag=null,curB=null;
const selPlugin={id:'sel',beforeDatasetsDraw(ch){
  const B=curB;if(!B)return;let a,b;
  if(drag&&drag.b!=null){a=Math.min(drag.a,drag.b);b=Math.max(drag.a,drag.b)}
  else if(S.f.d0!=null){a=B.findIndex(x=>x.i1>=S.f.d0);b=B.length-1-[...B].reverse().findIndex(x=>x.i0<=S.f.d1)}else return;
  const x=ch.scales.x,y=ch.chartArea,st=(x.getPixelForValue(1)-x.getPixelForValue(0))/2,c=ch.ctx;
  c.save();c.fillStyle=alpha(C.dark?'#ffffff':'#000000',.07);c.fillRect(x.getPixelForValue(a)-st,y.top,x.getPixelForValue(b)-x.getPixelForValue(a)+2*st,y.bottom-y.top);c.restore()}};
function renderGrowth(){
  const B=buckets(),p=PF(),d=S.data;
  const ds=d.N.map(n=>{let acc=0;const vals=B.map(b=>{const v=vol(n.k,b.i0,b.i1,p);acc+=v;return Math.round(S.mode==='cum'?acc:v)});
    const on=nOn(n.k),col=on?C.s[n.k]:alpha(C.s[n.k],.18);
    return{label:n.label,data:vals,hidden:!on,borderColor:col,backgroundColor:col,borderWidth:on&&S.f.n.length?3:2,pointRadius:0,pointHoverRadius:5,tension:.3,order:on?0:1}});
  const labels=B.map(b=>dlab(b.i0));
  if(gChart)gChart.destroy();curB=B;
  gChart=new Chart($('#gc'),{type:'line',data:{labels,datasets:ds},plugins:[selPlugin],
    options:{animation:false,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},
      plugins:{legend:{display:false},tooltip:{backgroundColor:C.ink,titleColor:C.bg,bodyColor:C.bg,padding:10,boxPadding:4,usePointStyle:true,
        itemSort:(a,b)=>b.raw-a.raw,callbacks:{title:it=>{const b=B[it[0].dataIndex];return(b.i1>b.i0?'From ':'')+dlab(b.i0,1)},label:it=>` ${it.dataset.label}: ${fmt(it.raw)}`}}},
      scales:{x:{grid:{display:false},border:{color:C.line},ticks:{color:C.ink2,maxRotation:0,autoSkipPadding:18,font:{size:12}}},
        y:{beginAtZero:true,grid:{color:alpha(C.dark?'#ffffff':'#000000',.06)},border:{display:false},ticks:{color:C.ink2,font:{size:12},callback:v=>fmt(v),maxTicksLimit:5,precision:0}}}}});
  gChart.$b=B;
  $('#glg').innerHTML=d.N.map(n=>`<button class="lg ${S.f.n.includes(n.k)?'sel':S.f.n.length?'dim':''}" data-k="${n.k}"><i style="background:${C.s[n.k]}"></i>${esc(n.label)}</button>`).join('');
  const step=B.length>1?B[0].i1-B[0].i0+1:1;
  $('#gsub').textContent=(S.mode==='cum'?'Cumulative sources':'Sources published per '+(step===1?'day':step+' days'))+' by topic'+(p?' on '+pNames():'')+'. Drag across the chart to filter dates.';
}
$('#glg').onclick=e=>{const b=e.target.closest('.lg');if(b)togN(+b.dataset.k)};
{const cv=$('#gc');const idx=ev=>{if(!gChart)return null;const x=gChart.scales.x,r=cv.getBoundingClientRect();let v=Math.round(x.getValueForPixel(ev.clientX-r.left));return Math.max(0,Math.min(gChart.$b.length-1,v))};
 cv.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')return;drag={a:idx(e),b:null};e.preventDefault()});
 cv.addEventListener('pointermove',e=>{if(drag){const v=idx(e);if(v!==drag.a||drag.b!=null){drag.b=v;gChart.draw()}}});
 addEventListener('pointerup',()=>{if(!drag)return;const B=gChart.$b,a=drag.a,b=drag.b??a;drag=null;
   if(S.f.d0!=null&&b===a&&S.f.d0===B[a].i0&&S.f.d1===B[a].i1)return setDates(null);
   setDates(B[Math.min(a,b)].i0,B[Math.max(a,b)].i1)});
 cv.addEventListener('touchend',e=>{const v=idx(e.changedTouches[0]);if(v==null)return;const B=gChart.$b;setDates(B[v].i0,B[v].i1)},{passive:true});
}

/* ---- topic panel (list ⇄ detail with narratives) ---- */
function spark(k){const B=buckets(),v=B.map(b=>vol(k,b.i0,b.i1,PF())),m=Math.max(...v)||1,w=72,h=26;
  return`<svg width="${w}" height="${h}" aria-hidden="true"><polyline fill="none" stroke="${C.s[k]}" stroke-width="2" points="${v.map((x,i)=>(i/Math.max(1,v.length-1)*w).toFixed(1)+','+(h-2-x/m*(h-4)).toFixed(1)).join(' ')}"/></svg>`}
const MOM={rising:'▲ rising',fading:'▼ fading',steady:'steady',unknown:'undated'};
function renderPanel(){
  const d=S.data,el=$('#npanel'),cnt=d.N.map(n=>filtRefs(false,true).filter(r=>r.k===n.k).length),tot=cnt.reduce((a,b)=>a+b,0)||1;
  if(det()==null){
    const ord=d.N.map(n=>n.k).sort((a,b)=>cnt[b]-cnt[a]);
    el.innerHTML=`<h3>Topics</h3><p class="sub">Ranked by share of sources${PF()?' on '+pNames():''}. Click one to see its narratives.</p><ul class="nl">${ord.map(k=>{const n=d.N[k],g=growth(k,F0(),F1(),PF());
      return`<li><button class="nr ${S.f.n.includes(k)?'sel':''}" data-k="${k}" aria-pressed="${S.f.n.includes(k)}"><span class="t"><span class="sw" style="background:${C.s[k]}"></span>${esc(n.label)}</span>${spark(k)}<span class="m">${pct(cnt[k]/tot)} · ${n.narratives.length} narratives · <span class="${g>=0?'up':'dn'}">${sgn(g)}</span></span><span class="bar"><span style="width:${(cnt[k]/tot*100).toFixed(1)}%;background:${C.s[k]}"></span></span></button></li>`}).join('')}</ul>`;
    return}
  const k=det(),n=d.N[k];
  el.innerHTML=`<button class="back" data-back>‹ All topics</button><div class="dt"><h4><span class="sw" style="background:${C.s[k]}"></span>${esc(n.label)}</h4><p>${esc(n.summary)}</p>
   <div class="st"><div><b>${pct(cnt[k]/tot,1)}</b>share of sources</div><div><b>${cnt[k]}</b>sources</div></div>
   <p class="lbl">Narratives</p>${n.narratives.slice(0,12).map(x=>`<button class="nar ${S.f.nar===x.id?'sel':''}" data-nar="${x.id}"><b>${esc(x.label)}</b> ${x.stance?`<span class="stance ${x.stance}">${x.stance}</span>`:''}<br><span class="m">${x.size} sources · ${MOM[x.momentum]||''}${x.summary?' · '+esc(x.summary):''}</span></button>`).join('')}
   <p class="lbl">Key terms</p><div class="kw">${n.kw.map(w=>`<span>${esc(w)}</span>`).join('')}</div></div>`;
}
$('#npanel').onclick=e=>{const b=e.target.closest('.nr');if(b)return togN(+b.dataset.k);if(e.target.closest('[data-back]')){S.f.n=[];S.f.nar=null;return renderAll()}
  const x=e.target.closest('[data-nar]');if(x){const id=+x.dataset.nar;S.f.nar=S.f.nar===id?null:id;S.page=25;renderAll();if(S.f.nar!=null)$('#refs').scrollIntoView({behavior:'smooth'})}};

/* ---- platform + lens bars ---- */
function renderPlatforms(){
  const rs=filtRefs(false,false,true),tot=rs.length||1,pc=PLAT.map((_,j)=>rs.filter(r=>r.p===j).length);
  $('#pbars').innerHTML=PLAT.map((n,j)=>({n,j,c:pc[j]})).sort((a,b)=>b.c-a.c).map(({n,j,c})=>`<button class="pr ${S.f.p.includes(j)?'sel':S.f.p.length?'dim':''}" data-p="${j}">${ptag(j,'pdot')}<span class="tr"><span style="width:${(c/tot*100).toFixed(1)}%;background:${PCOLS[PK[j]]}"></span></span><em>${pct(c/tot)}</em></button>`).join('');
  const all=filtRefs(false),lt=all.length||1,lc={};all.forEach(r=>lc[r.lens]=(lc[r.lens]||0)+1);
  $('#lbars').innerHTML=Object.keys(LENS).filter(l=>lc[l]).map(l=>`<div class="pr" style="cursor:default"><span>${LENS[l]}</span><span class="tr"><span style="width:${(lc[l]/lt*100).toFixed(1)}%"></span></span><em>${pct(lc[l]/lt)}</em></div>`).join('');
}
$('#pbars').onclick=e=>{const b=e.target.closest('.pr');if(b)togP(+b.dataset.p)};

function renderMatrix(){
  const d=S.data,rs=filtRefs(false,true,true);
  let h=`<thead><tr><th></th>${PLAT.map((p,j)=>`<th><button data-p="${j}" class="${S.f.p.includes(j)?'sel':''}">${ptag(j,'pdot')}</button></th>`).join('')}</tr></thead><tbody>`;
  d.N.forEach(n=>{const v=PLAT.map((_,j)=>rs.filter(r=>r.k===n.k&&r.p===j).length),t=v.reduce((a,b)=>a+b,0)||1;
    h+=`<tr><th><button class="rh" data-n="${n.k}"><span class="sw" style="background:${C.s[n.k]}"></span>${esc(n.label)}</button></th>`+v.map((x,j)=>{const s=x/t,m=Math.min(90,s*260);
      const bg=`color-mix(in srgb, ${C.seq} ${m.toFixed(0)}%, ${C.bg})`,fg=!C.dark&&m>52?'#ffffff':C.ink;
      const hl=(S.f.n.includes(n.k)&&pHas(j))||(S.f.p.includes(j)&&!S.f.n.length)?'hl':'';
      return`<td><button class="${hl}" style="background:${bg};color:${fg}" data-n="${n.k}" data-p="${j}" aria-label="${esc(n.label)} on ${PLAT[j]}: ${pct(s)}">${pct(s)}</button></td>`}).join('')+'</tr>'});
  $('#mx').innerHTML=h+'</tbody>';
}
$('#mx').onclick=e=>{const b=e.target.closest('button');if(!b)return;const n=b.dataset.n,p=b.dataset.p;
  if(n!=null&&p!=null){const same=S.f.n.length===1&&S.f.n[0]===+n&&S.f.p.length===1&&S.f.p[0]===+p;S.f.n=same?[]:[+n];S.f.p=same?[]:[+p];S.f.nar=null;S.page=25;renderAll()}else if(n!=null)togN(+n);else togP(+p)};

/* ---- embedding map ---- */
let mChart=null,playT=null;
const labelPlugin={id:'clab',afterDatasetsDraw(ch){const c=ch.ctx;c.save();c.font='600 12px "Hanken Grotesk",sans-serif';
  ch.data.datasets.forEach((ds,k)=>{if(!ds.data.length||k===5||!nOn(k))return;
    const mx=ds.data.reduce((a,p)=>a+p.x,0)/ds.data.length,my=ds.data.reduce((a,p)=>a+p.y,0)/ds.data.length;
    const x=ch.scales.x.getPixelForValue(mx),y=Math.max(ch.chartArea.top+12,ch.scales.y.getPixelForValue(my)),t=ds.label,w=c.measureText(t).width+14;
    c.fillStyle=alpha(C.dark?'#1a1a19':'#ffffff',.9);c.strokeStyle=C.s[k];c.lineWidth=1.5;c.beginPath();c.roundRect(x-w/2,y-11,w,22,11);c.fill();c.stroke();
    c.fillStyle=C.ink;c.textAlign='center';c.textBaseline='middle';c.fillText(t,x,y)});c.restore()}};
function mapData(){
  const until=S.mapUntil,rs=filtRefs(false,true,false,true).filter(r=>until==null||r.day==null||r.day<=until);
  return S.data.N.map(n=>{const pts=rs.filter(r=>r.k===n.k),on=nOn(n.k);
    return{label:n.label,data:pts.map(r=>({x:r.x,y:r.y,r})),pointRadius:pts.map(r=>r.day==null?2.5:D-1-r.day<30?6:D-1-r.day<180?4.5:3),pointHoverRadius:7,
      backgroundColor:pts.map(r=>alpha(C.s[n.k],on?(S.f.nar!=null&&r.nid!==S.f.nar?.12:n.k===5?.35:.75):.08)),borderColor:C.plane,borderWidth:1}})}
function renderMap(){
  const all=S.data.refs,xs=all.map(r=>r.x),ys=all.map(r=>r.y),pad=.5;
  if(mChart)mChart.destroy();
  mChart=new Chart($('#mc'),{type:'scatter',data:{datasets:mapData()},plugins:[labelPlugin],
    options:{animation:false,maintainAspectRatio:false,
      scales:{x:{display:false,min:Math.min(...xs)-pad,max:Math.max(...xs)+pad},y:{display:false,min:Math.min(...ys)-pad,max:Math.max(...ys)+pad}},
      plugins:{legend:{display:false},tooltip:{backgroundColor:C.ink,titleColor:C.bg,bodyColor:C.bg,padding:10,displayColors:false,
        callbacks:{title:it=>it[0].raw.r.nlabel,label:it=>{const r=it.raw.r;return[r.text.slice(0,110)+(r.text.length>110?'…':''),`${PLAT[r.p]} · ${r.domain}${r.date?' · '+fdate(r.date):''}`]}}}},
      onClick:(e,els)=>{if(els.length){const el=els[0];focusRef(mChart.data.datasets[el.datasetIndex].data[el.index].r.id)}},
      onHover:(e,els)=>{e.native.target.style.cursor=els.length?'pointer':'default'}}});
  const sl=$('#slider');sl.min=F0();sl.max=F1();sl.value=S.mapUntil??F1();$('#sdate').textContent='to '+dlab(+sl.value,1);
}
function updMap(){if(!mChart)return;mChart.data.datasets=mapData();mChart.update('none');$('#sdate').textContent='to '+dlab(S.mapUntil??F1(),1)}
$('#slider').oninput=e=>{S.mapUntil=+e.target.value;updMap()};
$('#play').onclick=()=>{const b=$('#play');if(playT){clearInterval(playT);playT=null;b.textContent='▶ Play';return}
  const a=F0(),z=F1(),st=Math.max(1,Math.round((z-a)/70));S.mapUntil=a;b.textContent='❚❚ Pause';
  playT=setInterval(()=>{S.mapUntil=Math.min(z,S.mapUntil+st);$('#slider').value=S.mapUntil;updMap();if(S.mapUntil>=z){clearInterval(playT);playT=null;b.textContent='▶ Play'}},60)};

/* ---- references ---- */
// filtRefs(useSearch, ignoreTopic, ignorePlatform, ignoreNarrative)
function filtRefs(local=true,ignoreTopic=false,ignorePlat=false,ignoreNar=false){const f=S.f,q=local?S.q.toLowerCase():'';
  return S.data.refs.filter(r=>(r.day==null?f.d0==null:(r.day>=F0()&&r.day<=F1()))&&(ignoreTopic||nOn(r.k))&&(ignorePlat||pHas(r.p))&&(ignoreNar||f.nar==null||r.nid===f.nar)&&(!q||(r.title+' '+r.text+' '+r.domain+' '+r.nlabel+' '+(r.entity||'')).toLowerCase().includes(q)))}
function sorted(){const a=filtRefs(),key=r=>r.date?new Date(r.date).getTime():0;return a.sort(S.sort==='old'?(x,y)=>(key(x)||9e15)-(key(y)||9e15):(x,y)=>key(y)-key(x))}
function renderRefSelects(){
  $('#rns').textContent=!S.f.n.length?'All topics':S.f.n.length===1?S.data.N[S.f.n[0]].label:S.f.n.length+' topics';
  $('#rn').innerHTML=`<label class="all"><input type="checkbox" data-all ${S.f.n.length?'':'checked'}> All topics</label>`+S.data.N.map(n=>`<label><input type="checkbox" value="${n.k}" ${S.f.n.includes(n.k)?'checked':''}> <span class="pdot"><span class="sw" style="background:${C.s[n.k]};margin:0"></span>${esc(n.label)}</span></label>`).join('');
  $('#rps').textContent=S.f.p.length?pNames():'All platforms';
  $('#rp').innerHTML=`<label class="all"><input type="checkbox" data-all ${S.f.p.length?'':'checked'}> All platforms</label>`+PLAT.map((p,j)=>`<label><input type="checkbox" value="${j}" ${S.f.p.includes(j)?'checked':''}> ${ptag(j,'pdot')}</label>`).join('');
  $('#rs').value=S.sort}
function renderRefs(){
  const a=sorted();
  $('#rcnt').textContent=`Showing ${Math.min(S.page,a.length)} of ${a.length} matching · ${S.data.refs.length} in report`;
  $('#rb').innerHTML=a.slice(0,S.page).map(r=>`<tr id="${r.id}"><td data-l="Source">${ptag(r.p)}</td><td class="t"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a><div class="by">${esc(r.text.slice(0,200))}${r.text.length>200?'…':''}</div><div class="by">${esc(r.domain)}</div></td><td data-l="Narrative"><span class="sw" style="background:${C.s[r.k]}"></span>${esc(r.nlabel)}${r.stance?` <span class="stance ${r.stance}">${r.stance}</span>`:''}</td><td data-l="About" class="nw">${esc(r.entity||LENS[r.lens]||'')}</td><td data-l="Date" class="nw">${r.date?fdate(r.date):'–'}</td></tr>`).join('');
  $('#rmore').hidden=S.page>=a.length;
  const st=S.data.rep;$('#meta').textContent=`Generated ${fdate(st.generated_at)} · sources via ${st.provider} · ${st.embedding} embeddings · Claude labels · ${st.stats.seconds||'?'}s`;
}
$('#rq').oninput=e=>{S.q=e.target.value;S.page=25;renderRefs()};
$('#rn').onchange=e=>{const keep=$('#rnd').open;if(e.target.dataset.all!=null)S.f.n=[];else S.f.n=[...$('#rn').querySelectorAll('input[value]:checked')].map(i=>+i.value);S.f.nar=null;S.page=25;renderAll();$('#rnd').open=keep};
$('#rp').onchange=e=>{const keep=$('#rpd').open;if(e.target.dataset.all!=null)S.f.p=[];else S.f.p=[...$('#rp').querySelectorAll('input[value]:checked')].map(i=>+i.value);S.page=25;renderAll();$('#rpd').open=keep};
document.addEventListener('click',e=>{for(const d of [$('#rpd'),$('#rnd')])if(d.open&&!d.contains(e.target))d.open=false});
$('#rs').onchange=e=>{S.sort=e.target.value;renderRefs()};
$('#rmore').onclick=()=>{S.page+=25;renderRefs()};
function focusRef(id){S.q='';$('#rq').value='';const r=S.data.refs.find(x=>x.id===id);if(!r)return;
  if(r.day!=null&&(r.day<F0()||r.day>F1())){S.f.d0=S.f.d1=null}
  if(!pHas(r.p))S.f.p=[];if(S.f.nar!=null&&r.nid!==S.f.nar)S.f.nar=null;
  let a=sorted(),i=a.findIndex(x=>x.id===id);if(i<0){S.f.n=[];S.f.nar=null;renderAll();a=sorted();i=a.findIndex(x=>x.id===id);if(i<0)return}
  if(i>=S.page){S.page=Math.ceil((i+1)/25)*25;renderRefs()}
  const tr=document.getElementById(id);tr.scrollIntoView({behavior:'smooth',block:'center'});tr.classList.remove('flash');void tr.offsetWidth;tr.classList.add('flash')}

/* ================= routing & theme ================= */
function route(){const res=location.hash==='#results'&&S.data;$('#v-search').hidden=!!res;$('#v-results').hidden=!res;
  if(res){window.scrollTo(0,0);renderAll()}else{if(playT){clearInterval(playT);playT=null}$('#chips').hidden=false;renderChips();setTimeout(()=>$('#q').focus(),0)}}
addEventListener('hashchange',route);
Chart.defaults.font.family='"Hanken Grotesk",system-ui,sans-serif';
new MutationObserver(()=>{C=css();if(!$('#v-results').hidden)renderAll()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{C=css();if(!$('#v-results').hidden)renderAll()});
if(document.fonts)document.fonts.ready.then(()=>{if(!$('#v-results').hidden)renderAll()});
setMode('startup');
{const u=new URLSearchParams(location.search),id=u.get('report');
 if(u.get('paid')==='1')setTimeout(()=>toast('Payment verified with CREEM. The pre-order is counted.'),400);
 else if(u.get('paid')==='0'&&u.get('opp'))setTimeout(()=>toast('Checkout not completed yet.'),400);
 if(id)openReport(id);else route()}
}
