import {appointments,dateKey,api} from './data.js';
const $=s=>document.querySelector(s);
let selected=new Date(),view='day',visible=[],version=0,controller,admin=false,csrf=null,detail=null;
const canCancel=a=>['CONFIRMED_BY_BUSINESS','CONFIRMED_BY_CLIENT'].includes(a.status);
const parse=s=>new Date(s+'T12:00:00');
const fmt=(d,options)=>d.toLocaleDateString('he-IL',options);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={BOOKED:'תפוס',TENTATIVE:'ממתין לאישור',CONFIRMED_BY_CLIENT:'אושר על ידי הלקוח',CONFIRMED_BY_BUSINESS:'מאושר',CONFIRMED_BY_ADMIN:'מאושר',CONFIRMED_MOVED:'הועבר',CANCELLED_BY_CLIENT:'בוטל על ידי הלקוח',CANCELLED_BY_BUSINESS:'מבוטל',CANCELLED_BY_ADMIN:'מבוטל',DENIED:'נדחה',DONE:'הושלם',TIMED_OUT:'פג תוקף',ACTIVE:'פעיל',UNKNOWN:'לא ידוע'};
const status=a=>labels[a.status]||a.status;
const color=a=>/CANCELLED|DENIED|TIMED_OUT/.test(a.status)?'#dfa79a':a.status==='TENTATIVE'?'#e3bf91':'#d0dfab';
const duration=a=>`${a.duration} דקות`;
const title=a=>a.status==='BOOKED'?'תור תפוס':a.title==='Appointment'?'תור':a.title;
function range(){const from=new Date(selected),to=new Date(selected);if(view==='week'){from.setDate(from.getDate()-from.getDay());to.setTime(from.getTime());to.setDate(to.getDate()+6);}return{from,to};}
async function render(){
  const current=++version;controller?.abort();controller=new AbortController();visible=[];
  const {from,to}=range();
  $('#day').setAttribute('aria-pressed',view==='day');$('#week').setAttribute('aria-pressed',view==='week');$('#prev').setAttribute('aria-label',view==='day'?'היום הקודם':'השבוע הקודם');$('#next').setAttribute('aria-label',view==='day'?'היום הבא':'השבוע הבא');$('#picker').value=dateKey(selected);
  $('#date-label').textContent=view==='day'?fmt(selected,{day:'numeric',month:'long',year:'numeric'}):`${fmt(from,{day:'numeric',month:'short'})} – ${fmt(to,{day:'numeric',month:'short',year:'numeric'})}`;
  $('#heading').textContent=view==='day'?fmt(selected,{weekday:'long',day:'numeric',month:'long'}):'השבוע שלך במבט אחד';$('#period-label').textContent=view==='day'?'התורים שלך להיום':'התורים שלך השבוע';
  $('#count').textContent='בטעינה…';$('#connection').textContent='● מתחברים ל־GBooking';$('#content').setAttribute('aria-busy','true');$('#content').innerHTML='<div class="empty" role="status"><div class="empty-icon">◷</div><h3>טוענים תורים…</h3><p>מקבלים את התורים שלך מ־GBooking.</p></div>';
  try{const result=await appointments.list(dateKey(from),dateKey(to),controller.signal);if(current!==version)return;visible=result;if(admin!==appointments.admin)setAdmin(appointments.admin,null);}
  catch(error){if(current!==version)return;$('#count').textContent='לא זמין';$('#connection').textContent='● החיבור אינו זמין';$('#content').setAttribute('aria-busy','false');$('#content').innerHTML=`<div class="empty" role="alert"><h3>לא ניתן לטעון את התורים</h3><p>${escape(error.message)}</p><button class="primary" data-retry>ניסיון נוסף</button></div>`;return;}
  $('#content').setAttribute('aria-busy','false');$('#connection').textContent='● נתונים עדכניים מ־GBooking';$('#count').textContent=visible.length===1?'תור אחד':`${visible.length} תורים`;$('#footer-count').textContent=view==='day'?'תצוגה יומית · לפי שעות העסק':'ראשון–שבת · לפי שעות העסק';
  if(view==='day')$('#content').innerHTML=`<div class="day-list">${visible.length?visible.map(a=>`<button class="appointment" data-id="${escape(a.id)}" style="--category:${color(a)}"><div class="time" dir="ltr">${escape(a.start)}<small>${escape(a.end)}${a.endDate!==a.date?' ביום הבא':''}</small></div><div class="details"><h3>${escape(title(a))}</h3><div class="meta"><span>◷ &nbsp;${duration(a)}</span>${a.client?`<span>${escape(a.client)}</span>`:''}${a.worker?`<span>⌖ &nbsp;${escape(a.worker)}</span>`:''}</div></div><span class="tag">${escape(status(a))}</span></button>`).join(''):'<div class="empty"><div class="empty-icon">☼</div><h3>קצת זמן פנוי.</h3><p>אין תורים ביום זה.</p></div>'}</div>`;
  else $('#content').innerHTML=`<div class="week-grid">${Array.from({length:7},(_,i)=>{const d=new Date(from);d.setDate(d.getDate()+i);const key=dateKey(d),items=visible.filter(a=>a.date===key);return `<div class="week-day"><button class="day-title ${key===dateKey(selected)?'selected':''}" data-date="${key}">${fmt(d,{weekday:'short'}).toUpperCase()}<strong>${d.getDate()}</strong></button>${items.length?items.map(a=>`<button class="week-event" data-id="${escape(a.id)}" style="--category:${color(a)}"><span dir="ltr">${escape(a.start)} – ${escape(a.end)}</span><strong>${escape(title(a))}</strong><small>${escape(a.client||a.worker)}</small><small>${escape(status(a))}</small></button>`).join(''):'<p class="no-events">אין תורים</p>'}</div>`;}).join('')}</div>`;
}
function showDetails(a){detail=a;$('#detail-title').textContent=title(a);
  const fields=[['תאריך',fmt(parse(a.date),{weekday:'long',day:'numeric',month:'long',year:'numeric'})],['שעה',`${a.start} – ${a.end}${a.endDate!==a.date?' ('+a.endDate+')':''} · ${duration(a)}`],['מצב',status(a)],['נותן השירות',a.worker||'—']];
  if(admin)fields.push(['לקוח',a.client||'—'],['מיקום',a.location||'—'],['מזהה תור',a.id]);
  $('#detail-fields').innerHTML=fields.map(([k,v])=>`<div><dt>${escape(k)}</dt><dd><bdi>${escape(v)}</bdi></dd></div>`).join('');$('#cancel-error').textContent='';$('#cancel-appointment').hidden=!admin||!canCancel(a);$('#cancel-appointment').disabled=false;$('#dialog').showModal();
}
function setAdmin(value,token){admin=value;csrf=token;$('#login-open').hidden=admin;$('#logout').hidden=!admin;$('#book').hidden=!admin;$('#access-label').textContent=admin?'מנהל · ניהול תורים':'יומן ציבורי';if(!admin){$('#dialog').close();$('#booking-dialog').close();$('#booking-frame').removeAttribute('src');}}
let toastTimer;function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),5000);}
async function session(){try{const state=await api('/api/session');setAdmin(state.admin,state.csrf);}catch{setAdmin(false,null);}}
$('#login-open').onclick=()=>{$('#login-error').textContent='';$('#login-dialog').showModal();};
$('#login-close').onclick=()=>$('#login-dialog').close();
$('#login-dialog').addEventListener('close',()=>{$('#login-form').elements.password.value='';});
$('#login-form').onsubmit=async e=>{e.preventDefault();$('#login-submit').disabled=true;$('#login-error').textContent='';try{const body=Object.fromEntries(new FormData(e.target));const state=await api('/api/login',{method:'POST',body});setAdmin(state.admin,state.csrf);$('#login-dialog').close();await render();}catch(e){$('#login-error').textContent=e.message;}finally{$('#login-submit').disabled=false;}};
$('#logout').onclick=async()=>{try{await api('/api/logout',{method:'POST',csrf});setAdmin(false,null);await render();}catch(e){if(e.status===401){setAdmin(false,null);await render();}else toast(e.message);}};
$('#cancel-appointment').onclick=async()=>{if(!admin||!detail||!canCancel(detail))return;const a=detail;if(!confirm(`לבטל את התור "${title(a)}" בתאריך ${fmt(parse(a.date),{day:'numeric',month:'numeric',year:'numeric'})} בשעה ${a.start}? השעה תתפנה להזמנה חדשה, וייתכן שתישלח הודעה ללקוח דרך GBooking.`))return;$('#cancel-appointment').disabled=true;$('#cancel-error').textContent='';try{await api('/api/appointments/cancel',{method:'POST',csrf,body:{id:a.id,date:a.date}});$('#dialog').close();toast('התור בוטל');await render();}catch(e){$('#cancel-error').textContent=e.message;if(e.status===401){setAdmin(false,null);await render();toast('תוקף החיבור פג. יש להיכנס שוב.');}}finally{$('#cancel-appointment').disabled=false;}};
$('#book').onclick=async()=>{try{const data=await api('/api/booking-widget');$('#booking-frame').src=data.url;$('#booking-link').href=data.url;$('#booking-dialog').showModal();}catch(e){toast(e.message);if(e.status===401){setAdmin(false,null);await render();}}};
$('#booking-close').onclick=()=>$('#booking-dialog').close();
$('#booking-dialog').addEventListener('close',()=>{$('#booking-frame').removeAttribute('src');render();});
$('#refresh').onclick=render;$('#close').onclick=()=>$('#dialog').close();
for(const mode of ['day','week'])$('#'+mode).onclick=()=>{view=mode;render();};
for(const [id,n]of [['prev',-1],['next',1]])$('#'+id).onclick=()=>{selected.setDate(selected.getDate()+n*(view==='week'?7:1));render();};
$('#today').onclick=()=>{selected=new Date();render();};$('#picker').onchange=e=>{if(e.target.value){selected=parse(e.target.value);render();}};
$('#content').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-retry'))render();else if(b.dataset.id){const a=visible.find(a=>a.id===b.dataset.id);if(a)showDetails(a);}else if(b.dataset.date){selected=parse(b.dataset.date);view='day';render();}};
session().then(render);
