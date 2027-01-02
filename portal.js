/* PRISM Portal v1.0 display-only layer. No OAuth, fetch, persistence, or writes.
   Integration contract: README.md. Do not pass secrets or unauthenticated data. */
'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const txt=(value,fallback='未確認')=>value===null||value===undefined||value===''?fallback:esc(value);
 const arr=x=>Array.isArray(x)?x:[];
 const integer=x=>Number.isSafeInteger(x)&&x>=0;
 const stat=x=>integer(x)?String(x):'未確認';
 const allowed=new Set(['受付','着手','作業中','納品','検品','反映','待ち','完了','恵一さん待ち','保留','取り下げ']);
 const closed=new Set(['完了','取り下げ']);
 const wait=new Set(['恵一さん待ち','保留','納品']);
 const names={'藤田':'ことね','篠澤':'広','美鈴':'美鈴','秦谷':'美鈴','倉本':'千奈','恵一さん':'恵一さん'};
 const who=x=>txt(names[x]??x);
 const icon=id=>'<svg class="ico" aria-hidden="true"><use href="#'+id+'"/></svg>';
 const validDate=x=>typeof x==='string'&&x!==''&&Number.isFinite(Date.parse(x));
 const day=x=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x));
 const hour=x=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(x));
 const jp=x=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',weekday:'short'}).format(new Date(x));
 const clock=x=>validDate(x)?esc(day(x)+' '+hour(x)+' JST'):'未確認';
 const due=x=>x===null||x===''?'期限なし':clock(x);
 const fullClock=x=>{if(!validDate(x))return '未確認';const d=new Date(Date.parse(x));const j=new Date(d.getTime()+9*3600000);return j.getUTCFullYear()+'年'+(j.getUTCMonth()+1)+'月'+j.getUTCDate()+'日 '+String(j.getUTCHours()).padStart(2,'0')+':'+String(j.getUTCMinutes()).padStart(2,'0')};
 const safeURL=value=>{try {const p=new URL(value);return p.protocol==='https:'&&!p.username&&!p.password?p.href:null}catch{return null}};
 const imageURL=value=>typeof value==='string'&&/^(?:\.\/)?assets\/[a-zA-Z0-9_./-]+\.(png|jpe?g|webp|svg)$/i.test(value)&&!value.includes('..')?value:null;
 const link=(url,label)=>{const u=safeURL(url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>':'<span class="small">参照先未確認</span>'};
 const tag=(s,cls='')=>'<span class="label '+cls+'">'+txt(s)+'</span>';
 const status=s=>tag(s,s==='完了'?'success':s==='取り下げ'?'quiet':s==='保留'?'warn':wait.has(s)?'pending':'');
 const section=(name,ico)=>'<div class="section">'+icon(ico)+'<h2>'+name+'</h2></div>';
 const cardtitle=(name,ico,extra='')=>'<div class="cardtitle">'+icon(ico)+'<h2>'+name+'</h2>'+extra+'</div>';
 let sortAsc=false;
 let mode='production', session='signed-out', generation=0, hooks={}, snapshot=null, active=null, view='home', filter='all', detailCache=new Map(), ruleCache=new Map(), detailSerial=0, ruleSerial=0, pendingHash=null, lastFocus=null;
 let plannerMode='week', plannerDay=null, weatherByDay=null, weatherTried=false, plannerWeekOffset=0, plannerMonthOffset=0;const homeFilter={doing:'作業中',wait:null,week:null};
 const now=()=>mode==='demo'&&validDate(snapshot?.now)?Date.parse(snapshot.now):Date.now();
 const entries=()=>snapshot?.requests??[];
 const live=()=>session==='authorized'||mode==='demo';
 const healthy=()=>snapshot?.state==='ready'&&validDate(snapshot?.generatedAt)&&now()-Date.parse(snapshot.generatedAt)<=60*60*1000&&Date.parse(snapshot.generatedAt)<=now()+5*60*1000&&integer(snapshot?.unreadableCount)&&snapshot.unreadableCount===0&&!snapshot?.issues?.length;
 const isActive=r=>!closed.has(r.status);
 const overdue=r=>isActive(r)&&validDate(r.deadline)&&Date.parse(r.deadline)<now();
 const todays=r=>isActive(r)&&validDate(r.deadline)&&day(r.deadline)===day(now());
 const waiting=r=>isActive(r)&&wait.has(r.status);
 const freshness=()=>validDate(snapshot?.generatedAt)?'索引 '+clock(snapshot.generatedAt):'索引の生成時刻：未確認';
 function clearDOM(){
  snapshot=null; active=null; plannerMode='week'; plannerDay=null; plannerWeekOffset=0; plannerMonthOffset=0; detailCache.clear();ruleCache.clear();detailSerial++;ruleSerial++;
  ['home-content','threads','detail-content','rules-content','list-count','board-description','global-alert','rail-freshness'].forEach(id=>$(id).textContent='');
  $('owner').replaceChildren(new Option('全員',''));$('search').value='';filter='all';$('app').hidden=true;$('mobile-nav').hidden=true;
  view='home';document.querySelectorAll('[data-view]').forEach(e=>e.dataset.view==='home'?e.setAttribute('aria-current','page'):e.removeAttribute('aria-current'));document.querySelectorAll('[data-page]').forEach(el=>el.hidden=el.dataset.page!=='home');
  history.replaceState(null,'',location.pathname+location.search);
 }
 function setGate(){
  $('gate').hidden=live();$('app').hidden=!live();$('mobile-nav').hidden=!live();
  $('login').hidden=live()||!hooks.onLogin;$('logout').hidden=mode==='demo'||session!=='authorized';
  $('gate-login').disabled=!hooks.onLogin;
  $('gate-login').textContent=hooks.onLogin?'ログイン':'接続準備中';
  $('refresh').disabled=!hooks.refresh;
  $('last-login').textContent=localStorage.getItem('prism-last-login')?'LAST LOGIN：'+localStorage.getItem('prism-last-login'):'';$('gate-msg').textContent=session==='denied'?'このアカウントからは利用できません。許可されたアカウントでログインしてください。':'';
 }
 // The owner-authentication and real access decision must be made by Kotone's adapter.
 function setSession(state){generation++;if(state!=='authorized'){mode='production';session=['denied','error','signed-out'].includes(state)?state:'signed-out';pendingHash=null;clearDOM();setGate();return generation}
  const route=pendingHash;clearDOM();pendingHash=route;session='authorized';setGate();renderAll();return generation;
 }
 function sanitizeSnapshot(input){
  const raw=input&&typeof input==='object'?input:{};
  const issues=[];const seen=new Set();const requests=[];
  if(!Array.isArray(raw.requests))issues.push('依頼一覧が未取得');
  for(const r of arr(raw.requests)){
   if(!r||typeof r.id!=='string'||!r.id.trim()||!allowed.has(r.status)||!r.title){issues.push('必須項目が不足した依頼：'+(r?.id||'ID未確認'));continue}
   if(seen.has(r.id)){issues.push('重複した依頼ID：'+r.id);continue}
   seen.add(r.id);requests.push(r);
  }
  let state=['ready','loading','error','partial'].includes(raw.state)?raw.state:'error';
  if(issues.length&&state==='ready')state='partial';
  let count=raw.unreadableCount;
  if(!integer(count))issues.push('読めなかった数は未確認');if(!integer(raw.totalCount))issues.push('依頼総数は未確認');if(!integer(raw.activeCount))issues.push('進行中の総数は未確認');
  if(integer(raw.totalCount)&&integer(count)&&raw.totalCount<requests.length+count)issues.push('索引の総数と内訳が矛盾');
  if(integer(raw.activeCount)&&raw.activeCount!==requests.filter(isActive).length)issues.push('進行中の数と一覧が矛盾');
  return {...raw,state,requests,issues:[...arr(raw.issues),...issues],unreadableCount:integer(count)?count:null};
 }
 function setSnapshot(input,token){
  if(!live()||(mode==='production'&&token!==generation))return false;
  snapshot=sanitizeSnapshot(input);detailCache.clear();ruleCache.clear();renderAll();if(pendingHash){const id=pendingHash;pendingHash=null;openRequest(id)}return true;
 }
 function setStatus(state,message,token){if(!live()||mode==='production'&&token!==generation)return false;snapshot=sanitizeSnapshot({state,requests:[],message});detailCache.clear();renderAll();return true}
 function beginDemo(input,details,rules,assets){
  generation++;mode='demo';session='authorized';hooks={loadRequest:async id=>details[id]??null,loadRule:async id=>rules?.[id]??null};setGate();snapshot=sanitizeSnapshot({...input,avatars:assets??input.avatars});renderAll();return generation
 }
 function configure(options){hooks={...options};setGate()}
 function currentToken(){return generation}
 function countDescription(n){return (healthy()?'':'判明分 ')+stat(n)+'件'}
 function alertRender(){
  const alert=$('global-alert');let notices=[];
  if(!snapshot||snapshot.state==='loading')notices.push('索引を取得中。件数は未確認。');
  else{
   if(snapshot.state==='error')notices.push('一覧を取得できていません。件数は未確認。');
   else if(snapshot.state==='partial'||snapshot.unreadableCount>0||snapshot.issues?.length)notices.push('一部の依頼を確認できていません。表示件数は判明分。');
   if(!validDate(snapshot.generatedAt))notices.push('索引の生成時刻は未確認。');
   else if(now()-Date.parse(snapshot.generatedAt)>60*60*1000)notices.push('一覧の更新が遅れています。');else if(Date.parse(snapshot.generatedAt)>now()+5*60*1000)notices.push('索引の時刻が現在より先です。時刻のずれは未確認。');
   if(snapshot.pendingRefresh===true)notices.push('投稿済み・表示反映待ち');
   if(snapshot.message)notices.push(snapshot.message);
   if(snapshot.issues?.length)notices.push(...snapshot.issues);
   if(snapshot.unreadableCount>0)notices.push('読めなかった数：'+snapshot.unreadableCount+'件'+(arr(snapshot.unreadableIds).length?'（'+snapshot.unreadableIds.join('、')+'）':''));
  }
  alert.hidden=!notices.length;alert.className='alert';alert.innerHTML=notices.length?icon('warning')+'<div>'+notices.map(n=>'<p>'+esc(n)+'</p>').join('')+'</div>':'';
  $('rail-freshness').textContent=freshness().replace(/&amp;/g,'&');
 }
 function avatar(name,ch){let key=String(name??'');if(/ことね|藤田/.test(key))key='ことね';else if(/美鈴|秦谷/.test(key))key='美鈴';else if(/千奈|倉本/.test(key))key='千奈';else if(/広|篠澤/.test(key))key='広';const u=imageURL(snapshot?.avatars?.[key]);return '<span class="avatar" aria-hidden="true">'+(u?'<img src="'+esc(u)+'" alt="">':esc(ch))+'</span>'}
 function member(name,ch){return '<div class="person">'+avatar(name,ch)+'<span class="small">'+name+'</span></div>'}
 function openButton(r,label,cls='soft'){return '<button class="'+cls+'" data-open="'+esc(r.id)+'">'+esc(label)+'　›</button>'}
 function row(r){return '<button class="row-button" data-open="'+esc(r.id)+'"><div class="row-top"><strong>'+txt(r.title)+'</strong>'+status(r.status)+'</div><p class="small">'+who(r.owner)+'・'+due(r.deadline)+'・'+esc(r.id)+'</p><p>'+txt(r.summary)+'</p>'+((r.pendingRefresh===true)?tag('投稿済み・表示反映待ち','warn'):'')+'</button>'}
 function sectionEmpty(message='確認済み：該当なし'){return '<p class="empty">'+esc(healthy()?message:'取得・確認待ち')+'</p>'}
 function decisionBlock(r, isDetail=false){
   const d=r.decision??{};
   const opts=arr(d.options);const present=x=>typeof x==='string'&&x.trim().length>0;const show=x=>present(x)?x:null;
   const optLabel=o=>typeof o==='string'?o:o&&typeof o==='object'?o.label:null;
   const have=present(d.question)&&opts.length>=2&&opts.every(o=>present(optLabel(o)))&&present(d.recommendation)&&present(d.impact)&&present(d.until)&&validDate(r.deadline)&&present(r.owner)&&present(d.nextOwner??r.owner);
   const choices=opts.map((o,i)=>'<div class="choice"><strong>'+txt(show(optLabel(o)),'選択肢未確認')+'</strong>'+(o&&typeof o==='object'&&present(o.description)?'<span>'+esc(o.description)+'</span>':'')+'</div>').join('');
   return '<div class="decision-piece"><h3>'+txt(show(d.question)??r.title)+'</h3>'+(have?'':'<p class="quiet-text">判断材料不足（未確認項目あり）</p>')+'<div class="choices">'+(choices||'<p class="small">選択肢：未確認</p>')+'</div><div class="info"><p><b>おすすめ・理由</b><span>'+txt(show(d.recommendation))+'</span></p><p><b>見送りの影響</b><span>'+txt(show(d.impact))+'</span></p><p><b>決まるまで</b><span>'+txt(show(d.until))+'</span></p><p><b>'+DUE_ICON+'</b><span>'+due(r.deadline)+'</span></p><p><b>次にやる人</b><span>'+who(d.nextOwner??r.owner)+'</span></p></div><p class="answer">答えは藤田さんへ</p>'+(isDetail?'':openButton(r,'くわしく見る','primary details-btn'))+'</div>';
 }
 function deadlineRow(r){return '<div class="deadline"><time datetime="'+esc(r.deadline)+'">'+esc(hour(r.deadline))+'</time><div><button data-open="'+esc(r.id)+'">'+txt(r.title)+'<span class="small">'+who(r.owner)+'・'+statusPlain(r.status)+'</span></button></div><span class="side">'+icon('arrow')+'</span></div>'}
 function statusPlain(s){return txt(s)}
 function statusCounts(list,sec){return ['受付','作業中','納品','検品','反映','恵一さん待ち','保留'].map(s=>'<button class="stat-pill" data-spill="'+sec+':'+s+'" aria-pressed="'+(homeFilter[sec]===s)+'">'+(s==='恵一さん待ち'?'判断待ち':s)+' <b>'+list.filter(r=>r.status===s).length+'</b></button>').join('')}
 /* ===== Planner band (v2.1, 2026-12-31): MONTH / WEEK / DAY tabs at the top of home.
    Deadlines come from snapshot.requests (active only). Weather: Open-Meteo, Kyoto. */
 const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const parseDayStr=s=>{const[a,b,c]=s.split('-').map(Number);return Date.UTC(a,b-1,c)};
 const fmtDayStr=ms=>{const d=new Date(ms);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')};
 const addDays=(s,n)=>fmtDayStr(parseDayStr(s)+n*86400000);
 const wdOf=s=>WD[new Date(parseDayStr(s)).getUTCDay()];
 const mdLabel=s=>{const p=s.split('-');return Number(p[1])+'月'+Number(p[2])+'日'};
 const ymLabel=s=>{const p=s.split('-');return Number(p[0])+'年'+Number(p[1])+'月'};
 function dueMap(){const m=new Map();for(const r of entries()){if(!isActive(r)||!validDate(r.deadline))continue;const d=day(r.deadline);if(!m.has(d))m.set(d,[]);m.get(d).push(r)}for(const list of m.values())list.sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline)||a.id.localeCompare(b.id));return m}
 const WX_SVG={sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',cloud:'<path d="M17.5 18a4.5 4.5 0 0 0 .4-8.98 6 6 0 0 0-11.7 1.3A4 4 0 0 0 7 18h10.5z"/>',rain:'<path d="M17.5 15a4.5 4.5 0 0 0 .4-8.98 6 6 0 0 0-11.7 1.3A4 4 0 0 0 7 15h10.5z"/><path d="M8 18l-1 2M12.5 18l-1 2M17 18l-1 2"/>',snow:'<path d="M17.5 15a4.5 4.5 0 0 0 .4-8.98 6 6 0 0 0-11.7 1.3A4 4 0 0 0 7 15h10.5z"/><path d="M8 19h.01M12 20h.01M16 19h.01M10 17.5h.01M14 17.5h.01"/>',fog:'<path d="M17.5 14a4.5 4.5 0 0 0 .4-8.98 6 6 0 0 0-11.7 1.3A4 4 0 0 0 7 14h10.5z"/><path d="M5 18h14M7 21h10"/>',storm:'<path d="M17.5 14a4.5 4.5 0 0 0 .4-8.98 6 6 0 0 0-11.7 1.3A4 4 0 0 0 7 14h10.5z"/><path d="M12 15l-2 4h3l-2 3"/>'};
 const wxKind=c=>c===0||c===1?'sun':c===2||c===3?'cloud':c===45||c===48?'fog':(c>=71&&c<=77)||c===85||c===86?'snow':c>=95?'storm':'rain';
 const wxIcon=c=>'<svg class="wx-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+WX_SVG[wxKind(c)]+'</svg>';
 function loadWeather(){
  if(weatherTried)return;weatherTried=true;
  fetch('https://api.open-meteo.com/v1/forecast?latitude=35.0116&longitude=135.7681&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FTokyo&forecast_days=16')
   .then(r=>{if(!r.ok)throw new Error('wx');return r.json()})
   .then(j=>{const t=arr(j?.daily?.time),m={};t.forEach((d,i)=>{m[d]={code:j.daily.weather_code[i],hi:j.daily.temperature_2m_max[i],lo:j.daily.temperature_2m_min[i]}});weatherByDay=m;if(live()&&snapshot&&view==='home')renderHome()})
   .catch(()=>{});
 }
 function wxHTML(s,cls){const w=weatherByDay?.[s];if(!w||!Number.isFinite(w.code))return '';const temp=Number.isFinite(w.hi)&&Number.isFinite(w.lo)?'<span class="wx-temp">'+Math.round(w.hi)+'°/'+Math.round(w.lo)+'°</span>':'';return '<span class="wx '+(cls??'')+'"><span class="wx-word">'+wxIcon(w.code)+'</span>'+temp+'</span>'}
 function ownerFaces(list){const seen=new Map();for(const r of list){const disp=names[r.owner]??r.owner??'';if(disp&&!seen.has(disp))seen.set(disp,disp.slice(0,1))}return [...seen].map(([n,ch])=>avatar(n,ch)).join('')}
 const DUE_ICON='<svg class="due-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1V3a1 1 0 0 1 1-1z" opacity=".92"/><circle cx="17.5" cy="17.5" r="5.2" fill="#fff"/><path d="M17.5 14.6v3l2 1.4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>';
 function plannerWeek(due,todayStr){
  const start=addDays(todayStr,plannerWeekOffset*7);
  let cards='';
  for(let i=0;i<7;i++){const s=addDays(start,i),list=due.get(s)??[],isToday=s===todayStr;
   cards+='<button class="pday-card'+(isToday?' today':'')+'" data-pday="'+s+'"><span class="pd-name">'+(isToday?'Today':wdOf(s))+'</span><span class="pd-date">'+Number(s.split('-')[2])+'</span>'+wxHTML(s)+'<span class="pd-count">'+(list.length?DUE_ICON+'<span>'+list.length+'件</span>':'なし')+'</span><span class="pavatars">'+(list.length?ownerFaces(list):'')+'</span></button>';
  }
  return '<p class="prange"><button class="pnav sm" data-pwnav="-1" aria-label="前の週">‹</button><span>'+mdLabel(start)+' 〜 '+mdLabel(addDays(start,6))+'</span><button class="pnav sm" data-pwnav="1" aria-label="次の週">›</button></p><div class="pweek">'+cards+'</div>';
 }
 function plannerMonth(due,todayStr,selStr){
  const base=new Date(parseDayStr(todayStr));const target=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+plannerMonthOffset,1));const first=fmtDayStr(target.getTime()),startWd=target.getUTCDay(),dim=fmtDayStr(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).split('-')[2];
  let cells=WD.map(w=>'<span class="pm-wd">'+w+'</span>').join('');
  for(let i=0;i<startWd;i++)cells+='<span class="pm-cell empty"></span>';
  for(let d=1;d<=Number(dim);d++){const s=first.slice(0,8)+String(d).padStart(2,'0'),list=due.get(s)??[];
   cells+='<button class="pm-cell'+(s===todayStr?' today':'')+(s===selStr?' sel':'')+'" data-pday="'+s+'"><span class="pm-top"><span class="pm-date">'+d+'</span>'+(list.length?'<span class="pm-count">'+list.length+'件</span>':'')+'</span>'+wxHTML(s,'wx-sm')+'</button>';
  }
  return '<p class="prange"><button class="pnav sm" data-pmnav="-1" aria-label="前の月">‹</button><span>'+ymLabel(first)+'</span><button class="pnav sm" data-pmnav="1" aria-label="次の月">›</button></p><div class="pmonth">'+cells+'</div>';
 }
 function plannerDayView(due,selStr){
  const list=due.get(selStr)??[];
  return '<div class="pday-head"><button class="pnav" data-pnav="-1" aria-label="前の日">‹</button><p class="pday-title">'+mdLabel(selStr)+'（'+wdOf(selStr)+'）</p><button class="pnav" data-pnav="1" aria-label="次の日">›</button></div>'
   +(wxHTML(selStr)?'<p class="pday-wx">京都 '+wxHTML(selStr)+'</p>':'')
   +'<div class="pday-list">'+(list.length?list.map(r=>'<div class="prog-item"><button class="row-button" data-open="'+esc(r.id)+'"><span class="prog-top">'+avatar(r.owner)+'<span class="title">'+txt(r.title)+'</span></span><span class="prog-meta">'+statusPill(r.status)+((r.nextAction||r.summary)?'<span class="prog-next"><span class="next-label">NEXT</span><svg class="next-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg><span class="next-text">'+txt(r.nextAction??r.summary)+'</span></span>':'')+'<span class="prog-due">'+DUE_ICON+'<span>'+hour(r.deadline)+'</span></span></span></button></div>').join(''):'<p class="empty">この日の期限はありません</p>')+'</div>';
 }
 function plannerHTML(){
  const todayStr=day(now()),selStr=plannerDay??todayStr,due=dueMap();
  const tab=(m,label)=>'<button class="ptab" data-ptab="'+m+'" aria-pressed="'+String(plannerMode===m)+'">'+label+'</button>';
  const body=plannerMode==='month'?plannerMonth(due,todayStr,selStr):plannerWeek(due,todayStr);
  return '<div class="planner"><div class="ptabs" role="group" aria-label="カレンダー表示の切り替え">'+tab('month','MONTH')+tab('week','WEEK')+'</div><div class="pbody">'+body+'</div></div>';
 }
 const catHead=(en,jp)=>'<div class="cat-head"><p class="cat-en">'+en+'</p><p class="cat-jp">'+jp+'</p></div>';
 function renderHome(){
  const list=entries(), activeRows=list.filter(isActive), ds=activeRows.filter(r=>r.status==='恵一さん待ち'), dueRows=activeRows.filter(todays).sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline)||a.id.localeCompare(b.id)), over=activeRows.filter(overdue), waits=activeRows.filter(waiting), working=activeRows.filter(r=>r.status==='作業中'), recent=list.filter(r=>r.status==='完了'&&validDate(r.updatedAt)&&Date.parse(r.updatedAt)<=now()&&Date.parse(r.updatedAt)>=now()-7*86400000);
  const canCount=!!snapshot&&['ready','partial'].includes(snapshot.state);
  const count=n=>canCount?countDescription(n):'未確認';
  const faces=['ことね','美鈴','広','千奈'].map((n,i)=>{const f=arr(snapshot?.greetings).find(g=>g.name===n&&validDate(g.at)&&day(g.at)===day(now()));return '<div class="member-line">'+avatar(n,['こ','美','広','千'][i])+'<div><strong>'+n+'</strong><p class="small">'+(f?txt(f.text, '挨拶の内容未確認')+'<br>'+clock(f.at):'今日の実績は未確認')+'</p></div>'+ (f?.url?link(f.url,'出典'):tag(f?'実績':'未確認','quiet'))+'</div>'}).join('');
  const capacities=['ことね','美鈴','広','千奈'].map(n=>{const c=arr(snapshot?.capacities).find(c=>c.name===n);if(!c)return '<div class="row"><div class="row-top"><div class="cap-who">'+avatar(n)+'<b>'+n+'</b></div>'+tag('未確認','quiet')+'</div></div>';const stale=validDate(c.validUntil)&&Date.parse(c.validUntil)<now(); return '<div class="row"><div class="row-top cap-who">'+avatar(n)+'<b>'+n+'</b>'+tag(stale?'古い情報':c.kind==='actual'?'実数':c.kind==='estimate'?'目安':'未確認',stale?'warn':'quiet')+'</div><p>'+txt(c.value)+'</p><p class="small">観測 '+clock(c.observedAt)+(validDate(c.validUntil)?'｜有効期限 '+clock(c.validUntil):'｜有効期限 未確認')+'</p>'+(c.url?link(c.url,'出典'):'')+'</div>'}).join('');
  const nextHTML=r=>(r.nextAction||r.summary)?'<span class="prog-next"><span class="next-label">NEXT</span><svg class="next-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg><span class="next-text">'+txt(r.nextAction??r.summary)+'</span></span>':'';
  const progItem=(r,opt={})=>'<div class="prog-item"><button class="row-button" data-open="'+esc(r.id)+'"><span class="prog-top">'+avatar(r.owner)+'<span class="title">'+txt(r.title)+'</span></span><span class="prog-meta">'+statusPill(r.status)+nextHTML(r)+(opt.dueLine?'':'<span class="prog-due">'+DUE_ICON+'<span>'+fullClock(r.deadline)+'</span></span>')+'</span>'+(opt.wait?'<span class="wait-rel">'+(r.waitingFor&&r.waiter&&r.waiter!==r.waitingFor?avatar(r.waiter)+'<svg class="next-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>'+avatar(r.waitingFor)+'<span>'+who(r.waitingFor)+'の作業を待っている</span>':r.waitingFor?avatar(r.waitingFor)+'<span>'+who(r.waitingFor)+'の確認待ち</span>':'<span>待っている相手は未確認</span>')+'</span>':'')+(opt.dueLine?'<span class="prog-due-line">'+DUE_ICON+'<span>'+fullClock(r.deadline)+'</span></span>':'')+'</button></div>';
  const progressRows=(homeFilter.doing?activeRows.filter(r=>r.status===homeFilter.doing):activeRows).map(r=>{const p=r.progress;const bar=(p&&integer(p.done)&&integer(p.total)&&p.total>0&&p.done<=p.total)?'<p class="small prog-bar"><b>'+p.done+' / '+p.total+'</b> '+txt(p.unit,'件')+'｜残 '+(p.total-p.done)+' '+txt(p.unit,'件')+'</p><progress class="progress" max="'+p.total+'" value="'+p.done+'" aria-label="'+esc(r.title)+'の進捗"></progress>':'';return progItem(r)+bar}).join('');
  const jstDay=day(now());const noon=Date.parse(jstDay+'T12:00:00+09:00');const weekday=new Date(noon+9*3600000).getUTCDay();const weekStart=day(noon-((weekday+6)%7)*86400000),weekEnd=day(noon+(6-(weekday+6)%7)*86400000);const inWeek=x=>validDate(x)&&day(x)>=weekStart&&day(x)<=weekEnd;const weeklyDue=activeRows.filter(r=>inWeek(r.deadline)).sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline));const schedules=arr(snapshot?.schedule).filter(s=>inWeek(s.at)).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).map(s=>'<div class="week-row"><b>'+txt(s.title)+'</b><span class="small">'+clock(s.at)+'｜'+txt(s.kind==='actual'?'実績':s.kind==='planned'?'予定':'未確認')+'｜'+who(s.owner)+(s.auto===true?'｜自動実行':s.auto===false?'｜手動':'')+'</span>'+(s.url?link(s.url,'出典'):'')+'</div>').join('');
  const decisions=arr(snapshot?.decisions).map(d=>'<div class="row"><strong>'+txt(d.title)+'</strong><p>'+txt(d.summary)+'</p><p class="small">'+clock(d.at)+'</p>'+(d.requestId?'<button class="soft" data-open="'+esc(d.requestId)+'">関連依頼を見る ›</button>':'')+'</div>').join('');
  loadWeather();
  $('home-content').innerHTML=plannerHTML()+
  catHead('PENDING','恵一さんを待ってる')+'<article id="decision-card" class="card decision"><div class="decision-top"><span class="count">'+(canCount?ds.length:'—')+'<span class="small">件'+(!healthy()&&canCount?'（判明分）':'')+'</span></span></div>'+(ds.length?ds.map(decisionBlock).join(''):sectionEmpty('今日決めることはありません'))+'</article>'+
  catHead("TODAY'S TASK",'今日のお仕事')+'<article id="deadline-card" class="card calendar">'+(wxHTML(day(now()))?'<p class="today-wx">京都 '+wxHTML(day(now()))+'</p>':'')+'<div class="deadline-list">'+(dueRows.length?dueRows.map(r=>'<div class="prog-item today-item">'+'<button class="row-button" data-open="'+esc(r.id)+'"><span class="today-left"><span class="today-time">'+icon('clock')+'<span>'+hour(r.deadline)+'</span></span>'+avatar(r.owner)+'</span><span class="today-main"><span class="title">'+txt(r.title)+'</span><span class="prog-meta">'+statusPill(r.status)+(overdue(r)?'<span class="over-badge">期限超過</span>':'')+nextHTML(r)+'</span></span></button></div>').join(''):sectionEmpty('今日の期限はありません'))+'</div>'+'</article>'+
  
  
  catHead('TEAM MEMBERS','メンバー紹介')+'<article class="card">'+[['ことね','リーダー。全体の調整と、最後の確認を担当'],['美鈴','精読と数え直し。資料の点検を担当'],['広','企画と、使う人の目線からの確認を担当'],['千奈','画像・動画・デザインと、仕事と人をつなぐ係']].map(m=>'<div class="member-line">'+avatar(m[0])+'<div><strong>'+m[0]+'</strong><p class="small">'+m[1]+'</p></div></div>').join('')+'</article>'+
  catHead('NOW DOING','進行中のお仕事')+'<article class="card"><p><b>'+count(activeRows.length)+'</b></p>'+(canCount?'<div class="stats">'+statusCounts(activeRows,'doing')+'</div>':'')+(progressRows||sectionEmpty('この状態の依頼なし'))+'<button class="soft" style="margin-top:16px" data-filter-open="active">進行中をすべて見る　›</button></article>'+
  catHead('WAITING','待っていること')+'<article class="card"><p><b>'+count(waits.length)+'</b> （うち判断 '+count(ds.length)+'）</p>'+(canCount?'<div class="stats">'+statusCounts(waits,'wait')+'</div>':'')+((homeFilter.wait?waits.filter(r=>r.status===homeFilter.wait):waits).length?(homeFilter.wait?waits.filter(r=>r.status===homeFilter.wait):waits).map(r=>progItem(r,{dueLine:true,wait:true})).join(''):sectionEmpty('この状態の待ちなし'))+'</article>'+
  catHead('WEEKLY TASK','今週のお仕事')+'<article class="card"><p><b>'+count(weeklyDue.length)+'</b></p>'+(canCount?'<div class="stats">'+statusCounts(weeklyDue,'week')+'</div>':'')+'<h3 style="margin-top:12px">依頼</h3><div class="week-list">'+((homeFilter.week?weeklyDue.filter(r=>r.status===homeFilter.week):weeklyDue).length?(homeFilter.week?weeklyDue.filter(r=>r.status===homeFilter.week):weeklyDue).map(r=>progItem(r,{dueLine:true})).join(''):sectionEmpty('この状態の依頼なし'))+'</div></article>';
  $('footer').textContent='';
 }
 function match(r,s){return s==='all'||s==='active'&&isActive(r)||s==='decision'&&r.status==='恵一さん待ち'||s==='wait'&&waiting(r)||s==='done'&&r.status==='完了'||s==='withdrawn'&&r.status==='取り下げ'||s==='overdue'&&overdue(r)||s==='today'&&todays(r)}
 const statusPill=s=>'<span class="tag-pill">'+(s==='恵一さん待ち'?'判断待ち':txt(s,'未確認'))+'</span>';
 const dueShort=x=>x===null||x===''?'期限なし':clock(x).replace(' JST','');
 const projBadge=p=>'<span class="proj-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></span>';
 $('sort-toggle')?.addEventListener('click',()=>{sortAsc=!sortAsc;$('sort-toggle').textContent=sortAsc?'古い順 ↑':'新しい順 ↓';renderList()});
 function renderList(){
  const q=$('search').value.trim().toLowerCase(), owner=$('owner').value;
  const list=entries().filter(r=>match(r,filter)&&(!owner||r.owner===owner)&&[r.id,r.title,r.owner,names[r.owner],r.project,r.summary].map(x=>x??'').join(' ').toLowerCase().includes(q));
  $('list-count').textContent=(healthy()?'':'判明分 ')+list.length+'件'+(filter==='today'?'｜今日期限':filter==='overdue'?'｜期限超過':'');
  if(!snapshot||snapshot.state==='error'||snapshot.state==='loading')$('list-count').textContent='取得できていません（件数未確認）';
  list.sort((a,b)=>{const ta=Date.parse(a.updatedAt)||0,tb=Date.parse(b.updatedAt)||0;return sortAsc?ta-tb:tb-ta});
  $('threads').innerHTML=list.length?list.map(r=>'<button class="thread" data-thread="'+esc(r.id)+'" aria-pressed="'+String(r.id===active)+'"><div class="row-top"><span class="small id-label">ID：'+esc(r.id)+'</span>'+statusPill(r.status)+'</div><h3>'+txt(r.title)+'</h3><p>'+txt(r.summary)+'</p><span class="thread-meta">'+(r.firstAuthor?avatar(r.firstAuthor):'')+'<span>'+who(r.firstAuthor??r.owner)+'</span>'+projBadge(r.project)+'<span>'+txt(r.project)+'</span><span class="prog-due">'+DUE_ICON+'<span>'+dueShort(r.deadline)+'</span></span></span>'+(overdue(r)?'<span class="tag-pill warn">期限超過</span>':'')+'</button>').join(''):'<p class="empty">'+(healthy()?'該当する依頼なし':'最新の一覧を確認できていません')+'</p>';
  $('board-description').textContent=(mode==='demo'?'ダミー試験｜':'')+'総数 '+stat(snapshot?.totalCount)+'件';
 }
 function ownerOptions(){const old=$('owner').value;const owners=[...new Set(entries().map(r=>r.owner).filter(Boolean))];$('owner').replaceChildren(new Option('全員',''),...owners.map(n=>new Option(names[n]??n,n)));if(owners.includes(old))$('owner').value=old}
 function fmtBody(text){
  const lines=String(text??'').split(/\r?\n/);let out='',listOpen=false,first=true;
  const closeList=()=>{if(listOpen){out+='</ul>';listOpen=false}};
  for(const raw of lines){const line=raw.trim();
   if(first&&line==='')continue;
   if(line.startsWith('・')){if(!listOpen){out+='<ul class="ev-list">';listOpen=true}out+='<li>'+esc(line.slice(1).trim())+'</li>';first=false;continue}
   closeList();
   if(line==='')continue;
   if(first&&line.startsWith('【')){out+='<p class="ev-subject">'+esc(line)+'</p>';first=false;continue}
   first=false;
   if(line.startsWith('■')){out+='<p class="ev-h">'+esc(line)+'</p>';continue}
   out+='<p class="ev-p">'+esc(line)+'</p>';
  }
  closeList();
  return out||'<p class="ev-p">本文未確認</p>';
 }
 function renderDetail(){
  const r=entries().find(x=>x.id===active);if(!r){$('detail-content').innerHTML='<h2>依頼の詳細</h2><p class="empty">'+(active?'依頼が一覧にないか、読み取れません。':'一覧から依頼を選ぶ。')+'</p>';return}
  const info='<h2>'+txt(r.title)+'</h2><div class="detail-meta compact-meta"><div><span class="small">状態</span><p>'+statusPill(r.status)+'</p></div><div><span class="small">担当</span><p><b>'+who(r.owner)+'</b></p></div><div><span class="small">'+DUE_ICON+' 期限</span><p>'+dueShort(r.deadline)+'</p></div><div class="detail-next"><span class="small">次の行動</span><p>'+txt(r.nextAction??r.summary)+'</p></div></div>';
  const secondary='<div class="detail-secondary small"><p><span class="id-label">ID：'+txt(r.id)+'</span>　'+projBadge(r.project)+' '+txt(r.project)+'</p><p>最終更新：'+clock(r.updatedAt)+'｜発言数：'+stat(r.eventCount)+'</p></div>';
  const decision=r.status==='恵一さん待ち'?'<div class="card decision" style="margin-top:16px">'+decisionBlock(r,true)+'</div>':'';
  const d=detailCache.get(r.id);let body='<p class="empty">本文を取得中、または未接続。</p>';
  if(d?.error)body='<p class="alert">本文を取得できません。権限や接続を確認して読み直してください。</p><button class="soft" data-retry="'+esc(r.id)+'">読み直す</button>';
  else if(d){
   const events=arr(d.events);body='<p class="small" style="margin-top:12px">発言（原文の並び順） '+events.length+'件'+(integer(r.eventCount)&&events.length!==r.eventCount?'｜索引と差あり・未確認':'')+'</p>'+events.map(e=>'<article class="event"><div class="tag">'+avatar(e.author)+'<strong>'+who(e.author)+'</strong>'+'<span class="tag-pill">'+txt(e.kind??'種類未確認')+'</span>'+'<span class="small">'+clock(e.at)+'</span>'+(e.globalStatus?'<span class="tag-pill decl">全体の状態：'+txt(e.globalStatus)+'</span>':'')+(e.status?'<span class="ev-own">発言の状態：'+txt(e.status)+'</span>':'')+'</div><div class="ev-body">'+fmtBody(e.body)+'</div><p class="small id-label">ID：'+txt(e.id)+(e.replyTo?'｜返信先 '+esc(e.replyTo):'')+(e.supersedes?'｜失効先 '+esc(e.supersedes):'')+'</p>'+(arr(e.materials).length?'<div class="link-row">'+e.materials.map((m,i)=>link(m.url??m,'材料 '+(i+1))).join('')+'</div>':'')+'</article>').join('')+(events.length?'':'<p class="empty">発言は未確認</p>');
  }
  $('detail-content').innerHTML=info+decision+body+secondary+(r.status==='恵一さん待ち'?'<p class="answer">答えは藤田さんへ。画面からの送信はできません。</p>':'')+(r.sourceUrl?'<div class="link-row">'+link(r.sourceUrl,'正本を見る')+'</div>':'<p class="small">正本へのリンク：未確認</p>');
 }
 async function loadDetail(id){const token=generation, serial=++detailSerial;const r=entries().find(x=>x.id===id);if(!r)return;detailCache.delete(id);renderDetail();if(!hooks.loadRequest){detailCache.set(id,{error:true});renderDetail();return}
  try{const d=await hooks.loadRequest(id,r.fileId,token);if(!live()||token!==generation||serial!==detailSerial||id!==active)return;detailCache.set(id,d&&d.id===id&&Array.isArray(d.events)?d:{error:true})}catch{if(token===generation&&serial===detailSerial)detailCache.set(id,{error:true})}if(token===generation&&serial===detailSerial&&id===active)renderDetail();
 }
 let ruleTextCache=null, ruleLoading=false;
 function inlineMd(s){return esc(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code class="rule-code">$1</code>')}
 function fmtRule(text){
  const lines=String(text??'').split(/\r?\n/);let out='',listOpen=false;
  const closeList=()=>{if(listOpen){out+='</ul>';listOpen=false}};
  const pullMeta=s=>{const ms=[];const c=s.replace(/（(20\d{2}-\d{2}-\d{2}[^）]*)）/g,(m,g)=>{ms.push(g);return ''});return{t:c.replace(/ {2,}/g,' '),ms}};
  const metaHtml=ms=>ms.length?' <span class="rule-meta">'+esc(ms.map(m=>'（'+m+'）').join(''))+'</span>':'';
  const FACES={'藤田ことね':'assets/face2-kotone.webp.svg','篠澤広':'assets/face2-hiro.webp.svg','秦谷美鈴':'assets/face2-misuzu.webp.svg','倉本千奈':'assets/face2-chinna.webp.svg'};
  let late=false,inBox=false,inMembers=false;
  const titleSplit=s=>s.match(/^\*\*(.+?)\*\*(（[^）]*）)?：(.*)$/s);
  const titleHtml=tm=>inlineMd('**'+tm[1]+'**'+(tm[2]||''));
  for(const raw of lines){const line=raw.replace(/\s+$/,'');const t=line.trim();
   if(/^\s+- /.test(line)){if(!listOpen){out+='<ul class="rule-list">';listOpen=true}const pm=pullMeta(t.replace(/^-\s*/,''));const tm=inMembers?titleSplit(pm.t):null;if(tm){out+='<li class="rule-sub"><p class="rule-item-title">'+titleHtml(tm)+'</p><p class="rule-li-body">'+inlineMd(tm[3])+metaHtml(pm.ms)+'</p></li>'}else{out+='<li class="rule-sub">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</li>'}continue}
   if(t.startsWith('- ')||t.startsWith('・')){if(!listOpen){out+='<ul class="rule-list">';listOpen=true}const pm=pullMeta(t.replace(/^-\s*/,'').replace(/^・\s*/,''));const fm=inMembers?pm.t.match(/^\*\*(藤田ことね|篠澤広|秦谷美鈴|倉本千奈)/):null;const liTag=fm?'<li class="rule-member">':'<li>';const face=fm?'<img class="rule-face" src="'+FACES[fm[1]]+'" alt="">':'';const tm=(late||inMembers)?titleSplit(pm.t):null;if(tm){out+=liTag+'<p class="rule-item-title">'+face+titleHtml(tm)+'</p><p class="rule-li-body">'+inlineMd(tm[3])+metaHtml(pm.ms)+'</p></li>'}else{out+=liTag+face+inlineMd(pm.t)+metaHtml(pm.ms)+'</li>'}continue}
   closeList();
   if(t===':::box'){out+='<div class="rule-box">';inBox=true;continue}
   if(t===':::'&&inBox){out+='</div>';inBox=false;continue}
   if(t===''){if(inBox)out+='<div class="rule-gap"></div>';continue}
   if(t.startsWith('# ')){const pm=pullMeta(t.slice(2));out+='<h3 class="rule-h1">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</h3>';continue}
   if(t.startsWith('## ')){const h=t.slice(3);inMembers=h.startsWith('メンバー');if(h.startsWith('棚と顔合わせ')||h.startsWith('掲示板とSlack'))late=true;const pm=pullMeta(h);out+='<h4 class="rule-h2">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</h4>';continue}
   if(t.startsWith('### ')){const pm=pullMeta(t.slice(4));out+='<h5 class="rule-h3">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</h5>';continue}
   const num=t.match(/^(\d+)([a-z]?)\.\s+(.*)$/);
   if(num){const sub=num[2]?' rule-item-sub':'';const pm=pullMeta(num[3]);const tm=titleSplit(pm.t);const inner=tm?'<div class="rule-col"><p class="rule-item-title">'+titleHtml(tm)+'</p><p class="rule-item-body">'+inlineMd(tm[3])+metaHtml(pm.ms)+'</p></div>':'<p class="rule-item-body">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</p>';out+='<div class="rule-item'+sub+'"><span class="rule-num">'+num[1]+num[2]+'</span>'+inner+'</div>';continue}
   if(t.startsWith('> ')){const pm=pullMeta(t.slice(2));out+='<p class="rule-note">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</p>';continue}
   const pm=pullMeta(t);const tm=late?titleSplit(pm.t):null;
   if(tm){out+='<p class="rule-item-title">'+titleHtml(tm)+'</p><p class="rule-p">'+inlineMd(tm[3])+metaHtml(pm.ms)+'</p>';continue}
   if(pm.t.startsWith('■')){out+='<p class="rule-p"><strong>'+inlineMd(pm.t)+'</strong>'+metaHtml(pm.ms)+'</p>';continue}
   out+='<p class="rule-p">'+inlineMd(pm.t)+metaHtml(pm.ms)+'</p>';
  }
  closeList();
  if(inBox)out+='</div>';
  return out||'<p class="empty">本文未確認</p>';
 }
 function renderRules(){
  const box=$('rules-content');
  if(!snapshot||!healthy()){box.innerHTML='<article class="card"><p class="empty">ルールを確認できていません</p></article>';return}
  box.innerHTML='<article class="card rule-doc">'+(ruleTextCache?fmtRule(ruleTextCache):'<p class="empty">読み込み中</p>')+'</article>';
  if(!ruleTextCache&&!ruleLoading){ruleLoading=true;Promise.resolve(hooks.loadRule?.('team-rules',generation)).then(raw=>{const t=typeof raw==='string'?raw:raw?.body;ruleTextCache=typeof t==='string'?t:null;ruleLoading=false;if(view==='rules')renderRules()}).catch(()=>{ruleLoading=false})}
 }
 async function openRule(id,button){const el=[...document.querySelectorAll('[data-rule-body]')].find(e=>e.dataset.ruleBody===id);if(!el)return;if(!el.hidden){el.hidden=true;button.textContent='本文を開く　›';return}el.hidden=false;button.textContent='本文を閉じる';el.textContent='取得中';const token=generation, serial=++ruleSerial;
  try{const raw=ruleCache.has(id)?ruleCache.get(id):await hooks.loadRule?.(id,token);if(!live()||token!==generation||serial!==ruleSerial||!el.isConnected)return;const text=typeof raw==='string'?raw:raw?.body;if(typeof text!=='string'){el.textContent='本文を取得できません。';return}ruleCache.set(id,text);el.textContent=text}catch{if(token===generation&&el.isConnected)el.textContent='本文を取得できません。'}
 }
 function selectView(v,resetDetail=true){if(!live())return;view=['home','board','rules'].includes(v)?v:'home';document.querySelectorAll('[data-page]').forEach(e=>e.hidden=e.dataset.page!==view);document.querySelectorAll('[data-view]').forEach(e=>e.dataset.view===view?e.setAttribute('aria-current','page'):e.removeAttribute('aria-current'));if(view==='board'){if(resetDetail)document.querySelector('.board-layout').dataset.detail='false';renderList();renderDetail()}else if(view==='rules')renderRules();window.scrollTo(0,0);$('main').focus({preventScroll:true})}
 function openRequest(id){if(!live())return;lastFocus=document.activeElement;active=id;selectView('board',false);document.querySelector('.board-layout').dataset.detail='true';history.replaceState(null,'','#request='+encodeURIComponent(id));renderList();renderDetail();$('detail-content').focus({preventScroll:true});loadDetail(id)}
 function applyFilter(f){filter=f;document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.filter===f)));renderList()}
 function renderAll(){if(!live())return;alertRender();renderHome();ownerOptions();renderList();renderDetail();renderRules();if(view==='board'&&active)loadDetail(active);}
 function callHook(name){const token=generation;try{const fn=hooks[name];if(!fn)return;Promise.resolve(fn(token)).catch(()=>{if(token===generation&&name==='refresh')setStatus('error','一覧の再取得に失敗しました。',token)})}catch{if(token===generation&&name==='refresh')setStatus('error','一覧の再取得に失敗しました。',token)}}
 document.addEventListener('click',e=>{if(e.target.closest('#brand-home')){selectView('home');return}const b=e.target.closest('button');if(!b)return;
 if(b.id==='login'||b.id==='gate-login'){callHook('onLogin');return}
 if(b.id==='logout'){const fn=hooks.onLogout;setSession('signed-out');try{Promise.resolve(fn?.()).catch(()=>{})}catch{}return}
 if(b.id==='refresh'){callHook('refresh');return}
 if(!live())return;
 if(b.dataset.view){history.replaceState(null,'',location.pathname+location.search);selectView(b.dataset.view);return}
 if(b.dataset.ptab){plannerMode=b.dataset.ptab;renderHome();return}
 if(b.dataset.spill){const [sec,st]=b.dataset.spill.split(':');homeFilter[sec]=homeFilter[sec]===st?(sec==='doing'?'作業中':null):st;renderHome();return}
 if(b.dataset.pwnav){plannerWeekOffset+=Number(b.dataset.pwnav);renderHome();return}
 if(b.dataset.pmnav){plannerMonthOffset+=Number(b.dataset.pmnav);renderHome();return}
 if(b.dataset.pnav){plannerDay=addDays(plannerDay??day(now()),Number(b.dataset.pnav));renderHome();return}
 if(b.dataset.pday){const diff=Math.round((parseDayStr(b.dataset.pday)-parseDayStr(day(now())))/86400000);plannerWeekOffset=Math.floor(diff/7);plannerMode='week';renderHome();return}
 if(b.dataset.open||b.dataset.thread){openRequest(b.dataset.open??b.dataset.thread);return}
 if(b.dataset.filterOpen){$('owner').value='';$('search').value='';selectView('board');applyFilter(b.dataset.filterOpen);return}
 if(b.dataset.filter){applyFilter(b.dataset.filter);return}
 if(b.dataset.rule){openRule(b.dataset.rule,b);return}
 if(b.dataset.retry){loadDetail(b.dataset.retry);return}
 if(b.id==='back'){document.querySelector('.board-layout').dataset.detail='false';history.replaceState(null,'',location.pathname+location.search);window.scrollTo(0,0);const target=[...document.querySelectorAll('[data-thread]')].find(x=>x.dataset.thread===active);(target??$('search')).focus({preventScroll:true});return}
 });
 $('search').addEventListener('input',renderList);$('owner').addEventListener('change',renderList);
 if(location.hash.startsWith('#request=')){try{pendingHash=decodeURIComponent(location.hash.slice(9))}catch{pendingHash=null}}
 window.PRISMPortal=Object.freeze({configure,setSession,setSnapshot,setStatus,beginDemo,currentToken,openRequest});
 setGate();
})();
