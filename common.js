// 两个页面共用：操练项目、日期、资料库连线、小工具
const ITEMS=[
  {k:'zr',t:'主日'},{k:'sy',t:'申言'},{k:'xp',t:'小排'},{k:'cx',t:'晨兴'},{k:'wx',t:'晚兴'},{k:'smdj',t:'生命读经'},{k:'dj',t:'读经'},
  {k:'slsb',t:'属灵书报'},{k:'smgz',t:'生命读经共追'},{k:'cq',t:'成全聚会'},{k:'dg',t:'祷告聚会'},{k:'tf',t:'探访'}
];
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ok-ink)"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const $=s=>document.querySelector(s);

// 一周 = 周一到周日（周日是最后一天）
// 但「当前周」晚一天切换：星期一整天仍算上一周，方便周日忘记点名的人在星期一补点
function currentWeek(){return weekStart(new Date(Date.now()-864e5))}
function weekStart(d){const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x}
function addWeeks(d,n){const x=new Date(d);x.setDate(x.getDate()+n*7);return x}
function wid(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function dm(d){return d.getDate()+'/'+(d.getMonth()+1)}
function rangeLabel(d){const e=addWeeks(d,1);e.setDate(e.getDate()-1);return `${dm(d)} – ${dm(e)}/${e.getFullYear()}`}
function isThisWeek(d){return wid(currentWeek())===wid(d)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function initial(name){return [...String(name||'?')][0]}

function store(k,v){try{v===undefined?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(_){}}
function load(k){try{return JSON.parse(localStorage.getItem(k))}catch(_){return null}}

let _toastT=null;
function toast(msg){const t=$('#toast');if(!t)return;t.textContent=msg;t.hidden=false;clearTimeout(_toastT);_toastT=setTimeout(()=>t.hidden=true,2600)}
async function copyText(t){
  try{await navigator.clipboard.writeText(t);toast('已复制，可以贴到群组')}
  catch(_){const ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();
    try{document.execCommand('copy');toast('已复制，可以贴到群组')}catch(__){toast('无法复制，请手动选取')}ta.remove()}
}

function makeClient(){
  const c=window.CONFIG||{};
  if(!window.supabase||!c.SUPABASE_URL||!c.SUPABASE_ANON_KEY||/[^\x20-\x7e]/.test(c.SUPABASE_ANON_KEY))return null;
  return window.supabase.createClient(c.SUPABASE_URL,c.SUPABASE_ANON_KEY);
}
// Supabase 每次最多回传 1000 行，这里自动分页
async function fetchAll(build){
  let out=[],from=0;const step=1000;
  for(;;){const {data,error}=await build().range(from,from+step-1);if(error)throw error;out=out.concat(data);if(data.length<step)break;from+=step}
  return out;
}

// 勾选 / 取消、备注：两个页面都用
async function setMark(sb,week,mid,k,val){
  const w=wid(week);
  const {error}=val
    ?await sb.from('marks').upsert({week_id:w,member_id:mid,item:k},{onConflict:'week_id,member_id,item',ignoreDuplicates:true})
    :await sb.from('marks').delete().match({week_id:w,member_id:mid,item:k});
  return error;
}
async function setNote(sb,week,mid,text){
  const w=wid(week);
  const {error}=text
    ?await sb.from('notes').upsert({week_id:w,member_id:mid,text,updated_at:new Date().toISOString()},{onConflict:'week_id,member_id'})
    :await sb.from('notes').delete().match({week_id:w,member_id:mid});
  return error;
}
async function loadWeekData(sb,week){
  const w=wid(week);
  const [m,n]=await Promise.all([
    fetchAll(()=>sb.from('marks').select('member_id,item').eq('week_id',w)),
    sb.from('notes').select('member_id,text').eq('week_id',w)
  ]);
  if(n.error)throw n.error;
  const notes={};n.data.forEach(r=>notes[r.member_id]=r.text);
  return {marks:new Set(m.map(r=>r.member_id+'|'+r.item)),notes};
}

// 组员资料：新增 / 修改（资料库里会同时留下通知给管理员）
async function addMember(sb,gid,f,by){
  const {data,error}=await sb.rpc('add_member',{p_gid:gid,p_name:f.name,p_phone:f.phone||'',p_note:f.note||'',p_by:by||'leader'});
  return {data,error};
}
async function updateMember(sb,gid,mid,f,by){
  const {data,error}=await sb.rpc('update_member',{p_gid:gid,p_mid:mid,p_name:f.name,p_phone:f.phone||'',p_note:f.note||'',p_by:by||'leader'});
  return {data,error};
}
function errText(e){const m=e&&e.message||'';return /[\u4e00-\u9fff]/.test(m)?m:'没保存成功，请检查网络后再试一次'}
function timeAgo(iso){
  const s=(Date.now()-new Date(iso).getTime())/1000;
  if(s<60)return '刚刚';if(s<3600)return Math.floor(s/60)+' 分钟前';if(s<86400)return Math.floor(s/3600)+' 小时前';
  if(s<86400*7)return Math.floor(s/86400)+' 天前';const d=new Date(iso);return `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`;
}
// 组员资料表单（组长页、管理员页共用）
function memberFormHTML(f,title,saveAct){
  return `<form class="mform" data-form="${saveAct}">
    <h3>${title}</h3>
    <label for="mf-name">姓名 <span class="req">*</span></label>
    <input class="field" id="mf-name" name="name" maxlength="40" required value="${esc(f.name||'')}" placeholder="例如：王小明">
    <label for="mf-phone">电话</label>
    <input class="field" id="mf-phone" name="phone" maxlength="30" inputmode="tel" value="${esc(f.phone||'')}" placeholder="选填">
    <label for="mf-note">备注</label>
    <input class="field" id="mf-note" name="note" maxlength="200" value="${esc(f.note||'')}" placeholder="选填，例如：新朋友、大学生">
    <div class="ebar"><button class="btn primary" type="submit">保存</button><button class="btn" type="button" data-act="formCancel">取消</button></div>
  </form>`;
}
function readForm(form){const d=new FormData(form);return {name:String(d.get('name')||'').trim(),phone:String(d.get('phone')||'').trim(),note:String(d.get('note')||'').trim()}}

// 网站有新版本时自动刷新，避免组长一直用旧页面（每次上线都要同时改这里和 version.txt）
const APP_VERSION='2026-12-15.1';
function watchVersion(isBusy){
  const check=async()=>{
    try{const r=await fetch('version.txt?t='+Date.now(),{cache:'no-store'});if(!r.ok)return;
      const v=(await r.text()).trim();if(v&&v!==APP_VERSION&&!isBusy())location.reload()}catch(_){}
  };
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});
  setInterval(check,5*60*1000);
}
const typing=()=>{const a=document.activeElement;return !!a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA')};
