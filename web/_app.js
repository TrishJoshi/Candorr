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
const noIds=s=>String(s??'').replace(/\b[Nn]arratives? \d+(?:\s*(?:,|and|&)\s*\d+)*(?:\s*\([^)]*\))?/g,'one narrative').replace(/(^|[.!?]\s+)one narrative/g,(m,a)=>a+'One narrative').replace(/\s*\((?:#\d+(?:,\s*)?)+\)/g,'').replace(/#(\d+)\b/g,'').replace(/\s+([.,;:])/g,'$1').replace(/\s{2,}/g,' ');
const fdate=s=>{if(!s)return'';const d=new Date(s);return isNaN(d)?'':MO[d.getMonth()]+' '+d.getDate()+', '+d.getFullYear()};
const alpha=(hex,a)=>{const h=hex.replace('#','');return`rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${a})`};
const api=async(path,opt)=>{const r=await fetch(path,opt);if(!r.ok){let m=r.status+'';try{m=(await r.json()).detail||m}catch(e){}throw new Error(m)}return r.json()};
const PKEY='candor-pro';
const proTok=()=>{try{return localStorage.getItem(PKEY)||''}catch(e){return''}};
const authH=()=>proTok()?{'X-Candor-Pro':proTok()}:{};
const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json',...authH()},body:JSON.stringify(body||{})});
let PLAN={tier:'free',limits:{queries:15,insights:3},tiers:{free:{queries:15,insights:3},pro:{queries:40,insights:10}},price_cents:1900};
async function loadPlan(){try{PLAN=await api('/api/pro',{headers:authH()})}catch(e){}renderPlan()}
const price=()=>'$'+(PLAN.price_cents/100).toFixed(PLAN.price_cents%100?2:0)+'/mo';
function renderPlan(){const t=PLAN.tiers,el=$('#plan');if(!el)return;
  el.innerHTML=PLAN.tier==='pro'?`<span class="pro">Pro</span> ${t.pro.queries} search prompts · up to ${t.pro.insights} insights per report`
   :`Free: ${t.free.queries} search prompts · ${t.free.insights} insights per report · <a href="/api/pro/checkout">Upgrade to Pro for ${t.pro.queries} prompts and up to ${t.pro.insights} insights (${price()} via CREEM)</a>`}
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),4000)}

/* ================= platforms ================= */
const PKEYS=['x','instagram','youtube','tiktok','news','blogs','forums','web'];
const PNAMES={x:'X',instagram:'Instagram',youtube:'YouTube',tiktok:'TikTok',news:'News sites',blogs:'Blogs',forums:'Forums & reviews',web:'Websites'};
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
  // Series = the 5 largest narrative groups (clustering's topic level); fine narratives sit inside each.
  const tops=[...rep.topics].sort((a,b)=>b.size-a.size),main=tops.slice(0,5),tk={};main.forEach((t,k)=>tk[t.id]=k);
  const group=(ids)=>ids.map(i=>nar[i]).filter(Boolean).sort((a,b)=>b.size-a.size);
  const agg=(ns)=>{const kw={},loc={};ns.forEach(x=>{(x.keywords||[]).slice(0,6).forEach(w=>kw[w]=(kw[w]||0)+x.size);(x.locations||[]).forEach(l=>loc[l.name]=(loc[l.name]||0)+l.count)});
    return{kw:Object.entries(kw).sort((a,b)=>b[1]-a[1]).slice(0,8).map(e=>e[0]),locations:Object.entries(loc).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,count])=>({name,count}))}};
  const N=main.map((t,k)=>{const ns=group(t.narrative_ids);return{id:'t'+t.id,tid:t.id,k,label:t.label,summary:t.summary||(ns[0]&&ns[0].summary)||'',narratives:ns,...agg(ns)}});
  const restN=group(tops.slice(5).flatMap(t=>t.narrative_ids));
  N.push({id:'other',tid:null,k:5,label:'Other narratives',summary:`${restN.length} smaller narratives, plus sources that did not fit one.`,narratives:restN,...agg(restN)});
  const V=N.map(()=>Array.from({length:D},()=>new Array(PK.length).fill(0)));
  const now=today.getTime();let id=0;
  const refs=rep.points.map(p=>{
    const k=p.topic_id!=null&&p.topic_id in tk?tk[p.topic_id]:5;
    const t=p.published_at?new Date(p.published_at).getTime():NaN;
    let day=isNaN(t)?null:D-1-Math.round((now-t)/864e5);if(day!=null&&day>D-1)day=D-1;
    const j=pidx[p.platform||'web'];
    if(day!=null&&day>=0)V[k][day][j]++;
    const n=nar[p.narrative_id];
    return{id:'r'+(++id),k,p:j,day:day!=null&&day>=0?day:null,date:p.published_at,url:p.url,
      title:(['x','instagram','tiktok'].includes(p.platform)||!p.title)?p.text.slice(0,110)+(p.text.length>110?'…':''):p.title,text:p.text,domain:p.domain||'',lens:p.lens,entity:p.entity,location:p.location,
      eng:p.engagement_total||0,engd:p.engagement,nid:p.narrative_id,nlabel:n?n.label:'Unclustered',stance:n?n.stance:null};
  });
  return{rep,t:rep.company.name,N,V,refs,nar};
}

/* ================= state ================= */
const S={data:null,range:365,mode:'step',f:{n:[],p:[],d0:null,d1:null},q:'',sort:'eng',page:25};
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
const COPY={startup:{h:'Know what the market is saying about you',p:"Paste your startup's website. Candor reads X, Instagram, news and blogs about you, your competitors and your tech. It groups what people say into narratives and explains what they mean for you.",ph:'yourstartup.com or startup name',b:'Continue'},
  topic:{h:'See how any story is told across the internet',p:'Enter a topic. Candor finds the competing narratives, tracks how each one grows, and shows where it spreads.',ph:'e.g. AI coding agents, heat pumps, GLP-1',b:'Analyze'}};
function setMode(m){MODE=m;document.querySelectorAll('#mode button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===m));const c=COPY[m];$('#h1').textContent=c.h;$('#lede').textContent=c.p;$('#q').placeholder=c.ph;$('#gobtn').textContent=c.b;$('#pcard').hidden=true;$('#err').textContent='';renderChips()}
$('#mode').onclick=e=>{const b=e.target.closest('button');if(b)setMode(b.dataset.v)};
/* ---- past searches: this browser only (localStorage) ---- */
const HKEY='candor-history';
function hist(){try{const v=JSON.parse(localStorage.getItem(HKEY)||'[]');return Array.isArray(v)?v:[]}catch(e){return[]}}
function remember(rep){try{const h=hist().filter(x=>x.id!==rep.id);
  h.unshift({id:rep.id,name:rep.company.name,mode:rep.company.mode||'startup',at:Date.now(),sources:rep.stats.mentions,narratives:rep.stats.narratives});
  localStorage.setItem(HKEY,JSON.stringify(h.slice(0,20)))}catch(e){}}
function forget(id){try{localStorage.setItem(HKEY,JSON.stringify(hist().filter(x=>x.id!==id)))}catch(e){}}
const ago=t=>{const m=Math.round((Date.now()-t)/6e4);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'};
function renderChips(){
  const h=hist(),ex=MODE==='topic'?['AI coding agents','Social listening','Creator economy']:[];
  const past=h.length?`<div class="hist"><div class="lbl">Your past searches</div>${h.slice(0,8).map(x=>`<span class="chip hc"><button type="button" data-id="${esc(x.id)}" title="${x.sources||'?'} sources · ${x.narratives||'?'} narratives">${x.mode==='topic'?'Topic: ':''}${esc(x.name)} <span class="sample">· ${ago(x.at)}</span></button><button type="button" class="hx" data-forget="${esc(x.id)}" aria-label="Remove ${esc(x.name)} from history">✕</button></span>`).join('')}</div>`:'';
  $('#chips').innerHTML=past+`<button class="chip" type="button" data-id="candor-demo">Sample report: Candor</button>`+ex.map(e=>`<button class="chip" type="button" data-t="${esc(e)}">${esc(e)}</button>`).join('');
}
$('#chips').onclick=e=>{const f=e.target.closest('[data-forget]');if(f){forget(f.dataset.forget);return renderChips()}
  const b=e.target.closest('[data-id],[data-t]');if(!b)return;if(b.dataset.id)return openReport(b.dataset.id);$('#q').value=b.dataset.t;$('#sform').requestSubmit()};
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
const STEPS=['Planning searches','Finding posts and pages (Keenable)','Reading each post: engagement, date, location','Clustering narratives','Describing narratives','Generating insights (Claude)'];
function steps(list,cur){const ol=$('#steps');ol.hidden=false;ol.innerHTML=list.map((s,i)=>`<li class="${i<cur?'ok':i===cur?'on':''}"><b></b>${esc(s)}</li>`).join('')}
async function start(profile){
  busy=true;$('#pcard').hidden=true;$('#chips').hidden=true;steps(STEPS,0);$('#err').textContent='';
  try{
    const j=await post('/api/reports',profile);
    for(;;){await new Promise(r=>setTimeout(r,1500));const s=await api(`/api/reports/${j.id}/status`);
      const p=s.progress||0,cur=p<.08?0:p<.2?1:p<.35?2:p<.65?3:p<.85?4:5;steps(STEPS,cur);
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
  try{const rep=await api('/api/reports/'+encodeURIComponent(id));S.data=adapt(rep);if(id!=='candor-demo')remember(rep)}catch(e){$('#err').textContent='Could not load report: '+e.message;if(String(e.message).startsWith('404')||/not ready|unknown/.test(e.message))forget(id);renderChips();return}
  S.f={n:[],p:[],d0:null,d1:null};S.q='';S.page=25;$('#rq').value='';
  history.replaceState(null,'','?report='+encodeURIComponent(id)+'#results');
  route();
}
$('#rng').innerHTML=[[90,'90d'],[365,'1y'],[730,'2y']].map(([v,l])=>`<button data-v="${v}">${l}</button>`).join('');
$('#rng').onclick=e=>{const b=e.target.closest('button');if(!b)return;S.range=+b.dataset.v;S.f.d0=S.f.d1=null;renderAll()};
$('#gmode').innerHTML='<button data-v="step">Per period</button><button data-v="cum">Cumulative</button>';
$('#gmode').onclick=e=>{const b=e.target.closest('button');if(!b)return;S.mode=b.dataset.v;renderGrowth();pressed()};
const pressed=()=>{document.querySelectorAll('#rng button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.v===S.range));document.querySelectorAll('#gmode button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===S.mode))};
$('#bk').onclick=()=>{history.replaceState(null,'','/#search');route()};
function togN(k){S.f.n=S.f.n.includes(k)?S.f.n.filter(x=>x!==k):[...S.f.n,k].sort((a,b)=>a-b);S.page=25;renderAll()}
function setDates(a,b){if(a==null){S.f.d0=S.f.d1=null}else{S.f.d0=Math.min(a,b);S.f.d1=Math.max(a,b)}S.page=25;renderAll()}
function focusNarrative(nid){const r=S.data.refs.find(x=>x.nid===nid);if(!r)return;S.f.n=[r.k];S.page=25;renderAll();$('#npanel').scrollIntoView({behavior:'smooth',block:'center'})}

function renderAll(){if(!S.data)return;C=css();pressed();renderFilters();renderHead();renderInsights();renderKPIs();renderGrowth();renderPanel();renderRefSelects();renderRefs()}

function renderFilters(){
  const f=S.f,N=S.data.N,c=[];
  if(f.n.length)c.push(`<span class="fchip">${f.n.length>2?f.n.length+' narratives':f.n.map(k=>`<span class="sw" style="background:${C.s[k]}"></span>${esc(N[k].label)}`).join(' + ')}<button data-x="n" aria-label="Remove narrative filter">✕</button></span>`);
  if(f.p.length)c.push(`<span class="fchip">${pNames()}<button data-x="p" aria-label="Remove platform filter">✕</button></span>`);
  if(f.d0!=null)c.push(`<span class="fchip">${dlab(f.d0)} – ${dlab(f.d1)}<button data-x="d" aria-label="Remove date filter">✕</button></span>`);
  $('#fbar').innerHTML=`<span class="lab">Drill path:</span><span class="crumb">${esc(S.data.t)} · last ${S.range===365?'year':S.range===730?'2 years':S.range+' days'}</span>`+(c.length?' › '+c.join(' › ')+'<button class="reset" data-x="all">Reset all</button>':'<span class="crumb">· Click any chart, bar or cell to drill down</span>');
}
$('#fbar').onclick=e=>{const b=e.target.closest('[data-x]');if(!b)return;const x=b.dataset.x;if(x==='n'){S.f.n=[]}if(x==='p')S.f.p=[];if(x==='d'){S.f.d0=S.f.d1=null}if(x==='all'){S.f={n:[],p:[],d0:null,d1:null}}renderAll()};

function renderHead(){
  const r=S.data.rep,c=r.company,st=r.stats;
  $('#who').innerHTML=(r.tier==='pro'?'<span class="pro">Pro</span> ':'')+esc(c.mode==='topic'?'Topic: '+c.name:c.name+(c.site?' · '+c.site:''));
  $('#src').innerHTML=(c.mode==='topic'?'Topic':'Startup')+`: <b>${esc(c.name)}</b>`+(c.competitors?.length?` · vs ${esc(c.competitors.join(', '))}`:'')+` · ${fmt(st.mentions)} sources, ${st.narratives} narratives`;
  const bp=noIds(r.big_picture||''),m=bp.match(/^(.+?[.!?])\s+(.*)$/s);
  if(m){$('#finding').textContent=m[1];$('#bp').textContent=m[2]}
  else{const rising=[...r.narratives].filter(n=>n.momentum==='rising').sort((a,b)=>b.size-a.size)[0];$('#finding').textContent=rising?`“${rising.label}” is the biggest rising narrative`:'What the market is saying';$('#bp').textContent=''}
}

/* ---- insights (Claude) ---- */
function renderInsights(){
  const ins=S.data.rep.insights||[],nar=S.data.nar;
  $('#ins').innerHTML=ins.map(o=>`<article class="insc"><div class="tg"><span class="ty">${esc(o.kind)}</span><span>${esc(o.confidence)} confidence</span></div>
    <b>${esc(noIds(o.title))}</b><p title="Click to expand">${esc(noIds(o.detail))}</p>
    <div class="ev">${o.narrative_ids.filter(i=>nar[i]).slice(0,3).map(i=>`<button data-n="${i}" title="Show this narrative">${esc(nar[i].label)}</button>`).join('')}</div></article>`).join('')+upsell();
}
function upsell(){const r=S.data.rep,t=PLAN.tiers;if(r.tier!=='free')return'';
  if(PLAN.tier==='pro')return`<article class="insc upc"><div class="tg"><span class="ty">Pro</span></div><b>This report was made on the free plan</b><p>Run it again as Pro for ${t.pro.queries} search prompts and up to ${t.pro.insights} insights.</p><div><button class="go" data-rerun>Re-run as Pro</button></div></article>`;
  return`<article class="insc upc"><div class="tg"><span class="ty">Pro</span><span>${price()} · CREEM</span></div><b>Get up to ${t.pro.insights} insights from ${t.pro.queries} search prompts</b><p>This free report used ${t.free.queries} search prompts and shows ${t.free.insights} insights. Pro applies to every report you run after upgrading.</p><div><a class="go" href="/api/pro/checkout">Upgrade with CREEM</a></div></article>`}
$('#ins').onclick=e=>{if(e.target.closest('[data-rerun]')){const c=S.data.rep.company;history.replaceState(null,'','/#search');route();return start(c)}const n=e.target.closest('[data-n]');if(n)return focusNarrative(+n.dataset.n);const p=e.target.closest('.insc p');if(p)p.classList.toggle('open')};

function renderKPIs(){
  const i0=F0(),i1=F1(),L=i1-i0+1,ks=nSet(),p=PF();
  const cur=ks.reduce((a,k)=>a+vol(k,i0,i1,p),0),prev=ks.reduce((a,k)=>a+vol(k,Math.max(0,i0-L),i0-1,p),0),ch=prev?(cur-prev)/prev:0;
  const fr=filtRefs(false),eng=fr.reduce((a,r)=>a+r.eng,0);
  const pv=PLAT.map((_,j)=>fr.filter(r=>r.p===j).length),pt=fr.length||1,pj=pv.indexOf(Math.max(...pv)),ps=p?p.reduce((a,j)=>a+pv[j],0):pv[pj];
  const gr=growth(NF(),i0,i1,p),mom=gr>.15?'Accelerating':gr<-.15?'Fading':'Steady';
  const K=[['Sources found',fmt(fr.length),`${fmt(cur)} dated in window${prev?` · <span class="${ch>=0?'up':'dn'}">${sgn(ch)}</span>`:''}`],
    ['Engagement',eng?fmt(eng):'N/A',`likes, comments, views, shares · ${fr.filter(r=>r.eng).length} sources report it`],
    [p?'Selected platforms':'Top platform',p?(p.length===1?PLAT[p[0]]:p.length+' platforms'):(PLAT[pj]||'–'),`${pct(ps/pt)} of sources`],
    ['Momentum',mom,`<span class="${gr>=0?'up':'dn'}">${sgn(gr)}</span> latest quarter vs prior`]];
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
  $('#gsub').textContent=(S.mode==='cum'?'Cumulative sources':'Sources published per '+(step===1?'day':step+' days'))+' by narrative'+(p?' on '+pNames():'')+'. Drag across the chart to filter dates.';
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

/* ---- narrative panel (list ⇄ detail) ---- */
function spark(k){const B=buckets(),v=B.map(b=>vol(k,b.i0,b.i1,PF())),m=Math.max(...v)||1,w=72,h=26;
  return`<svg width="${w}" height="${h}" aria-hidden="true"><polyline fill="none" stroke="${C.s[k]}" stroke-width="2" points="${v.map((x,i)=>(i/Math.max(1,v.length-1)*w).toFixed(1)+','+(h-2-x/m*(h-4)).toFixed(1)).join(' ')}"/></svg>`}
const MOM={rising:'▲ rising',fading:'▼ fading',steady:'steady',unknown:'undated'};
function renderPanel(){
  const d=S.data,el=$('#npanel'),all=filtRefs(false,true),cnt=d.N.map(n=>all.filter(r=>r.k===n.k).length),tot=cnt.reduce((a,b)=>a+b,0)||1;
  if(det()==null){
    const ord=d.N.map(n=>n.k).sort((a,b)=>(a===5)-(b===5)||cnt[b]-cnt[a]);
    el.innerHTML=`<h3>Narratives</h3><p class="sub">Ranked by share of sources${PF()?' on '+pNames():''}. Click one to drill in.</p><ul class="nl">${ord.map(k=>{const n=d.N[k],g=growth(k,F0(),F1(),PF()),fp=firstPlat(k);
      return`<li><button class="nr ${S.f.n.includes(k)?'sel':''}" data-k="${k}" aria-pressed="${S.f.n.includes(k)}"><span class="t"><span class="sw" style="background:${C.s[k]}"></span>${esc(n.label)}</span>${spark(k)}<span class="m">${pct(cnt[k]/tot)} · <span class="${g>=0?'up':'dn'}">${sgn(g)}</span>${fp!=null?' · started on '+PLAT[fp]:''}</span><span class="bar"><span style="width:${(cnt[k]/tot*100).toFixed(1)}%;background:${C.s[k]}"></span></span></button></li>`}).join('')}</ul>`;
    return}
  const k=det(),n=d.N[k],g=growth(k,F0(),F1(),PF()),nref=filtRefs(false).filter(r=>r.k===k),eng=nref.reduce((a,r)=>a+r.eng,0);
  const first=PLAT.map((_,j)=>{const ds=d.refs.filter(r=>r.k===k&&r.p===j&&r.day!=null).map(r=>r.day);return ds.length?Math.min(...ds):null});
  const order=PLAT.map((_,j)=>j).filter(j=>first[j]!=null).sort((a,b)=>first[a]-first[b]),o=order.length?first[order[0]]:0,span=Math.max(1,...order.map(j=>first[j]-o));
  const top=[...nref].sort((a,b)=>b.eng-a.eng||(b.day??-1)-(a.day??-1)).slice(0,3);
  el.innerHTML=`<button class="back" data-back>‹ All narratives</button><div class="dt"><h4><span class="sw" style="background:${C.s[k]}"></span>${esc(n.label)}</h4><p>${esc(n.summary)}</p>
   <div class="st"><div><b>${pct(cnt[k]/tot,1)}</b>share of sources</div><div><b class="${g>=0?'up':'dn'}">${sgn(g)}</b>latest quarter</div><div><b>${nref.length}</b>sources</div><div><b>${eng?fmt(eng):'N/A'}</b>engagement</div></div>
   ${order.length?`<p class="lbl">Spread path: first seen on ${PLAT[order[0]]}, ${dlab(o,1)}</p>
   <ul class="sp">${order.slice(0,7).map(j=>`<li>${ptag(j,'pdot')}<span class="tr"><span style="left:calc(${((first[j]-o)/span*100).toFixed(1)}% - 4px)"></span></span><em>${j===order[0]?'origin':first[j]<=o?'same day':'+'+(first[j]-o)+'d'}</em></li>`).join('')}</ul>`:''}
   ${n.locations&&n.locations.length?`<p class="lbl">Where</p><div class="kw">${n.locations.map(l=>`<span>${esc(l.name)} · ${l.count}</span>`).join('')}</div>`:''}
   ${n.kw.length?`<p class="lbl">Key terms</p><div class="kw">${n.kw.map(w=>`<span>${esc(w)}</span>`).join('')}</div>`:''}
   ${n.narratives.length?`<p class="lbl">Narratives in this group</p>${n.narratives.slice(0,10).map(x=>`<div class="nar"><b>${esc(x.label)}</b> ${x.stance?`<span class="stance ${x.stance}">${x.stance}</span>`:''}<br><span class="m">${x.size} sources · ${MOM[x.momentum]||''}${x.engagement?' · '+fmt(x.engagement)+' engagement':''}${x.summary?' · '+esc(x.summary):''}</span></div>`).join('')}`:''}
   <p class="lbl">Top sources</p>${top.map(r=>`<p style="margin:0 0 6px;font-size:14px"><a href="#" data-ref="${r.id}" style="color:var(--ink)">${esc(r.title)}</a><br><span class="sample">${ptag(r.p,'pdot')} · ${esc(r.domain)} · ${r.eng?fmt(r.eng):'N/A'}</span></p>`).join('')||'<p class="sample">No sources in this filter.</p>'}</div>`;
}
function firstPlat(k){let best=null,bd=1e9;for(const r of S.data.refs)if(r.k===k&&r.day!=null&&r.day<bd){bd=r.day;best=r.p}return best}
$('#npanel').onclick=e=>{const b=e.target.closest('.nr');if(b)return togN(+b.dataset.k);if(e.target.closest('[data-back]')){S.f.n=[];return renderAll()}const a=e.target.closest('[data-ref]');if(a){e.preventDefault();focusRef(a.dataset.ref)}};

/* ---- references ---- */
// filtRefs(useSearch, ignoreNarrative)
function filtRefs(local=true,ignoreN=false){const f=S.f,q=local?S.q.toLowerCase():'';
  return S.data.refs.filter(r=>(r.day==null?f.d0==null:(r.day>=F0()&&r.day<=F1()))&&(ignoreN||nOn(r.k))&&pHas(r.p)&&(!q||(r.title+' '+r.text+' '+r.domain+' '+r.nlabel+' '+(r.entity||'')).toLowerCase().includes(q)))}
function sorted(){const a=filtRefs(),key=r=>r.date?new Date(r.date).getTime():0;
  return a.sort(S.sort==='eng'?(x,y)=>y.eng-x.eng||key(y)-key(x):S.sort==='old'?(x,y)=>(key(x)||9e15)-(key(y)||9e15):(x,y)=>key(y)-key(x))}
function renderRefSelects(){
  $('#rns').textContent=!S.f.n.length?'All narratives':S.f.n.length===1?S.data.N[S.f.n[0]].label:S.f.n.length+' narratives';
  $('#rn').innerHTML=`<label class="all"><input type="checkbox" data-all ${S.f.n.length?'':'checked'}> All narratives</label>`+S.data.N.map(n=>`<label><input type="checkbox" value="${n.k}" ${S.f.n.includes(n.k)?'checked':''}> <span class="pdot"><span class="sw" style="background:${C.s[n.k]};margin:0"></span>${esc(n.label)}</span></label>`).join('');
  $('#rps').textContent=S.f.p.length?pNames():'All platforms';
  $('#rp').innerHTML=`<label class="all"><input type="checkbox" data-all ${S.f.p.length?'':'checked'}> All platforms</label>`+PLAT.map((p,j)=>`<label><input type="checkbox" value="${j}" ${S.f.p.includes(j)?'checked':''}> ${ptag(j,'pdot')}</label>`).join('');
  $('#rs').value=S.sort}
const engTip=r=>r.engd?Object.entries(r.engd).filter(([k,v])=>v!=null).map(([k,v])=>fmt(v)+' '+k).join(' · '):'';
function renderRefs(){
  const a=sorted();
  $('#rcnt').textContent=`Showing ${Math.min(S.page,a.length)} of ${a.length} matching · ${S.data.refs.length} in report`;
  $('#rb').innerHTML=a.slice(0,S.page).map(r=>`<tr id="${r.id}"><td data-l="Source">${ptag(r.p)}</td><td class="t"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a><div class="by">${esc(r.domain)}${r.location?' · '+esc(r.location):''}</div></td><td data-l="Narrative" class="nw"><span class="sw" style="background:${C.s[r.k]}"></span>${esc(r.nlabel)}</td><td data-l="Date" class="nw">${r.date?fdate(r.date):'–'}</td><td data-l="Engagement" class="num" title="${esc(engTip(r))}">${r.eng?fmt(r.eng):'N/A'}</td></tr>`).join('')||'<tr><td colspan="5" class="sample">No sources match these filters.</td></tr>';
  $('#rmore').hidden=S.page>=a.length;
  const st=S.data.rep,pl=st.pipeline||{};$('#meta').textContent=`Generated ${fdate(st.generated_at)} · sources via ${st.provider}${pl.search_objective?' (prompted search)':''}${pl.page_extraction?' + page extraction':''} · ${st.embedding} embeddings · Claude insights · ${st.stats.seconds||'?'}s`;
}
$('#rq').oninput=e=>{S.q=e.target.value;S.page=25;renderRefs()};
$('#rn').onchange=e=>{const keep=$('#rnd').open;if(e.target.dataset.all!=null)S.f.n=[];else S.f.n=[...$('#rn').querySelectorAll('input[value]:checked')].map(i=>+i.value);S.page=25;renderAll();$('#rnd').open=keep};
$('#rp').onchange=e=>{const keep=$('#rpd').open;if(e.target.dataset.all!=null)S.f.p=[];else S.f.p=[...$('#rp').querySelectorAll('input[value]:checked')].map(i=>+i.value);S.page=25;renderAll();$('#rpd').open=keep};
document.addEventListener('click',e=>{for(const d of [$('#rpd'),$('#rnd')])if(d.open&&!d.contains(e.target))d.open=false});
$('#rs').onchange=e=>{S.sort=e.target.value;renderRefs()};
$('#rmore').onclick=()=>{S.page+=25;renderRefs()};
function focusRef(id){S.q='';$('#rq').value='';const r=S.data.refs.find(x=>x.id===id);if(!r)return;
  if(r.day!=null&&(r.day<F0()||r.day>F1())){S.f.d0=S.f.d1=null}
  if(!pHas(r.p))S.f.p=[];
  let a=sorted(),i=a.findIndex(x=>x.id===id);if(i<0){S.f.n=[];renderAll();a=sorted();i=a.findIndex(x=>x.id===id);if(i<0)return}
  if(i>=S.page){S.page=Math.ceil((i+1)/25)*25;renderRefs()}
  const tr=document.getElementById(id);tr.scrollIntoView({behavior:'smooth',block:'center'});tr.classList.remove('flash');void tr.offsetWidth;tr.classList.add('flash')}

/* ================= routing & theme ================= */
function route(){const res=location.hash==='#results'&&S.data;$('#v-search').hidden=!!res;$('#v-results').hidden=!res;
  if(res){window.scrollTo(0,0);renderAll()}else{$('#chips').hidden=false;renderChips();setTimeout(()=>$('#q').focus(),0)}}
addEventListener('hashchange',route);
Chart.defaults.font.family='"Hanken Grotesk",system-ui,sans-serif';
new MutationObserver(()=>{C=css();if(!$('#v-results').hidden)renderAll()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{C=css();if(!$('#v-results').hidden)renderAll()});
if(document.fonts)document.fonts.ready.then(()=>{if(!$('#v-results').hidden)renderAll()});
setMode('startup');
{const u=new URLSearchParams(location.search),pt=u.get('pro');
 if(pt){if(pt!=='failed'){try{localStorage.setItem(PKEY,pt)}catch(e){}setTimeout(()=>toast('Payment confirmed with CREEM. Your next reports use Pro.'),400)}else setTimeout(()=>toast('Payment not completed.'),400);
  history.replaceState(null,'','/'+location.hash)}}
loadPlan();
{const u=new URLSearchParams(location.search),id=u.get('report');
 if(id)openReport(id);else route()}
}
