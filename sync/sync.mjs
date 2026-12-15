// 把「生活操练点名」网站的勾选，同步到召会生活人数统计（chlife-stat.org）
// 做法：用无窗口浏览器登入，像人一样在点名页上逐格点选。不使用对方的后台接口。
// 平常由 GitHub Actions 每晚自动执行（.github/workflows/chlife-sync.yml），不需要开电脑。
//
// 用法：node sync.mjs [--last] [--week=2026-11-09] [--limit=1] [--yes] [--dry] [--headed]
//   --last   上一周        --week  指定那一周（任一天都可以）
//   --yes    不询问直接改  --dry   只比对、列出要改的格子，不改任何东西
// 「这一周」从星期二开始算；星期一仍算上一周（和点名网站一致）
//
// 需要的环境变量：CHLIFE_ACCOUNT、CHLIFE_PASSWORD（统计系统账号密码）
// 可选：CHLIFE_DISTRICT（默认 14 = Malaysia）、CHLIFE_CHURCH（默认 1332）、
//       STATE_FILE（记录档位置）、BROWSER_CHANNEL（本机测试可设 msedge）、MAX_CHANGES（默认 300）
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_CONFIG = path.join(HERE, '..', 'config.js');
const LV3 = '9468';
const DISTRICT = process.env.CHLIFE_DISTRICT || '14';
const CHURCH = process.env.CHLIFE_CHURCH || '1332';
const STATE_FILE = process.env.STATE_FILE || path.join(HERE, 'synced.json');
const MAX_CHANGES = Number(process.env.MAX_CHANGES || 300);

// 我们的项目 → 统计系统的点名项目（编号与栏位名称）
// 「晚兴」(wx) 只记在我们系统，统计系统没有这一项，所以故意不放在这里、不会同步
const MEETINGS = {
  zr:   { id: '37',   chip: '主日',         ours: '主日' },
  sy:   { id: '1370', chip: '申言',         ours: '申言' },
  xp:   { id: '39',   chip: '小排',         ours: '小排' },
  cx:   { id: '2026', chip: '晨兴',         ours: '晨兴' },
  smdj: { id: '2992', chip: '生命读经',     ours: '生命读经' },
  dj:   { id: '1349', chip: '讀經',         ours: '读经' },
  slsb: { id: '1374', chip: '屬靈書報',     ours: '属灵书报' },
  smgz: { id: '2946', chip: '生命讀經共追', ours: '生命读经共追' },
  cq:   { id: '2091', chip: '成全聚會',     ours: '成全聚会' },
  dg:   { id: '40',   chip: '祷告',         ours: '祷告聚会' },
  tf:   { id: '2312', chip: '家聚会出访',   ours: '探访' },
};

/* ---------- 小工具 ---------- */
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LOG_DIR = path.join(HERE, 'logs');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const log = [];
let browser = null, page = null;
function say(s = '') { console.log(s); log.push(s); }
function saveLog() {
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.writeFileSync(path.join(LOG_DIR, stamp + '.txt'), log.join('\n'), 'utf8'); } catch {}
}
async function finish(code, msg) {
  if (msg) say((code ? '\n✗ ' : '\n') + msg);
  if (code && page) { try { fs.mkdirSync(LOG_DIR, { recursive: true }); await page.screenshot({ path: path.join(LOG_DIR, stamp + '.png'), fullPage: true }); } catch {} }
  saveLog();
  if (browser) await browser.close().catch(() => {});
  process.exit(code);
}
const die = msg => finish(1, msg);
const js = code => page.evaluate(code);
function monday(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function isoWeek(d) { // 周一为一周开始的 ISO 周次
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear();
  return { year: y, week: Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7) };
}

/* ---------- 1. 读我们这边的点名 ---------- */
const cfgText = fs.readFileSync(SITE_CONFIG, 'utf8');
const SB_URL = (cfgText.match(/SUPABASE_URL:\s*"([^"]+)"/) || [])[1];
const SB_KEY = (cfgText.match(/SUPABASE_ANON_KEY:\s*"([^"]+)"/) || [])[1];
if (!SB_URL || !SB_KEY) await die('读不到 config.js 里的资料库设定。');

// 和点名网站一致：星期一整天仍算上一周
let mon = monday(new Date(Date.now() - 864e5));
if (args.last) mon.setDate(mon.getDate() - 7);
if (typeof args.week === 'string') { const [y, m, d] = args.week.split('-').map(Number); mon = monday(new Date(y, m - 1, d)); }
const sun = new Date(mon); sun.setDate(sun.getDate() + 6);
const { year, week } = isoWeek(mon);
const limit = args.limit ? Number(args.limit) : Infinity;

say(`同步周次：${ymd(mon)} 至 ${ymd(sun)}（统计系统 ${year} 年第 ${week} 周）${args.dry ? '【试跑，不会改动】' : ''}`);
async function sb(q) {
  const r = await fetch(`${SB_URL}/rest/v1/${q}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
  if (!r.ok) await die(`读取点名资料失败（${r.status}）。请检查网络。`); return r.json();
}
const groups = await sb('groups?select=id,name,sort,members&order=sort');
const marks = await sb(`marks?select=member_id,item&week_id=eq.${ymd(mon)}&limit=5000`);
const has = new Set(marks.map(m => m.member_id + '|' + m.item));

const people = []; const unlinked = [];
for (const g of groups) for (const m of g.members || []) {
  if (m.chlife_id) people.push({ ...m, group: g.name }); else unlinked.push(`${m.name}（${g.name}）`);
}
const want = new Map(); // "chlifeId|meetingId" -> true/false
for (const p of people) for (const [k, mt] of Object.entries(MEETINGS)) want.set(p.chlife_id + '|' + mt.id, has.has(p.id + '|' + k));
say(`我们这边：${people.length} 位已对应，共 ${marks.length} 个勾选。`);
if (unlinked.length) say(`未对应到统计系统（不会同步）：${unlinked.join('、')}`);

/* ---------- 2. 登入统计系统 ---------- */
// 记下「这个工具勾上的格子」。取消时只取消这些，别人直接在统计系统点的记录一律不动。
let owned = {}; try { owned = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {}
owned._device ||= crypto.randomUUID(); // 固定的设备代号，让统计系统认得是同一台
const saveOwned = () => { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(owned, null, 1), 'utf8'); };
saveOwned();

const ACCOUNT = process.env.CHLIFE_ACCOUNT, PASSWORD = process.env.CHLIFE_PASSWORD;
if (!ACCOUNT || !PASSWORD) await die('没有设定统计系统的账号密码（CHLIFE_ACCOUNT / CHLIFE_PASSWORD）。');

say('\n正在打开浏览器…');
browser = await chromium.launch({ headless: !args.headed, channel: process.env.BROWSER_CHANNEL || undefined });
const context = await browser.newContext({ locale: 'zh-CN', timezoneId: process.env.TZ || 'Asia/Kuala_Lumpur', viewport: { width: 2560, height: 1200 } });
await context.addInitScript(([d, c, dev]) => {
  try {
    const set = (k, v) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); };
    set('cl_language', 'zh-CN'); set('cl_district_id', d); set('cl_church_id', c); set('device_token', dev); set('cl_ga_consent', 'denied');
  } catch {}
}, [DISTRICT, CHURCH, owned._device]);
page = await context.newPage();
page.setDefaultTimeout(30000);
const url = `https://www.chlife-stat.org/attendance?lv3=${LV3}&y=${year}&w=${week}`;
await page.goto(url);

const rowsCount = async () => (await js(`document.querySelectorAll('td[data-member]').length`)) || 0;
let waited = 0, loggedIn = false;
while ((await rowsCount()) === 0) {
  if (!loggedIn && await page.locator('#password').isVisible().catch(() => false)) {
    say('登入统计系统…');
    await page.fill('#account', ACCOUNT);
    await page.fill('#password', PASSWORD);
    await page.click('button[type=submit]');
    loggedIn = true;
    // 等登入完成：离开登入页，或出现错误讯息
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      if (!page.url().includes('/login')) break;
      const err = await js(`(document.querySelector('.ant-message-error, .ant-alert-error')||{}).innerText||''`);
      if (err) await die(`登入失败：${err.trim()}`);
    }
    if (page.url().includes('/login')) {
      const body = await js(`document.body.innerText`);
      if (/验证码|驗證碼|两步|兩步|captcha/i.test(body)) await die('统计系统要求验证码／两步验证，云端无法自动登入。请联络 Claude。');
      await die('登入后没有进入系统（可能账号密码错误）。');
    }
    await page.goto(url);
  }
  if (waited > 60000) await die('点名页面载入失败。');
  await sleep(1500); waited += 1500;
}

// 关掉会挡住画面的提示（不改资料）
await js(`(()=>{for(const t of ['不同意','关闭提醒']){const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===t); if(b) b.click();} return 1})()`);
await sleep(500);

// 确认周次正确
if (!(await js(`document.body.innerText.includes('第 ${week} 周')`))) await die(`统计系统显示的不是第 ${week} 周，为了安全已停止。`);

// 确认每个项目都有显示成栏位（只改画面显示）
for (const mt of Object.values(MEETINGS)) {
  if (await js(`!!document.querySelector('td[data-meeting="${mt.id}"]')`)) continue;
  const clickChip = () => js(`(()=>{const el=[...document.querySelectorAll('button,div,span')].find(e=>e.childElementCount<=2&&e.innerText&&e.innerText.trim()==='${mt.chip}'&&e.closest('[class*=cursor-pointer],button')); if(el){el.click(); return 1} return 0})()`);
  if (!(await clickChip())) {
    // 栏位按钮太多时，部分会收进「更多 N」里，先展开再找
    await js(`(()=>{const b=[...document.querySelectorAll('button,span,div')].find(e=>e.childElementCount<=2&&/^更多\\s*\\d+$/.test((e.innerText||'').trim())); if(b){b.click(); return 1} return 0})()`);
    await sleep(800);
    await clickChip();
    await page.keyboard.press('Escape').catch(() => {});
  }
  await sleep(1200);
  if (!(await js(`!!document.querySelector('td[data-meeting="${mt.id}"]')`))) await die(`统计系统找不到「${mt.chip}」这个栏位，为了安全已停止。`);
}
// 一页显示全部人
await js(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='500'); if(b) b.click(); return 1})()`);
await sleep(2000);

/* ---------- 3. 比对 ---------- */
const mine = new Set(owned[ymd(mon)] || []);
const saveMine = () => { owned[ymd(mon)] = [...mine]; saveOwned(); };
const state = await js(`Object.fromEntries([...document.querySelectorAll('td[data-member][data-meeting]')].map(td=>[td.dataset.member+'|'+td.dataset.meeting, !!td.querySelector('.ant-checkbox-checked')]))`);
const meetingName = Object.fromEntries(Object.values(MEETINGS).map(m => [m.id, m.chip]));
const changes = []; const missing = new Set();
for (const [key, val] of want) {
  if (!(key in state)) { missing.add(key.split('|')[0]); continue; }
  if (!val && state[key] && !mine.has(key)) continue; // 不是我们勾的，不取消
  if (state[key] !== val) { const [cid, mid] = key.split('|'); const p = people.find(x => x.chlife_id === cid); changes.push({ cid, mid, val, who: p.chlife_name || p.name, what: meetingName[mid] }); }
}
if (missing.size) say(`统计系统这一页找不到：${people.filter(p => missing.has(p.chlife_id)).map(p => p.name).join('、')}（会跳过）`);

if (!changes.length) await finish(0, '✓ 两边已经一致，不需要改动。');
const todo = changes.slice(0, limit);
say(`\n需要改动 ${changes.length} 格${todo.length < changes.length ? `（这次只做前 ${todo.length} 格）` : ''}：`);
const byWho = {};
for (const c of todo) (byWho[c.who] ||= []).push((c.val ? '＋' : '－') + c.what);
for (const [w, l] of Object.entries(byWho)) say(`  ${w}：${l.join('  ')}`);
say('  （＋ = 勾上，－ = 取消）');

if (args.dry) await finish(0, '试跑结束，没有改动任何东西。');
if (todo.length > MAX_CHANGES) await die(`一次要改 ${todo.length} 格，超过上限 ${MAX_CHANGES}，为了安全已停止。请人工确认后再执行。`);
if (!args.yes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question('\n确认要在统计系统做以上改动吗？输入 Y 后按 Enter：')).trim().toUpperCase(); rl.close();
  if (a !== 'Y') await finish(0, '已取消，没有改动任何东西。');
}

/* ---------- 4. 逐格点选 ---------- */
let done = 0;
for (const c of todo) {
  const sel = `td[data-member="${c.cid}"][data-meeting="${c.mid}"]`;
  await page.locator(sel).scrollIntoViewIfNeeded().catch(() => {});
  await page.locator(sel).click();
  let ok = false;
  for (let i = 0; i < 16; i++) { await sleep(250); if ((await js(`!!document.querySelector('${sel} .ant-checkbox-checked')`)) === c.val) { ok = true; break; } }
  if (!ok) await die(`「${c.who} - ${c.what}」点了之后没有变化，已停止。已完成 ${done} 格。`);
  const key = c.cid + '|' + c.mid; c.val ? mine.add(key) : mine.delete(key); saveMine();
  done++; say(`  ✓ ${c.who} ${c.val ? '勾上' : '取消'} ${c.what}`);
  await sleep(400);
}
await finish(0, `✓ 完成，共改动 ${done} 格。`);
