'use strict';
{
const $=s=>document.querySelector(s), app=$('#app'), top_=$('#top'), pl=$('#player'), menu=$('#menu');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const enc=new TextEncoder(), dec=new TextDecoder();
let D=null, key=null;               // course data, AES key

/* ---------- storage on this device (IndexedDB, falls back to memory) ---------- */
const S={m:new Map(),db:null,
    // iOS can drop the connection while the page is in the background, so writes reopen it and try again
  conn:()=>new Promise((ok,no)=>{const r=indexedDB.open('globalenglish8',1);r.onsuccess=()=>{S.db=r.result;ok()};r.onerror=no}),
  async tx(f,again=true){if(!S.db)return;try{f(S.db.transaction('kv','readwrite').objectStore('kv'))}catch{if(again)try{await S.conn();S.tx(f,false)}catch{}}},
  open(){return new Promise(ok=>{let r;try{r=indexedDB.open('globalenglish8',1)}catch{return ok()}
    r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onerror=()=>ok();
    r.onsuccess=()=>{S.db=r.result;const c=S.db.transaction('kv').objectStore('kv').openCursor();
      c.onsuccess=()=>{const k=c.result;if(!k)return ok();S.m.set(k.key,k.value);k.continue()};c.onerror=()=>ok()}})},
  get:(k,d)=>S.m.has(k)?S.m.get(k):d,
  set(k,v){S.m.set(k,v);S.tx(o=>o.put(v,k))},
  del(k){S.m.delete(k);S.tx(o=>o.delete(k))}};

/* ---------- encrypted files: 12-byte iv + AES-GCM ciphertext ---------- */
async function getFile(path){
  let c=null,r=null;try{c=await caches.open('ge8');r=await c.match(path)}catch{}
  if(!r){r=await fetch(path);if(!r.ok)throw Error('Không tải được bài ('+r.status+')');try{await c?.put(path,r.clone())}catch{}}
  return new Uint8Array(await r.arrayBuffer())}
async function open_(path,k=key){const b=await getFile(path);return crypto.subtle.decrypt({name:'AES-GCM',iv:b.subarray(0,12)},k,b.subarray(12))}
async function derive(pw,L){
  const base=await crypto.subtle.importKey('raw',enc.encode(pw.trim()),'PBKDF2',false,['deriveKey']);
  const salt=Uint8Array.from(atob(L.salt),c=>c.charCodeAt(0));
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:L.iterations},base,{name:'AES-GCM',length:256},false,['decrypt'])}
async function loadData(k,v){const o=JSON.parse(dec.decode(await open_('data.enc?v='+v,k)));key=k;D=o;D.v=v}

/* ---------- helpers ---------- */
const lessons=()=>D.units.flatMap(u=>u.lessons), byId=id=>lessons().find(l=>l.id===id);
const norm=s=>String(s??'').toLowerCase().replace(/[‘’`´]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-')
  .replace(/\bcan't\b/g,'cannot').replace(/\bwon't\b/g,'will not').replace(/n't\b/g,' not').replace(/'re\b/g,' are').replace(/'ve\b/g,' have').replace(/'m\b/g,' am').replace(/'ll\b/g,' will')
  .replace(/[.,!?;:"()…]/g,' ').replace(/\s+/g,' ').trim();
const strict=s=>String(s??'').replace(/[‘’`´]/g,"'").replace(/[“”]/g,'"').replace(/…/g,'...').replace(/\s+/g,' ').trim();
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const time=t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
// 0.05 s of silence
const SILENT='data:audio/wav;base64,'+btoa('RIFF\xb4\x01\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x90\x01\0\0'+'\x80'.repeat(400));
const spk='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9zm13.5 3a4.500 4.500 0 0 0-2.500-4v8a4.500 4.500 0 0 0 2.500-4zM14 3.200v2.100a7 7 0 0 1 0 13.400v2.100a9 9 0 0 0 0-17.600z"/></svg>';
const sayBtn=t=>`<button class="say" data-say="${esc(t)}" aria-label="Nghe: ${esc(t)}">${spk}</button>`;
// recorded voice: one encrypted bundle per lesson = 4-byte length + JSON {text:[start,length]} + mp3 clips
const vo=new Audio();let V={k:null,p:null,x:null,b:null},voTok=0,voUrl=null;
function voices(l){const k=l.id.replace('.','-');if(V.k===k&&!V.bad)return V.p;const w=V={k,x:null,b:null};
  return w.p=open_(`voice/${k}.enc?v=${D.v}`).then(b=>{const n=new DataView(b).getUint32(0);w.x=JSON.parse(dec.decode(new Uint8Array(b,4,n)));w.b=b.slice(4+n)}).catch(()=>{w.bad=true})}
async function say(t){au.pause();window.speechSynthesis?.cancel();const tok=++voTok,l=cur;if(!l)return speak(t);
  // iOS: play() has to be called inside the tap, also when the clips are still downloading
  if(!V.x){vo.src=SILENT;vo.play().catch(()=>{});await voices(l);if(tok!==voTok)return}
  const c=V.x?.[t];if(!c)return speak(t);
  if(voUrl)URL.revokeObjectURL(voUrl);voUrl=URL.createObjectURL(new Blob([V.b.slice(c[0],c[0]+c[1])],{type:'audio/mpeg'}));vo.src=voUrl;
  try{await vo.play()}catch(e){if(e.name!=='AbortError'&&tok===voTok)speak(t)}}
function speak(t){const y=window.speechSynthesis;if(!y)return;
  const u=new SpeechSynthesisUtterance(t.replace(/\(.*?\)/g,'').replace(/…/g,' ').replace(/ \/ /g,', '));u.lang='en-GB';u.rate=.9;
  const a=y.getVoices().filter(v=>/^en/.test(v.lang)),v=a.find(v=>/Samantha|Ava|Allison|Serena|Kate|Martha|Zira|Jenny|Sonia|Female/i.test(v.name));if(v){u.voice=v;u.lang=v.lang}y.speak(u)}
const steps=l=>['tu-vung','doc-nghe',...(l.ex.length?['bai-tap']:[])];
const stepName={'tu-vung':'Từ vựng','doc-nghe':"Learner's Book",'bai-tap':'Workbook'};
const isDone=(l,s)=>!!S.get('done:'+l.id+':'+s), prog=l=>steps(l).filter(s=>isDone(l,s)).length/steps(l).length;

/* ---------- routing: #1-3-bai-tap ---------- */
let cur=null,step=null,io=null;
const go=h=>{if(location.hash==='#'+h)route();else location.hash=h};
const link=(l,s)=>l.id.replace('.','-')+'-'+s;
function route(){if(!D)return;
  P.hide();io?.disconnect();pages.clear();urls.forEach(u=>URL.revokeObjectURL(u));urls=[];
  const m=location.hash.match(/^#(\d)-(\d+)-([a-z-]+)$/);cur=m&&byId(m[1]+'.'+m[2]);step=cur&&(steps(cur).includes(m[3])?m[3]:'tu-vung');
  top_.hidden=false;if(cur){S.set('last',link(cur,step));lesson()}else home();window.scrollTo(0,0);app.focus({preventScroll:true})}

function home(){document.title='Global English 8';
  top_.innerHTML='<div class="wrap"><b></b><button data-a="menu">Cài đặt</button></div>';
  const last=S.get('last'),m=last&&last.match(/^(\d)-(\d+)/),nl=m?byId(m[1]+'.'+m[2]):lessons()[0];
  app.innerHTML=`<section class="hero"><div class="wrap"><h1>Global English 8</h1><button data-go="${last||link(nl,'tu-vung')}">${m?'Học tiếp':'Bắt đầu'} ${esc(nl.id)} ${esc(nl.title)}</button></div></section>`+
  `<div>`+D.units.map(u=>{const p=u.lessons.reduce((a,l)=>a+prog(l),0)/u.lessons.length;return `<section class="unit"><div class="wrap"><div><h2><span>Unit ${u.n}</span>${esc(u.title)}</h2><p class="mute">${esc(u.vi)}</p><div class="bar" role="img" aria-label="Đã học ${Math.round(p*100)}%"><i style="width:${p*100}%"></i></div></div><ol class="path">`+
    u.lessons.map(l=>{const q=steps(l).filter(s=>isDone(l,s)).length,n=steps(l).length;return `<li><button data-go="${link(l,'tu-vung')}" class="${q===n?'done':''}"><i>${l.id}</i><span>${esc(l.title)}${q?`<small>${q===n?'Đã xong':`Xong ${q}/${n} phần`}</small>`:''}</span></button></li>`}).join('')+
    `<li><button data-go="kiem-tra-${u.n}"><i>${u.n}</i><span>Check your progress</span></button></li></ol></div></section>`}).join('')+'</div>';
  const c=location.hash.match(/^#kiem-tra-(\d)$/);if(c)check(D.units[c[1]-1])}

const unitOf=l=>D.units.find(u=>u.lessons.includes(l));
function check(u){setEx(u,'lb');top_.innerHTML=`<div class="wrap"><button data-go="">Lộ trình</button><b>Unit ${u.n}: Check your progress</b><button data-a="menu">Cài đặt</button></div>`;
  app.innerHTML=`<div class="wrap"><div class="intro"><h1>Check your progress</h1><p class="mute">Ôn lại cả Unit ${u.n}. Xem trang sách rồi làm bài ngay bên dưới.</p></div>${u.check.map(p=>lbPage(p)).join('')}<div class="next">${D.units[u.n]?`<button class="main" data-go="${link(D.units[u.n].lessons[0],'tu-vung')}">Sang Unit ${u.n+1}</button>`:'<button class="main" data-go="">Về lộ trình</button>'}</div></div>`;
  watch();EX.forEach((e,i)=>paint(i))}

function lesson(){const l=cur,u=unitOf(l);document.title=l.id+' '+l.title;
  top_.innerHTML=`<div class="wrap"><button data-go="">Lộ trình</button><b>${l.id} ${esc(l.title)}</b><nav aria-label="Các phần của bài">${steps(l).map(s=>`<button data-go="${link(l,s)}" ${s===step?'aria-current="step"':''}>${stepName[s]}${isDone(l,s)?' ✓':''}</button>`).join('')}</nav><button data-a="menu">Cài đặt</button></div>`;
  const i=steps(l).indexOf(step),nx=steps(l)[i+1],all=lessons(),nl=all[all.indexOf(l)+1];
  setEx(l,step==='bai-tap'?'wb':'lb');
  const head={'tu-vung':'Từ mới, cụm từ và mẫu câu','doc-nghe':"Đọc và nghe",'bai-tap':'Bài tập Workbook'}[step];
  app.innerHTML=`<div class="wrap"><div class="intro"><h1>${head}</h1><p class="mute">${esc(l.goal)}</p></div>${step==='tu-vung'?vocab(l):step==='doc-nghe'?l.lb.map(p=>lbPage(p)).join(''):wb(l)}
  <div class="next">${nx?`<button class="main" data-a="next" data-to="${link(l,nx)}">Xong, sang ${stepName[nx]}</button>`:`<button class="main" data-a="next" data-to="${nl?link(nl,'tu-vung'):''}">${nl?`Xong, sang bài ${nl.id}`:'Xong khoá học'}</button>`}</div></div>`;
  if(step==='tu-vung')practice('cards');else watch();
  if(step!=='tu-vung')EX.forEach((e,i)=>paint(i))}

/* ---------- vocabulary ---------- */
const li=a=>`<ul class="words">${a.map(([w,v])=>`<li>${sayBtn(w)}<span><b lang="en">${esc(w)}</b>${esc(v)}</span></li>`).join('')}</ul>`;
function vocab(l){voices(l);return `<section class="sec"><h2>Từ mới</h2>${li(l.words)}</section><section class="sec"><h2>Cụm từ</h2>${li(l.phrases)}</section>
 <section class="sec"><h2>Mẫu câu</h2><div class="pats">${l.patterns.map(([p,v,x],i)=>`<div class="pat"><div><b lang="en">${esc(p)}</b><p>${esc(v)}</p><p class="row" style="margin-top:4px">${sayBtn(x)}<q lang="en">${esc(x)}</q></p></div><div><label for="pt${i}">Viết một câu của em</label><textarea id="pt${i}" lang="en" spellcheck="true" data-save="pt:${l.id}:${i}">${esc(S.get(`pt:${l.id}:${i}`,''))}</textarea></div></div>`).join('')}</div></section>
 <section class="sec"><h2>Luyện từ</h2><div class="tabs">${[['cards','Lật thẻ'],['pick','Chọn nghĩa'],['spell','Nghe và viết']].map(([k,t])=>`<button data-pr="${k}">${t}</button>`).join('')}</div><div id="pr"></div></section>`}
let Q=null;
function practice(k){const deck=shuffle([...cur.words,...cur.phrases]);Q={k,deck,i:0,good:0,back:false};document.querySelectorAll('[data-pr]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pr===k));ask()}
function ask(){const b=$('#pr'),q=Q.deck[Q.i];if(!b)return;
  if(!q){b.innerHTML=`<p class="score">${Q.k==='cards'?'Đã xem hết thẻ.':`Đúng ${Q.good}/${Q.deck.length} từ.`}</p><div class="row"><button class="main" data-pr="${Q.k}">Luyện lại</button></div>`;return}
  const n=`<p class="mute">${Q.i+1}/${Q.deck.length}</p>`;
  if(Q.k==='cards')b.innerHTML=`<button class="card" data-a="flip">${Q.back?`<strong>${esc(q[1])}</strong>`:`<strong lang="en">${esc(q[0])}</strong>`}<span class="mute">${Q.back?esc(q[0]):'Chạm để xem nghĩa'}</span></button><div class="row">${sayBtn(q[0])}<button data-a="nq">Thẻ tiếp theo</button>${n}</div>`;
  else if(Q.k==='pick'){const o=shuffle([q[1],...shuffle(lessons().flatMap(l=>l.words).map(w=>w[1]).filter(w=>w!==q[1])).slice(0,3)]);
    b.innerHTML=`<div class="quiz">${n}<strong lang="en">${esc(q[0])}</strong>${o.map(x=>`<button class="o" data-o="${esc(x)}">${esc(x)}</button>`).join('')}</div>`}
  else{b.innerHTML=`<form class="quiz" data-f="spell">${n}<div class="row" style="margin:0">${sayBtn(q[0])}<strong>${esc(q[1])}</strong></div><label for="sp">Viết từ tiếng Anh</label><input id="sp" lang="en" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="row"><button class="main">Kiểm tra</button></div><p id="spm" role="status"></p></form>`}}

/* ---------- book pages with ink ---------- */
const pages=new Map();let inkOn=false,urls=[],tool='hand',color='#d5202f';
const tools=[['hand','Cuộn trang'],['pen','Bút'],['mark','Tô sáng'],['circle','Khoanh'],['text','Gõ chữ'],['rub','Tẩy']];
const sheet=(n)=>`<div class="stick">${EX.some(e=>e.au&&'lb-'+String(e.p).padStart(3,'0')===n)?'':clipRow(n)}<div class="ink"><button data-a="ink" aria-expanded="${inkOn}">Viết lên trang</button><span class="tools" ${inkOn?'':'hidden'}>${tools.map(([k,t])=>`<button data-tool="${k}" aria-pressed="${tool===k}">${t}</button>`).join('')}<button data-undo="${n}">Hoàn tác</button></span><button data-a="big">Phóng to</button></div><div class="pan"><div class="sheet ${tool==='hand'?'':'draw'}" data-p="${n}" style="aspect-ratio:1300/${n.startsWith('lb')?1550:1630}"><div class="wait">Đang mở trang…</div><canvas></canvas>${clipPins(n)}</div></div></div>`;
// one page = the picture of the page, then its exercises as web content below it
const pageBlock=(n,ex)=>{const lb=n.startsWith('lb'),p=+n.slice(3),k='nt:'+n.replace(/-0+/,'-'),old=S.get(k,'');
  const note=ex.length?`<details class="note-box" ${old?'open':''}><summary>Ghi chú thêm</summary>`:'<div class="note-box">';
  return `<section class="pg">${sheet(n)}<div class="ans">${ex.map(i=>`<div class="ex ${EX[i].n?'':'read'}" data-x="${i}"></div>`).join('')}${lb?note+`<textarea id="nt${p}" lang="en" aria-label="Ghi chú trang ${p-1}" data-save="${k}" placeholder="${ex.length?'':'Ghi số bài rồi viết câu trả lời, ví dụ: 3a …'}">${esc(old)}</textarea>${ex.length?'</details>':'</div>'}`:''}</div></section>`};
const lbPage=p=>pageBlock('lb-'+String(p).padStart(3,'0'),EX.flatMap((e,i)=>e.p===p?[i]:[]));
function watch(){io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){io.unobserve(e.target);loadPage(e.target)}}),{rootMargin:'900px'});
  document.querySelectorAll('.sheet').forEach(s=>{setup(s);io.observe(s)})}
async function loadPage(s){crops(s.closest('.pg'));const w=s.querySelector('.wait'),n=s.dataset.p;
  try{const u=URL.createObjectURL(new Blob([await open_(`book/${n}.enc`)],{type:'image/jpeg'}));urls.push(u);
    const i=new Image();i.alt=`Trang ${+n.slice(3)-1} ${n.startsWith('lb')?"Learner's Book":'Workbook'}`;await new Promise((ok,no)=>{i.onload=ok;i.onerror=no;i.src=u});w.remove();s.prepend(i)}
  catch(e){w.innerHTML='<p>Chưa mở được trang này. Kiểm tra mạng rồi thử lại.</p><button data-a="retry">Thử lại</button>';w.style.zIndex=3}}
function setup(s){const n=s.dataset.p,c=s.querySelector('canvas'),st={n,s,c,ink:structuredClone(S.get('ink:'+n,[]))};pages.set(n,st);
  const ro=new ResizeObserver(()=>{if(!s.isConnected)return ro.disconnect();const d=Math.min(devicePixelRatio||1,2);c.width=s.clientWidth*d;c.height=s.clientHeight*d;draw(st)});ro.observe(s);
  let now=null,moved=false,pid=null,kind='';const at=e=>{const r=c.getBoundingClientRect();return[+((e.clientX-r.left)/r.width).toFixed(4),+((e.clientY-r.top)/r.height).toFixed(4)]};
  c.onpointerdown=e=>{if(tool==='hand'||tool==='text'||!e.isPrimary)return;e.preventDefault();
    // Apple Pencil wins over a palm resting on the page
    if(now){if(e.pointerType!=='pen'||kind==='pen')return;if(now.t!=='rub')st.ink.pop()}pid=e.pointerId;kind=e.pointerType;const p=at(e);
    if(tool==='rub'){now={t:'rub'};moved=false;rub(p)}else{now={t:tool,c:color,p:[p]};st.ink.push(now)}
    try{c.setPointerCapture(e.pointerId)}catch{}};
  const rub=p=>{const k=st.ink.length;st.ink=st.ink.filter(o=>o.t==='text'||!hit(o,p));if(st.ink.length!==k){moved=true;draw(st)}};
  const hit=(o,[x,y])=>o.t==='circle'?(()=>{const[a,b]=box(o),rx=Math.max((b[0]-a[0])/2,.01),ry=Math.max((b[1]-a[1])/2,.01),d=Math.hypot((x-(a[0]+b[0])/2)/rx,(y-(a[1]+b[1])/2)/ry);return d<1.35})():o.p.some(q=>Math.hypot(q[0]-x,q[1]-y)<.018);
  c.onpointermove=e=>{if(!now||e.pointerId!==pid)return;const es=e.getCoalescedEvents?.()||[],ps=(es.length?es:[e]).map(at);
    if(now.t==='rub')ps.forEach(rub);else if(now.t==='circle')now.p=[now.p[0],ps.at(-1)];else now.p.push(...ps);draw(st)};
  c.onpointerup=c.onpointercancel=e=>{if(!now||e.pointerId!==pid)return;if(now.t==='circle'&&now.p.length<2){const[x,y]=now.p[0];now.p=[[x-.03,y-.011],[x+.03,y+.011]]}
    if(now.t!=='rub'||moved)keep(st);now=null;draw(st)};
  c.onclick=e=>{if(tool==='text')addNote(st,at(e))};
  notes(st)}
const box=o=>{const[a,b]=o.p.length>1?o.p:[o.p[0],o.p[0]];return[[Math.min(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.max(a[1],b[1])]]};
const keep=st=>S.set('ink:'+st.n,structuredClone(st.ink));
function draw(st){const g=st.c.getContext('2d'),W=st.c.width,H=st.c.height;g.clearRect(0,0,W,H);g.lineCap=g.lineJoin='round';
  for(const o of st.ink){if(o.t==='text')continue;g.globalAlpha=o.t==='mark'?.35:1;g.strokeStyle=o.t==='mark'?'#ffd400':o.c;g.lineWidth=W*(o.t==='mark'?.022:.003);g.beginPath();
    if(o.t==='circle'){const[a,b]=box(o);g.ellipse((a[0]+b[0])/2*W,(a[1]+b[1])/2*H,Math.max((b[0]-a[0])/2*W,2),Math.max((b[1]-a[1])/2*H,2),0,0,7)}
    else{o.p.forEach(([x,y],i)=>i?g.lineTo(x*W,y*H):g.moveTo(x*W,y*H));if(o.p.length===1)g.lineTo(o.p[0][0]*W+.1,o.p[0][1]*H)}g.stroke()}g.globalAlpha=1}
function notes(st){st.s.querySelectorAll('.note').forEach(n=>n.remove());st.ink.forEach(o=>o.t==='text'&&noteEl(st,o))}
function noteEl(st,o){const i=document.createElement('input');i.className='note';i.lang='en';i.value=o.s;i.setAttribute('aria-label','Chữ trên trang');i.autocapitalize='off';i.style.left=o.x*100+'%';i.style.top=o.y*100+'%';
  const fit=()=>i.size=Math.max(4,i.value.length+1);fit();i.oninput=()=>{o.s=i.value;fit();keep(st)};
  i.onpointerdown=e=>{if(tool==='rub'){e.preventDefault();st.ink=st.ink.filter(x=>x!==o);keep(st);i.remove()}};
  i.onblur=()=>{if(!i.value.trim()){st.ink=st.ink.filter(x=>x!==o);keep(st);i.remove()}};st.s.append(i);return i}
function addNote(st,[x,y]){const o={t:'text',x:Math.min(x,.9),y:Math.max(0,y-.012),s:''};st.ink.push(o);noteEl(st,o).focus()}

/* ---------- exercises ---------- */
// EX = the exercises on screen. e.b is the text of the exercise as HTML; <i data-s="3"></i> in it is the place of item 3.
let EX=[];
const setEx=(l,k)=>{EX=(k==='wb'?l.ex:l.lx||l.cx||[]).map((e,i)=>({...e,key:k==='wb'?`ans:${l.id}:${i}`:`lx:${e.p}:${e.k}`}))};
const ak=i=>EX[i].key, kind=(e,it)=>it.k||e.t;
const val=i=>S.get(ak(i))||{v:{},done:false};
function wb(l){const g=new Map();EX.forEach((e,i)=>{if(!g.has(e.p))g.set(e.p,[]);g.get(e.p).push(i)});
  return [...g].map(([p,a])=>pageBlock('wb-'+String(p+1).padStart(3,'0'),a)).join('')}
const free=k=>['open','short','poll'].includes(k);
const uid=(i,j)=>ak(i).replace(/\W/g,'_')+'_'+j;
function control(i,j,inl){const e=EX[i],it=e.i[j],k=kind(e,it),v=val(i).v[j]??'',id=uid(i,j),lab=esc(it.l||`${e.n} ${j+1}`);
  if(k==='pick'||k==='num'||k==='poll')return `<span class="op ${inl&&k!=='num'?'inl':''}" role="group" aria-label="${lab}">${(it.o||e.o).map(o=>`<button data-c="${j}" data-v="${esc(o)}" aria-pressed="${[].concat(v).includes(o)}">${esc(o)}</button>`).join(inl&&k!=='num'&&!it.nos?'<span class="sl">/</span>':'')}</span>`;
  if(k==='write'||k==='exact'||k==='open')return `<textarea id="${id}" data-j="${j}" lang="en" aria-label="${lab}" rows="${it.r||(inl&&k!=='open'?1:2)}" style="min-height:${(1.55*(it.r||(inl&&k!=='open'?1:2))+1).toFixed(1)}em" autocapitalize="sentences" ${k==='exact'?'spellcheck="false"':''}>${esc(v)}</textarea>`;
  const w=Math.max(6,Math.min(26,...[(it.a||[]).reduce((m,x)=>Math.max(m,x.length),0)+3||12]));
  return `<input id="${id}" data-j="${j}" lang="en" aria-label="${lab}" value="${esc(v)}" ${inl?`style="width:${k==='short'?14:w}ch"`:''} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">`}
function paint(i){const e=EX[i],b=document.querySelector(`[data-x="${i}"]`),s=val(i),gr=e.i.some(it=>!free(kind(e,it)));
  const slot=j=>{const it=e.i[j],k=kind(e,it),big=k==='write'||k==='exact'||k==='open';return `<span class="it ${big?'blk':k==='pick'||k==='poll'||k==='num'?'sl-it':'sl-it g'}" data-it="${j}">${nr(it)&&k!=='pick'?nr(it):''}${control(i,j,true)}${nr(it)&&k==='pick'?nr(it):''}<span class="fb"></span></span>`};
  const nr=it=>/^\d+$/.test(it.l||'')&&!it.h?`<sup>${it.l}</sup>`:'';
  const body=e.b&&e.b.replace(/<i data-s="(\d+)"><\/i>/g,(_,j)=>slot(+j));
  const long=['write','exact','open','pick','num'].includes(e.t),rest=e.i.map((it,j)=>j).filter(j=>!e.b||!e.b.includes(`data-s="${j}"`));
  const num=/^\d+$/.test(e.n);
  let h=(e.s?`<h4 class="sect" lang="en">${e.s}</h4>`:'')+(e.n||e.h||e.au?`<header class="exh">${e.n?`<b class="${num?'nb':'tag'}">${esc(e.n)}</b>`:''}<div>${e.h?`<h3 lang="en">${e.h}</h3>`:''}${e.q?`<p class="${e.h?'vi':'q'}">${esc(e.q)}</p>`:''}</div>${e.au?`<button class="hear" data-clip="${e.au}" data-l="Bài ${esc(e.n)}">${tri}<span>Nghe</span></button>`:''}</header>`:'');
  if(e.bank)h+=`<div class="bank" aria-label="Khung từ">${e.bank.map(w=>`<button data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
  if(body)h+=`<div class="body" lang="en">${body}</div>`;
  if(rest.length)h+=`<div class="items ${long?'wide':''}">`+rest.map(j=>`<div class="it" data-it="${j}">${['pick','num'].includes(kind(e,e.i[j]))?`<span class="lb">${esc(e.i[j].l||'')}</span>`:`<label class="lb" for="${uid(i,j)}">${esc(e.i[j].l||'')}</label>`}${control(i,j)}<span class="fb"></span></div>`).join('')+'</div>';
  if(gr)h+=`<div class="row"><button class="main" data-chk="${i}">Kiểm tra</button><button data-show="${i}" ${s.done?'':'hidden'}>Xem đáp án</button><button data-redo="${i}" ${s.done?'':'hidden'}>Làm lại</button><span class="score" role="status"></span></div>`;
  b.innerHTML=h;if(b.dataset.pic)crops(b);b.dataset.pic=1;if(e.bank)used(i);if(s.done)mark(i,!!s.shown)}
// pictures inside an exercise: one pack per book page, opened when the page comes near
const pics={};
function crops(root=document){const im=[...root.querySelectorAll('.crop[data-k]:not([src])')];[...new Set(im.map(c=>c.dataset.k.split('/')[0]))].forEach(async n=>{
  try{const u=await(pics[n]||=open_(`pic/${n}.enc?v=${D.pic[n]}`).then(b=>{const h=new DataView(b).getUint32(0);let o=4+h;return JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,h))).map(l=>URL.createObjectURL(new Blob([b.slice(o,o+=l)],{type:'image/webp'})))}));
    im.forEach(c=>{const[p,k]=c.dataset.k.split('/');if(p===n)c.src=u[k]})}catch(e){delete pics[n];if(im.some(c=>c.isConnected))setTimeout(()=>crops(root),5000)}})}
function good(e,it,v){const k=kind(e,it);if(k==='pick'){const a=[].concat(v||[]);return a.length===it.a.length&&it.a.every(x=>a.includes(x))}
  if(k==='num')return v===it.a[0];if(k==='exact')return strict(v)===strict(it.a[0]);return it.a.some(a=>norm(a)===norm(v))}
function mark(i,show){const e=EX[i],b=document.querySelector(`[data-x="${i}"]`),s=val(i);let ok=0,n=0,wr=0;
  e.i.forEach((it,j)=>{const k=kind(e,it);if(free(k))return;n++;if(k==='write')wr++;
    const r=b.querySelector(`[data-it="${j}"]`),f=r.querySelector('.fb'),v=s.v[j],emp=!v||!v.length,g=!emp&&good(e,it,v);r.classList.remove('ok','no');f.textContent='';if(g)ok++;
    if(g){r.classList.add('ok');f.innerHTML='<span aria-label="Đúng">✓</span>'}
    else if(k==='write'&&!emp&&(show||s.done)){f.innerHTML=`<span class="sample">Câu mẫu: <span lang="en">${esc(it.a[0])}</span> So sánh với câu của em. Câu khác vẫn có thể đúng.</span>`}
    else{r.classList.add('no');f.innerHTML=show?`<b lang="en">${esc(k==='pick'?it.a.join(' + '):it.a[0])}</b>`:`<span aria-label="${emp?'Chưa làm':'Chưa đúng'}">${emp?'?':'✗'}</span>`}});
  const o=b.querySelector('.score');if(o)o.textContent=wr===n?`Khớp câu mẫu ${ok}/${n}`:`Đúng ${ok}/${n}`}
function put(i,j,v){const s=structuredClone(val(i));s.v[j]=v;s.done=false;s.shown=false;S.set(ak(i),s);const r=document.querySelector(`[data-x="${i}"] [data-it="${j}"]`);r.classList.remove('ok','no');r.querySelector('.fb').textContent=''}
function used(i){const e=EX[i],c={};Object.values(val(i).v).forEach(v=>{const k=norm(v);if(k)c[k]=(c[k]||0)+1});document.querySelectorAll(`[data-x="${i}"] [data-w]`).forEach(b=>{const k=norm(b.dataset.w),u=c[k]>0;if(u)c[k]--;b.classList.toggle('used',u)})}
let focusIn=null;

/* ---------- audio: one encrypted clip per listening exercise ---------- */
const au=new Audio();au.preload='auto';
const P={t:0,part:-1,pos:0,base:0,a:null,b:null,l:'',url:null,tok:0,busy:false,rep:false,
  get T(){return D.audio.t[P.t]},
  now(){return P.part<0?P.pos:P.base+au.currentTime},
  hide(){P.tok++;au.pause();P.t=0;P.part=-1;P.busy=false;pl.hidden=true;P.lit()},
  open(t,l){if(P.t===t)return P.toggle();P.unlock();au.pause();P.t=t;P.l=l;P.part=-1;P.pos=0;P.a=P.b=null;P.busy=false;pl.hidden=false;P.ui();return P.seek(0,true)},
  toggle(){window.speechSynthesis?.cancel();vo.pause();if(P.busy)return;if(P.part<0||au.paused){P.unlock();const t=P.now();return P.seek(t>P.T.d-1?0:t,true)}au.pause()},
  lit(){document.querySelectorAll('[data-clip]').forEach(b=>{const on=+b.dataset.clip===P.t;b.classList.toggle('on',on);b.classList.toggle('run',on&&!au.paused&&P.part>=0)})},
  ui(){P.drag=false;pl.innerHTML=`<div class="r"><button class="play" data-a="play">Nghe</button><button data-a="sk" data-s="-5" aria-label="Lùi 5 giây">−5s</button><button data-a="sk" data-s="5" aria-label="Tới 5 giây">+5s</button><input id="seek" type="range" min="0" max="${P.T.d}" step="0.5" aria-label="Vị trí trong bài nghe"><output id="tm"></output></div>
    <div class="r"><b>${esc(P.l)}</b><button data-a="gap" data-s="-1">Câu trước</button><button data-a="gap" data-s="1">Câu sau</button><button data-a="rep" aria-pressed="${P.rep}">Lặp cả bài</button><button data-a="ab" id="ab">Lặp đoạn</button><select id="rate" aria-label="Tốc độ">${[.7,.85,1,1.15].map(r=>`<option value="${r}" ${r===au.playbackRate?'selected':''}>${r}x</option>`).join('')}</select></div>`;P.tick()},
  tick(){const s=$('#seek');if(!s||pl.hidden)return;const t=Math.min(P.now(),P.T.d);if(!P.drag){s.value=t;$('#tm').textContent=`${time(t)} / ${time(P.T.d)}`}
    pl.querySelector('.play').textContent=P.busy?'Đang tải':au.paused?'Nghe':'Dừng';const b=$('#ab');b.textContent=P.a==null?'Lặp đoạn':P.b==null?'Chọn điểm cuối':'Thôi lặp';b.setAttribute('aria-pressed',P.a!=null);P.lit();
    if(P.b!=null&&t>=P.b&&!au.paused)P.seek(P.a,true)},
  // iPad Safari only lets an audio element play if play() was first called inside a tap, before the download
  unlock(){if(P.part<0&&!P.un){P.un=true;au.src=SILENT;au.play().catch(()=>{})}},
  // The clips are constant 64 kbit/s MP3, so a position is a byte offset. Cutting the clip there works in every browser;
  // setting currentTime on a decrypted (blob) file does not always work in Safari's engine.
  async seek(t,play=!au.paused||P.busy){t=Math.max(0,Math.min(t,P.T.d-.5));const k=P.t,tok=++P.tok;P.pos=t;P.part=-1;
    if(!play){P.busy=false;au.pause();return P.tick()}
    try{if(P.bk!==k){P.busy=true;au.pause();P.tick();const b=await open_(`audio/t${String(k).padStart(2,'0')}.enc`);if(tok!==P.tok)return;P.buf=b;P.bk=k}
      const old=P.url,rate=au.playbackRate;P.url=URL.createObjectURL(new Blob([P.buf.slice(Math.floor(t*8000))],{type:'audio/mpeg'}));
      au.src=P.url;au.playbackRate=au.defaultPlaybackRate=rate;if(old)URL.revokeObjectURL(old);P.base=t;P.part=0;P.busy=false;await au.play().catch(()=>{});P.tick()}
    catch{if(tok===P.tok){P.busy=false;P.tick();$('#tm').textContent='Chưa tải được audio'}}}};
au.ontimeupdate=()=>P.tick();au.onplay=au.onpause=()=>P.t&&P.tick();
au.onended=()=>{if(P.part<0)return;if(P.b!=null)return P.seek(P.a,true);if(P.rep)return P.seek(0,true);P.pos=0;P.part=-1;P.tick()};
// clips of a Learner's Book page: a row of buttons above the page, and one on each headphone icon
const clipsOf=n=>n.startsWith('lb')?D.audio.p[+n.slice(3)]||[]:[];
const tri='<svg viewBox="0 0 24 24" aria-hidden="true"><path class="p" d="M7 4v16l13-8z"/><path class="q" d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg>';
const clipRow=n=>{const c=clipsOf(n);return c.length?`<div class="clips"><span>Bài nghe</span>${c.map(x=>`<button data-clip="${x.t}" data-l="${esc(x.l)}">${tri}${esc(x.l)} <small>${time(D.audio.t[x.t].d)}</small></button>`).join('')}</div>`:''};
const clipPins=n=>clipsOf(n).filter(x=>x.y).map(x=>`<button class="pin" data-clip="${x.t}" data-l="${esc(x.l)}" style="top:${x.y*100}%" aria-label="Nghe ${esc(x.l)}">${tri}</button>`).join('');

/* ---------- settings, backup ---------- */
function settings(){menu.innerHTML=`<div><h2>Cài đặt</h2><p>Bài làm được lưu trên thiết bị này. Muốn chuyển sang máy khác hoặc gửi giáo viên xem, hãy lưu ra tệp rồi mở tệp đó ở máy kia.</p>${ios&&!navigator.standalone?'<p>Trên iPhone, iPad: bấm nút Chia sẻ của Safari, chọn “Thêm vào MH chính”, rồi luôn mở web từ biểu tượng đó. Nếu chỉ mở trong Safari, máy có thể tự xoá bài làm sau 7 ngày không vào web.</p>':''}<button data-a="save">Lưu bài làm ra tệp</button><label>Mở tệp bài làm (thay bài đang có trên máy này)<input type="file" id="load" accept=".json,application/json"></label><p id="mm" role="status"></p><button data-a="lock">Khoá web trên máy này</button><button class="main" data-a="close">Đóng</button></div>`;menu.showModal()}
const ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const own=k=>/^(ans|lx|pt|nt|ink|done|mk|pos|last)/.test(k);
async function backup(){const o={app:'globalenglish8',at:new Date().toISOString(),data:Object.fromEntries([...S.m].filter(([k])=>own(k)))};const a=document.createElement('a'),d=new Date(),f=new File([JSON.stringify(o)],`bai-lam-global-english-8-${d.getDate()}-${d.getMonth()+1}.json`,{type:'application/json'});
  if(ios&&navigator.canShare?.({files:[f]}))try{return await navigator.share({files:[f]})}catch(e){if(e.name==='AbortError')return}
  a.href=URL.createObjectURL(f);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4)}
async function restore(f){try{const o=JSON.parse(await f.text());if(o.app!=='globalenglish8'||typeof o.data!=='object')throw 0;[...S.m.keys()].filter(own).forEach(S.del);Object.entries(o.data).forEach(([k,v])=>own(k)&&S.set(k,v));menu.close();route()}catch{$('#mm').textContent='Tệp này không phải tệp bài làm của web.'}}

/* ---------- events ---------- */
document.addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;const d=b.dataset;
  if('go'in d)return go(d.go);if(d.say)return say(d.say);if(d.clip){vo.pause();return P.open(+d.clip,d.l)}if(d.pr)return practice(d.pr);
  if(d.o){const q=Q.deck[Q.i],ok=d.o===q[1];if(Q.lock)return;Q.lock=true;if(ok)Q.good++;document.querySelectorAll('[data-o]').forEach(x=>{if(x.dataset.o===q[1]){x.style.borderColor='var(--ok)';x.textContent+=' ✓'}else if(x===b)x.style.borderColor='var(--red)'});return setTimeout(()=>{Q.lock=false;Q.i++;ask()},ok?700:1800)}
  if(d.tool){tool=d.tool;document.querySelectorAll('[data-tool]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.tool===tool));document.querySelectorAll('.sheet').forEach(s=>s.classList.toggle('draw',tool!=='hand'));return}
  if(d.undo){const st=pages.get(d.undo);st.ink.pop();keep(st);notes(st);return draw(st)}
  if(d.w){const x=b.closest('.ex'),i=+x.dataset.x,ins=[...x.querySelectorAll('input')];let t=focusIn&&ins.includes(focusIn)&&!focusIn.value?focusIn:ins.find(n=>!n.value);if(!t)return;t.value=d.w;put(i,+t.dataset.j,d.w);used(i);focusIn=ins.slice(ins.indexOf(t)+1).find(n=>!n.value)||null;return}
  if('c'in d){const i=+b.closest('.ex').dataset.x,j=+d.c,e=EX[i],multi=kind(e,e.i[j])==='pick'&&e.i[j].a.length>1;let v=val(i).v[j];
    if(multi){v=[].concat(v||[]);v=v.includes(d.v)?v.filter(x=>x!==d.v):[...v,d.v]}else v=v===d.v?'':d.v;put(i,j,v);
    b.closest('.op').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',[].concat(v).includes(x.dataset.v)));return}
  if(d.chk){const i=+d.chk,s=structuredClone(val(i));s.done=true;S.set(ak(i),s);mark(i,!!s.shown);const x=b.closest('.ex');x.querySelector('[data-show]').hidden=x.querySelector('[data-redo]').hidden=false;return}
  if(d.show){const i=+d.show,s=structuredClone(val(i));s.done=s.shown=true;S.set(ak(i),s);return mark(i,true)}
  if(d.redo){S.del(ak(+d.redo));return paint(+d.redo)}
  switch(d.a){
    case'menu':return settings();case'close':return menu.close();case'save':return backup();
    case'lock':S.del('key');au.pause();return setTimeout(()=>location.reload(),200);
    case'next':S.set('done:'+cur.id+':'+step,1);return go(d.to);
    case'flip':Q.back=!Q.back;return ask();case'nq':Q.i++;Q.back=false;return ask();
    case'ink':{inkOn=!inkOn;document.querySelectorAll('[data-a=ink]').forEach(x=>{x.setAttribute('aria-expanded',inkOn);x.nextElementSibling.hidden=!inkOn});$(`[data-tool=${inkOn?'pen':'hand'}]`).click();return}
    case'big':{const p=b.closest('.pg');p.classList.toggle('big');b.textContent=p.classList.contains('big')?'Thu nhỏ':'Phóng to';return}
    case'retry':{const s=b.closest('.sheet');s.querySelector('.wait').textContent='Đang mở trang…';return loadPage(s)}
    case'play':return P.toggle();
    case'sk':return P.seek(P.now()+ +d.s);case'rep':P.rep=!P.rep;return b.setAttribute('aria-pressed',P.rep);
    case'gap':{const t=P.now(),g=P.T.s;return P.seek(+d.s>0?g.find(x=>x>t+.3)??t:g.findLast(x=>x<t-1.5)??0)}
    case'ab':if(P.a==null)P.a=P.now();else if(P.b==null&&P.now()>P.a+1)P.b=P.now();else P.a=P.b=null;return P.tick()}});
document.addEventListener('focusin',e=>{if(e.target.matches('.it input'))focusIn=e.target});
document.addEventListener('input',e=>{const t=e.target;if(t.dataset.save)return S.set(t.dataset.save,t.value);
  if(t.dataset.j){const i=+t.closest('.ex').dataset.x;put(i,+t.dataset.j,t.value);if(EX[i].bank)used(i)}
  if(t.id==='seek'){P.drag=true;$('#tm').textContent=time(+t.value)}});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='seek'){P.drag=false;P.seek(+t.value)}if(t.id==='rate')au.playbackRate=au.defaultPlaybackRate=+t.value;if(t.id==='load'&&t.files[0])restore(t.files[0])});
document.addEventListener('submit',e=>{e.preventDefault();
  if(e.target.dataset.f==='spell'){const q=Q.deck[Q.i],m=$('#spm'),i=$('#sp');if(Q.lock||!i.value.trim())return;const c=s=>norm(s.replace(/\(.*?\)/g,''));const ok=c(i.value)===c(q[0]);if(ok)Q.good++;Q.lock=true;m.innerHTML=ok?'Đúng':`Đáp án: <b lang="en">${esc(q[0])}</b>`;m.style.color=ok?'var(--ok)':'var(--red)';setTimeout(()=>{Q.lock=false;Q.i++;ask();$('#sp')?.focus()},ok?700:2200)}});
$('#lockForm').addEventListener('submit',async e=>{e.preventDefault();const b=$('#go'),m=$('#lockMsg');b.disabled=true;m.textContent='Đang mở…';
  try{const k=await derive($('#pw').value,LK);await loadData(k,LK.v);if($('#remember').checked)S.set('key',{k,salt:LK.salt});$('#pw').value='';m.textContent='';$('#lock').hidden=true;navigator.storage?.persist?.();route()}
  catch(x){m.textContent=x?.name==='OperationError'?'Mật khẩu chưa đúng.':'Chưa tải được bài. Kiểm tra mạng rồi thử lại.'}b.disabled=false});
addEventListener('hashchange',route);
window.caches?.open('ge8').then(async c=>{for(const r of await c.keys())if(/\/audio\/[abc]\d\.enc/.test(r.url))c.delete(r)}).catch(()=>{}); // the long recordings used before
let LK;
(async()=>{await S.open();
  try{LK=await(await fetch('lock.json',{cache:'no-cache'})).json();S.set('lk',LK)}catch{LK=S.get('lk')}
  const o=S.get('key');if(o&&LK&&o.salt===LK.salt)try{await loadData(o.k,LK.v);return route()}catch{}
  $('#lock').hidden=false;$('#pw').focus()})();
}
