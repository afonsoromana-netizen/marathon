const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
let setDoc = null;
import { FIREBASE_CONFIG } from './config.js?v=5';
import { SEED } from './seed.js?v=5';

const QUESTION = 'Estás a pensar no mesmo, não estás? Quem disse?';
const ITER = 250000;
const RACE = '2027-05-08';
const T = {
  P:['Easy run (pre-plan)','6:00–6:30','under 149',1], E:['Easy run','6:00–6:30','under 149',1], X:['Easy run (extra)','6:00–6:30','under 149',1],
  L:['Long run','6:00–6:30','under 149',1], M:['Long run with marathon-pace part','easy + MP 5:15–5:25','under 149 · MP 155–164',1],
  S:['Steady run','easy + steady 5:00–5:10','under 149 · steady 160–170',1], V:['Recovery run','6:40 or slower','under 139',1],
  K:['CrossFit strength'], T:['CrossFit strength / technique'], C:['CrossFit conditioning'], F:['CrossFit class or mobility'],
  B:['Rest / mobility'], R:['Rest'], Z:['RACE – ING Marathon','5:15–5:25','155–164',1]
};
const isCfT = t => 'KTCF'.includes(t);
// CrossFit session targets per plan type: time (min), calories (kcal), average heart rate (bpm).
const CF_TGT = {K: {min: [45, 60], kcal: [350, 500], hr: [115, 135]}, T: {min: [45, 60], kcal: [300, 450], hr: [110, 130]},
  C: {min: [45, 60], kcal: [500, 700], hr: [140, 160]}, F: {min: [30, 60], kcal: [250, 450], hr: [110, 140]}};
const rng = a => a[0] + '–' + a[1];
const cfTarget = t => CF_TGT[t] ? rng(CF_TGT[t].min) + ' min · ' + rng(CF_TGT[t].kcal) + ' kcal · avg HR ' + rng(CF_TGT[t].hr) : '';
const mid = a => (a[0] + a[1]) / 2;
const pbar = (v, of, cls) => `<div class="pbar${cls ? ' ' + cls : ''}"><i style="width:${of ? Math.max(v ? 2 : 0, Math.min(100, v / of * 100)) : 0}%"></i></div>`;
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const at = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = at(s); return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const fmt = (s, o) => at(s).toLocaleDateString('en-GB', o || {weekday: 'short', day: 'numeric', month: 'short'});
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sec = t => { const p = String(t || '').split(':').map(Number); if (p.length < 2 || p.some(x => !Number.isFinite(x))) return null; return p.reduce((a, x) => a * 60 + x, 0); };
const paceOf = (km, t) => { const v = sec(t); if (!km || !v) return ''; const p = Math.round(v / km); return Math.floor(p / 60) + ':' + String(p % 60).padStart(2, '0'); };
const r1 = x => Math.round(x * 10) / 10;
const hm = s => { if (!s) return '0 min'; const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? h + 'h' + String(m).padStart(2, '0') : m + ' min'; };
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
const TIME_RE = /^(\d{1,2}:)?\d{1,2}:\d{2}$/;

let VAULT = SEED, FS = null, REF = null, QREF = null, QUEUE = [], MERGING = false, MERGED = new Set(), ONLINE = false, CONN_ERR = '';
let SHEET = false, FORM_KIND = 'run', HRK = 'all', LOGK = 'all';
let KEY = null, DATA = null, WHO = 'afonso', FORM_WHO = 'afonso', EFFORT = null, TAB = 'today';
try { TAB = localStorage.getItem('mx-tab') || 'today'; } catch (e) {}
try { HRK = localStorage.getItem('mx-hrk') || 'all'; LOGK = localStorage.getItem('mx-logk') || 'all'; } catch (e) {}
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['compare', 'Compare'], ['hr', 'Heart rate'], ['runs', 'Log']];
try { WHO = localStorage.getItem('mx-who') || 'afonso'; } catch (e) {}

async function deriveKey(answer) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(answer)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt: unb64(VAULT.salt), iterations: ITER, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function decrypt(key) {
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(VAULT.iv)}, key, unb64(VAULT.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function encrypt(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, new TextEncoder().encode(JSON.stringify(data))));
  return {v: 1, salt: VAULT.salt, iv: b64(iv), ct: b64(ct)};
}
// ---------- Plan ----------
function buildPlan(p) {
  const rows = p.pre.map(([date, t, km]) => ({date, t, km, week: 'W0'}));
  let d = p.start;
  p.seq.split('|').forEach((w, wi) => w.split(' ').forEach(tok => {
    rows.push({date: d, t: tok[0], km: tok.length > 1 ? Number(tok.slice(1)) : null, week: 'W' + (wi + 1)});
    d = add(d, 1);
  }));
  for (const r of rows) r.how = (p.how && p.how[r.date]) || '';
  return rows;
}
// Workouts: runs have no kind (or kind 'run'); CrossFit sessions have kind 'cf'.
const kindOf = r => r && r.kind === 'cf' ? 'cf' : 'run';
const keyOf = r => (r.runner || 'afonso') + '|' + r.date + (kindOf(r) === 'cf' ? '|cf' : '');
const mine = (who, k) => (DATA.runs || []).filter(r => (r.runner || 'afonso') === who && kindOf(r) === k);
const runsOf = who => mine(who, 'run');
const cfOf = who => mine(who, 'cf');
const mapBy = list => { const m = new Map(); for (const r of list) { if (!m.has(r.date)) m.set(r.date, []); m.get(r.date).push(r); } return m; };
const name = who => who === 'tiago' ? 'Tiago' : who === 'both' ? 'Afonso & Tiago' : 'Afonso';
const isGarmin = u => /^https:\/\/connect\.garmin\.com\//.test(u || '');

// ---------- Gate ----------
function gate(msg) {
  $('#root').className = '';
  $('#root').innerHTML = `<main class="gate"><div class="gbox">
    <p class="kick">ING Night Marathon Luxembourg <span class="kd">8 May 2027</span></p>
    <h1>Afonso &amp; Tiago</h1>
    <form id="gform"><label for="ans">${esc(QUESTION)}</label>
    <input id="ans" name="ans" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
    <label class="chk"><input type="checkbox" id="remember"> Remember on this device</label>
    <button type="submit">Open</button>
    <p class="err" id="gerr" ${msg ? '' : 'hidden'}>${esc(msg || '')}</p></form><p class="conn">${ONLINE ? '● Connected to shared data' : '○ Offline – ' + esc(CONN_ERR || 'not connected')}</p></div></main>`;
  $('#gform').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#gform button'); btn.disabled = true; btn.textContent = 'Opening…';
    try {
      const k = await deriveKey($('#ans').value);
      DATA = await decrypt(k); KEY = k;
      try { sessionStorage.setItem('mx-ans', norm($('#ans').value)); } catch (e) {}
      if ($('#remember').checked) try { localStorage.setItem('mx-ans', norm($('#ans').value)); } catch (e) {}
      render();
    } catch (err) { btn.disabled = false; btn.textContent = 'Open'; const g = $('#gerr'); g.hidden = false; g.textContent = 'That’s not the answer.'; }
  });
}

// ---------- App ----------
// Sizes the header title so it fills the width on one line (again once the web font is in, and on rotation).
function fitTitle() {
  const h = $('#road'); if (!h) return;
  h.style.fontSize = '40px';
  h.style.lineHeight = Math.round(Math.min(84, h.clientWidth * .1)) + 'px'; // same height in every view, so nothing jumps
  const r = document.createRange(); r.selectNodeContents(h);
  const w = r.getBoundingClientRect().width;
  if (w) h.style.fontSize = Math.min(84, Math.floor(40 * h.clientWidth / w * 9.95) / 10) + 'px';
}
addEventListener('resize', fitTitle);
if (document.fonts) { document.fonts.ready.then(fitTitle); document.fonts.addEventListener('loadingdone', fitTitle); }

function render() {
  const plan = buildPlan(DATA.plan);
  const today = iso(new Date());
  const BOTH = WHO === 'both';
  const ALL = DATA.runs || [];
  const runs = BOTH ? ALL.filter(r => kindOf(r) === 'run') : runsOf(WHO);
  const cfs = BOTH ? ALL.filter(r => kindOf(r) === 'cf') : cfOf(WHO);
  const BA = mapBy(runsOf('afonso')), BT = mapBy(runsOf('tiago'));
  const CA = mapBy(cfOf('afonso')), CT = mapBy(cfOf('tiago'));
  const byDate = mapBy(runs), cfDate = mapBy(cfs);
  const days = Math.max(0, Math.round((at(RACE) - at(today)) / 864e5));
  const kmRun = r1(runs.reduce((a, r) => a + (r.km || 0), 0));
  const kmPlan = plan.reduce((a, p) => a + (p.km || 0), 0);
  const pct = Math.min(100, Math.round(kmRun / kmPlan * 100));
  const kmA = r1(runsOf('afonso').reduce((a, r) => a + (r.km || 0), 0)), kmT = r1(runsOf('tiago').reduce((a, r) => a + (r.km || 0), 0));
  const pA = Math.min(100, Math.round(kmA / kmPlan * 100)), pT = Math.min(100, Math.round(kmT / kmPlan * 100));
  const weeks = []; for (const p of plan) { let w = weeks.find(x => x.w === p.week); if (!w) weeks.push(w = {w: p.week, start: p.date, end: p.date, plan: 0, a: 0, t: 0, cfPlan: 0, cfKcal: 0, ca: 0, ct: 0, ka: 0, kt: 0, rows: []}); w.end = p.date; w.plan += p.km || 0; if (isCfT(p.t)) { w.cfPlan++; w.cfKcal += mid(CF_TGT[p.t].kcal); } w.rows.push(p); }
  for (const r of ALL) { const w = weeks.find(x => r.date >= x.start && r.date <= x.end) || weeks.filter(x => x.start <= r.date).pop() || weeks[0]; if (!w) continue; const t = (r.runner || 'afonso') === 'tiago';
    if (kindOf(r) === 'cf') { w[t ? 'ct' : 'ca']++; w[t ? 'kt' : 'ka'] += r.kcal || 0; } else if (r.km) w[t ? 't' : 'a'] += r.km; }

  const cfAll = plan.filter(p => isCfT(p.t)).length, cfDue = plan.filter(p => isCfT(p.t) && p.date <= today).length;
  const cfN = who => cfOf(who).filter(c => c.status !== 'pending').length;
  // Today
  const sToday = plan.find(p => p.date === today);
  const cfDay = !!(sToday && isCfT(sToday.t));
  const cfMe = BOTH ? null : (cfDate.get(today) || [])[0];
  const cfA = (CA.get(today) || [])[0], cfT = (CT.get(today) || [])[0];
  const anyCf = BOTH ? !!(cfA || cfT) : !!cfMe;
  let tp = plan.filter(p => p.date === today), when = fmt(today, {weekday: 'long', day: 'numeric', month: 'long'});
  const tr = byDate.get(today) || [];
  let free = false;
  if (!tp.some(p => p.km) && !tr.length && !cfDay && !anyCf) { free = true; const n = plan.find(p => p.date > today && (p.km || isCfT(p.t))); if (n) { tp = [n]; when = 'Next up · ' + fmt(n.date, {weekday: 'long', day: 'numeric', month: 'short'}); } }
  const s = tp[0], ty = s ? T[s.t] : null, done = BOTH ? null : tr[0];
  const actCol = (who, d) => `<div class="col act ${who === 'tiago' ? 'tia' : ''}"><h3>${esc(name(who))}${d && d.status === 'pending' ? ' · importing' : d ? ' ✓' : ''}</h3>${row('Distance', d && d.km != null ? d.km + ' km' : '')}${row('Time', d && d.time)}${row('Pace /km', d && (d.pace || paceOf(d.km, d.time)))}${row('Heart rate', d && d.hrAvg ? d.hrAvg + ' avg' + (d.hrMax ? ' · ' + d.hrMax + ' max' : '') : '')}${d && d.effort ? row('Effort', d.effort + '/5') : ''}</div>`;
  const dayA = (BA.get(s ? s.date : today) || [])[0], dayT = (BT.get(s ? s.date : today) || [])[0];
  const runLogged = !!(done || (BOTH && (dayA || dayT)));
  const todayName = free && s ? ty[0] : s && s.km ? ty[0] : cfDay ? ty[0] + (runLogged ? ' + extra run' : '') : runLogged && anyCf ? 'Extra run + CrossFit' : runLogged ? 'Extra run' : anyCf ? 'Extra CrossFit' : ty ? ty[0] : 'Rest';
  const bd = done || cfMe;
  const pending = bd && bd.status === 'pending';
  const cfCard = (who, d) => { const pe = d && d.status === 'pending'; const sub = d && !pe ? [d.hrMax ? 'Max HR ' + d.hrMax : '', d.effort ? 'Effort ' + d.effort + '/5' : '', d.notes || ''].filter(Boolean).join(' · ') : pe ? 'Calories, time and heart rate arrive from Garmin at 12:43 and 20:43.' : 'Not logged yet. Tap + and slide to CrossFit after the session.';
    const tt = cfDay ? CF_TGT[sToday.t] : null;
    const tg = cfDay ? `<p class="cftg"><b>Target</b> ${esc(cfTarget(sToday.t))}</p>` : '';
    return `<div class="cfcard${who === 'tiago' ? ' tia' : ''}">${''}<h3>${esc(name(who))} · CrossFit${pe ? ' · importing' : d ? ' ✓' : ''}</h3>${d && !pe ? `<div class="cfbig"><div><b>${esc(d.kcal ?? '—')}</b><span>kcal</span>${tt ? pbar(d.kcal || 0, tt.kcal[1]) : ''}</div><div><b>${esc(d.time || '—')}</b><span>time</span>${tt ? pbar((sec(d.time) || 0) / 60, tt.min[1]) : ''}</div><div><b>${esc(d.hrAvg || '—')}</b><span>avg HR</span>${tt ? pbar(d.hrAvg || 0, tt.hr[1], d.hrAvg > tt.hr[1] ? 'over' : '') : ''}</div></div>` : ''}${sub ? `<p class="cfsub">${esc(sub)}</p>` : ''}${tg}</div>`; };
  const cfHtml = cfDay || anyCf ? `<div class="cfwrap">${BOTH ? cfCard('afonso', cfA) + cfCard('tiago', cfT) : cfCard(WHO, cfMe)}</div>` : '';
  const freeHtml = free ? `<div class="free"><b>Nothing planned for today</b><span>${esc(fmt(today, {weekday: 'long', day: 'numeric', month: 'long'}))} · rest, or tap + to log an extra run or CrossFit.</span></div>` : '';
  const todayHtml = `${freeHtml}${free && !s ? '' : `<p class="when">${esc(when)}</p><p class="what${free ? ' next' : ''}">${esc(todayName)}${bd ? `<span class="badge">${pending ? 'Importing from Garmin' : 'Done' + (bd.effort ? ' · ' + esc(bd.effort) + '/5' : '')}</span>` : ''}</p>`}
    ${free ? (s && s.km ? `<div class="pair one"><div class="col"><h3>Target</h3>${row('Distance', s.km + ' km')}${row('Pace /km', ty[1])}${row('Heart rate', ty[2])}</div></div>` : s && isCfT(s.t) ? `<p class="cftg"><b>Target</b> ${esc(cfTarget(s.t))}</p>` : '') :
    (s && s.km) || done || (BOTH && (dayA || dayT)) ? `<div class="pair${BOTH ? ' three' : ''}"><div class="col"><h3>Target</h3>${row('Distance', s && s.km ? s.km + ' km' : '')}${row('Pace /km', ty && ty[1])}${row('Heart rate', ty && ty[2])}</div>
    ${BOTH ? actCol('afonso', dayA) + actCol('tiago', dayT) : actCol(WHO, done)}</div>` : ''}
    ${cfHtml}
    ${(() => { const list = BOTH ? [dayA, dayT].filter(Boolean) : [done].filter(Boolean); const withR = list.filter(d => d.route || d.place); return withR.length ? `<div class="routes">${withR.map(d => `<div class="rcard">${routeSvg(d.route)}<div class="rmeta"><b>${esc(name(d.runner || 'afonso'))}</b>${d.place ? `<span>📍 ${esc(d.place)}</span>` : ''}</div></div>`).join('')}</div>` : ''; })()}
    ${s && s.how && s.date >= today ? `<p class="how">${esc(s.how)}</p>` : ''}`;

  // Week strip
  const mon = add(today, -((at(today).getDay() + 6) % 7));
  const weekHtml = [0, 1, 2, 3, 4, 5, 6].map(i => { const ds = add(mon, i); const p = plan.find(x => x.date === ds); const r = (byDate.get(ds) || [])[0], c = (cfDate.get(ds) || [])[0];
    const run = p && p.km, cfp = !!(p && isCfT(p.t));
    const lbl = (r && !run ? 'Extra' : c && !cfp && !run ? 'Extra CF' : p ? T[p.t][0].replace(/\s*\(.*\)/, '').replace('CrossFit', 'CF') : '') + (r && c ? ' +CF' : '');
    if (BOTH) { const a = (BA.get(ds) || [])[0] || (CA.get(ds) || [])[0], t = (BT.get(ds) || [])[0] || (CT.get(ds) || [])[0];
      const st = x => x ? 'ok' : run ? 'run' : cfp ? 'cfp' : '';
      return `<div class="day${ds === today ? ' now' : ''}"><div class="d">${esc(fmt(ds, {weekday: 'short'}))}</div><div class="duo"><span class="mini ${st(a)}">A</span><span class="mini t ${st(t)}">T</span></div><div class="k">${run ? esc(p.km) + ' km' : '&nbsp;'}</div><div class="s">${esc(lbl)}</div></div>`; }
    return `<div class="day${ds === today ? ' now' : ''}"><div class="d">${esc(fmt(ds, {weekday: 'short'}))}</div><div class="dot ${r || c ? 'ok' : run ? 'run' : cfp ? 'cfp' : ''}${c && !r ? ' cf' : ''}">${r ? '✓' : c ? 'CF' : ''}</div><div class="k">${r && r.km ? esc(r.km) + ' km' : c && c.kcal ? esc(c.kcal) + ' kcal' : run ? esc(p.km) + ' km' : '&nbsp;'}</div><div class="s">${esc(lbl)}</div></div>`; }).join('');

  // Full plan
  const AT = (a, t) => `<span class="ca">A ${esc(a)}</span> · <span class="ct">T ${esc(t)}</span>`;
  const wb = (v, of, cls) => `<span class="wbar${cls ? ' ' + cls : ''}"><i style="width:${of ? Math.min(100, v / of * 100) : 0}%"></i></span>`;
  const planHtml = weeks.map(w => { const cur = today >= w.start && today <= w.end || (w === weeks[0] && today < w.start); const mk = WHO === 'tiago' ? w.t : w.a, mc = WHO === 'tiago' ? w.ct : w.ca;
    const runV = (BOTH ? (w.a || w.t ? AT(r1(w.a), r1(w.t)) + ' / ' : '') : mk ? esc(r1(mk)) + ' / ' : '') + esc(r1(w.plan)) + ' km';
    const cfV = (BOTH ? AT(w.ca, w.ct) : esc(mc)) + ' / ' + esc(w.cfPlan) + ' session' + (w.cfPlan === 1 ? '' : 's');
    const runBars = BOTH ? wb(w.a, w.plan) + wb(w.t, w.plan, 't') : wb(mk, w.plan, WHO === 'tiago' ? 't' : '');
    const cfBars = BOTH ? wb(w.ca, w.cfPlan, 'cf') + wb(w.ct, w.cfPlan, 'cf t') : wb(mc, w.cfPlan, 'cf' + (WHO === 'tiago' ? ' t' : ''));
    return `<details${cur ? ' open class="cur"' : ''}><summary><span class="wk">${esc(w.w)}</span><span class="rng">${esc(fmt(w.start, {day: 'numeric', month: 'short'}))} – ${esc(fmt(w.end, {day: 'numeric', month: 'short'}))}</span><span class="sl run"><i class="tg">Run</i><span class="bars">${runBars}</span><span class="v">${runV}</span></span>${w.cfPlan || w.ca || w.ct ? `<span class="sl cf"><i class="tg">CF</i><span class="bars">${cfBars}</span><span class="v">${cfV}</span></span>` : ''}</summary><ul>${
      w.rows.map(p => { const r = (byDate.get(p.date) || [])[0], c = (cfDate.get(p.date) || [])[0]; const rest = /^Rest/.test(T[p.t][0]); const cfp = isCfT(p.t);
        const a = (BA.get(p.date) || [])[0] || (CA.get(p.date) || [])[0], t = (BT.get(p.date) || [])[0] || (CT.get(p.date) || [])[0];
        const right = (!BOTH && r && r.km ? esc(r.km) + ' / ' : '') + (p.km ? esc(p.km) + ' km' : cfp ? (!BOTH && c && c.kcal ? esc(c.kcal) + ' / ' : '') + esc(rng(CF_TGT[p.t].kcal)) + ' kcal' : !BOTH && c && c.kcal ? esc(c.kcal) + ' kcal' : '');
        const cfLine = cfp ? `<span class="h cft-line">Target ${esc(cfTarget(p.t))}${!BOTH && c && c.status !== 'pending' ? ` · <b>Done</b> ${esc([c.time ? c.time : '', c.kcal != null ? c.kcal + ' kcal' : '', c.hrAvg ? 'avg HR ' + c.hrAvg : ''].filter(Boolean).join(' · '))}` : ''}</span>` : '';
        const extra = !BOTH && ((r && !p.km) || (c && !cfp)) ? ` <em class="xtra">+ ${r && !p.km ? 'run' : 'CF'}</em>` : '';
        return `<li class="${rest ? 'rest' : ''}${cfp ? ' cfrow' : ''}${p.date === today ? ' today' : ''}"><span class="dd">${esc(fmt(p.date, {day: 'numeric'}))} ${esc(fmt(p.date, {weekday: 'short'}))}</span><span>${esc(T[p.t][0])}${extra}</span><span>${right}</span><span class="ok">${BOTH ? (a ? '<span class="ca">A</span>' : '') + (t ? '<span class="ct">T</span>' : '') : r || c ? '✓' : ''}</span>${cfLine}${p.how && p.date >= today && !rest ? `<span class="h">${esc(p.how)}</span>` : ''}</li>`; }).join('')}</ul></details>`; }).join('');

  // Compare
  const tot = who => { const rs = runsOf(who).filter(r => r.km); const hr = rs.map(r => r.hrAvg).filter(Boolean); return {km: r1(rs.reduce((a, r) => a + r.km, 0)), n: rs.length, hr: avg(hr)}; };
  const cfTot = who => { const cs = cfOf(who).filter(c => c.status !== 'pending'); return {n: cs.length, kcal: cs.reduce((a, c) => a + (c.kcal || 0), 0), s: cs.reduce((a, c) => a + (sec(c.time) || 0), 0), hr: avg(cs.map(c => c.hrAvg).filter(Boolean))}; };
  const A = tot('afonso'), Tt = tot('tiago'), CFA = cfTot('afonso'), CFT = cfTot('tiago');
  const max = Math.max(1, ...weeks.map(w => Math.max(w.plan, w.a, w.t)));
  const cmax = Math.max(1, ...weeks.map(w => Math.max(w.cfPlan, w.ca, w.ct)));
  const kmax = Math.max(1, ...weeks.map(w => Math.max(w.cfKcal, w.ka, w.kt)));
  const cfTargetsHtml = `<ul class="cftargets">${['K', 'T', 'C', 'F'].map(k => `<li><b>${esc(T[k][0].replace('CrossFit ', ''))}</b><span>${esc(rng(CF_TGT[k].min))} min</span><span>${esc(rng(CF_TGT[k].kcal))} kcal</span><span>HR ${esc(rng(CF_TGT[k].hr))}</span></li>`).join('')}</ul>`;
  const cfTile = (cls, who, x) => `<div class="tile ${cls}"><span>${who}</span><b>${esc(x.n)}<em class="of"> / ${esc(cfDue)}</em></b><small>sessions of ${esc(cfDue)} planned so far${x.n ? ' · ' + esc(x.kcal) + ' kcal · ' + esc(hm(x.s)) + (x.hr ? ' · avg HR ' + esc(x.hr) : '') : ''}</small>${pbar(x.n, cfDue, cls === 't' ? 'cf t' : 'cf')}<small class="pbl">${cfDue ? Math.min(100, Math.round(x.n / cfDue * 100)) : 0}% of sessions due · ${esc(x.n)} of ${esc(cfAll)} to race day</small>${pbar(x.n, cfAll, cls === 't' ? 'cf t thin' : 'cf thin')}</div>`;
  const cmpHtml = `<div class="tiles"><div class="tile a"><span>Afonso</span><b>${esc(A.km)}</b><small>km · ${esc(A.n)} runs${A.hr ? ' · avg HR ' + esc(A.hr) : ''}</small></div><div class="tile t"><span>Tiago</span><b>${esc(Tt.km)}</b><small>km · ${esc(Tt.n)} runs${Tt.hr ? ' · avg HR ' + esc(Tt.hr) : ''}</small></div></div>
    <div class="key"><span><i class="kp"></i>Planned</span><span><i class="ka"></i>Afonso</span><span><i class="kt"></i>Tiago</span></div>
    <div class="rows">${weeks.map(w => `<div class="vrow${today >= w.start && today <= w.end ? ' cur' : ''}"><span class="l">${esc(w.w)}</span><div class="track"><div class="tp" style="width:${w.plan / max * 100}%"></div><div class="ta" style="width:${w.a / max * 100}%"></div><div class="tt" style="width:${w.t / max * 100}%"></div></div><span class="n">${esc(r1(w.plan))}</span></div>`).join('')}</div>
    <h2 class="h2b">CrossFit</h2>
    <div class="tiles">${cfTile('a', 'Afonso', CFA)}${cfTile('t', 'Tiago', CFT)}</div>
    <h3 class="lt">Session targets</h3>${cfTargetsHtml}
    <h3 class="lt">Sessions per week</h3>
    <div class="key"><span><i class="kp"></i>Planned sessions</span><span><i class="ka"></i>Afonso</span><span><i class="kt"></i>Tiago</span></div>
    <div class="rows">${weeks.filter(w => w.cfPlan || w.ca || w.ct).map(w => `<div class="vrow${today >= w.start && today <= w.end ? ' cur' : ''}"><span class="l">${esc(w.w)}</span><div class="track"><div class="tp" style="width:${w.cfPlan / cmax * 100}%"></div><div class="ta" style="width:${w.ca / cmax * 100}%"></div><div class="tt" style="width:${w.ct / cmax * 100}%"></div></div><span class="n">${esc(w.cfPlan)}</span></div>`).join('')}</div>
    <h3 class="lt">Calories per week</h3>
    <div class="key"><span><i class="kp"></i>Target kcal</span><span><i class="ka"></i>Afonso</span><span><i class="kt"></i>Tiago</span></div>
    <div class="rows">${weeks.filter(w => w.cfPlan || w.ka || w.kt).map(w => `<div class="vrow k${today >= w.start && today <= w.end ? ' cur' : ''}"><span class="l">${esc(w.w)}</span><div class="track"><div class="tp" style="width:${w.cfKcal / kmax * 100}%"></div><div class="ta" style="width:${w.ka / kmax * 100}%"></div><div class="tt" style="width:${w.kt / kmax * 100}%"></div></div><span class="n">${esc(Math.round(w.cfKcal))}</span></div>`).join('')}</div>
    <p class="note">${esc(cfAll)} CrossFit sessions planned up to race day. Weekly calorie target is the middle of each session's range.</p>`;

  // HR chart
  const hrAll = [...runs, ...cfs].filter(r => r.hrAvg).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : kindOf(a) === 'cf' ? 1 : -1);
  const hrPick = () => hrAll.filter(r => HRK === 'all' || kindOf(r) === HRK);
  const chips = (attr, cur) => `<div class="seg chips" role="group" aria-label="Show">${[['all', 'All'], ['run', 'Runs'], ['cf', 'CrossFit']].map(([k, l]) => `<button type="button" data-${attr}="${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
  const hrHtml = hrAll.length ? `${chips('hrk', HRK)}<div class="hr" id="hrbox"></div><div class="key hrkey"><span><i class="kdot"></i>Run</span><span><i class="ksq"></i>CrossFit</span><span><i class="kcap"></i>149 easy cap</span>${BOTH ? '<span><i class="ka"></i>Afonso</span><span><i class="kt"></i>Tiago</span>' : ''}</div>` : `<p class="note">No heart rate logged for ${esc(name(WHO))} yet.</p>`;

  // Pending Garmin imports
  const pend = ALL.filter(r => r.status === 'pending');
  const pendHtml = pend.length ? `<section id="pending"><h2>Waiting for Garmin import</h2><ul class="pend">${pend.map(r => `<li><span>${esc(fmt(r.date))} · ${esc(name(r.runner || 'afonso'))} · ${kindOf(r) === 'cf' ? 'CrossFit' : 'Run'}</span>${isGarmin(r.garminUrl) ? `<a href="${esc(r.garminUrl)}" target="_blank" rel="noopener">${esc(r.garminUrl.replace('https://connect.garmin.com/', ''))}</a>` : ''}</li>`).join('')}</ul><p class="note">Filled in automatically at 12:43 and 20:43.</p></section>` : '';

  // Log tables
  const gLink = r => isGarmin(r.garminUrl) ? `<td><a href="${esc(r.garminUrl)}" target="_blank" rel="noopener">Garmin</a></td>` : '<td></td>';
  const delBtn = r => `<td><button type="button" class="link del" data-del="${esc(keyOf(r))}">Delete</button></td>`;
  const list = [...runs].sort((a, b) => a.date < b.date ? 1 : -1);
  const logHtml = list.length ? list.map(r => { const p = plan.find(x => x.date === r.date && x.km);
    return `<tr><td class="rt">${routeSvg(r.route, 'route sm')}</td><td>${esc(fmt(r.date))}${BOTH ? ' · ' + esc(name(r.runner || 'afonso')) : ''}${r.place ? `<br><span class="plc">📍 ${esc(r.place)}</span>` : ''}</td><td>${esc(p ? T[p.t][0] : 'Extra run')}${r.status === 'pending' ? ' <em>(importing)</em>' : ''}</td><td class="n">${p ? esc(p.km) : '—'}</td><td class="n">${r.km != null ? esc(r.km) : '—'}</td><td>${esc(r.time || '—')}</td><td>${esc(r.pace || paceOf(r.km, r.time) || '—')}</td><td class="n">${esc(r.hrAvg || '—')}${r.hrMax ? ' / ' + esc(r.hrMax) : ''}</td><td class="n">${r.effort ? esc(r.effort) + '/5' : '—'}</td>${gLink(r)}${delBtn(r)}</tr>`; }).join('') : `<tr><td colspan="11" class="note">No runs logged for ${esc(name(WHO))} yet.</td></tr>`;
  const cfList = [...cfs].sort((a, b) => a.date < b.date ? 1 : -1);
  const cfLogHtml = cfList.length ? cfList.map(c => { const p = plan.find(x => x.date === c.date);
    return `<tr><td>${esc(fmt(c.date))}${BOTH ? ' · ' + esc(name(c.runner || 'afonso')) : ''}</td><td>${esc(p && isCfT(p.t) ? T[p.t][0] : 'Extra CrossFit')}${c.status === 'pending' ? ' <em>(importing)</em>' : ''}</td><td class="n hi">${c.kcal != null ? esc(c.kcal) : '—'}</td><td class="hi">${esc(c.time || '—')}</td><td class="n hi">${esc(c.hrAvg || '—')}</td><td class="n">${esc(c.hrMax || '—')}</td><td class="n">${c.effort ? esc(c.effort) + '/5' : '—'}</td>${gLink(c)}${delBtn(c)}</tr>`; }).join('') : `<tr><td colspan="9" class="note">No CrossFit logged for ${esc(name(WHO))} yet.</td></tr>`;

  const kindPane = k => k === 'cf'
    ? `<label class="main">Calories (kcal)<input id="c-kcal" type="number" inputmode="numeric" step="1" min="0" max="3000" placeholder="620"></label>
       <label class="main">Time<input id="c-time" type="text" inputmode="numeric" placeholder="55:00"></label>
       <label class="main">Avg heart rate<input id="c-hr" type="number" inputmode="numeric" min="60" max="220" placeholder="142"></label>
       <label>Max heart rate<input id="c-hrmax" type="number" inputmode="numeric" min="60" max="230" placeholder="178"></label>`
    : `<label>Distance (km)<input id="f-km" type="number" inputmode="decimal" step="0.01" min="0" max="60" placeholder="6.3"></label>
       <label>Time<input id="f-time" type="text" inputmode="numeric" placeholder="37:16"></label>
       <label>Avg heart rate<input id="f-hr" type="number" inputmode="numeric" min="60" max="220" placeholder="134"></label>
       <label>Max heart rate<input id="f-hrmax" type="number" inputmode="numeric" min="60" max="230" placeholder="145"></label>`;

  $('#root').className = BOTH ? 'both' : WHO === 'tiago' ? 'only-t' : 'only-a';
  $('#root').innerHTML = `
  <header class="hero"><div class="wrap">
    <div class="toprow"><div class="seg" role="group" aria-label="Whose training to show">${['afonso', 'tiago', 'both'].map(w => `<button type="button" data-view="${w}" aria-pressed="${WHO === w}">${w === 'both' ? 'Both' : name(w)}</button>`).join('')}</div><button type="button" class="fab" id="fab" aria-label="Log a workout" aria-haspopup="dialog">+</button></div>
    <p class="kick">ING Night Marathon Luxembourg <span class="kd">Sat 8 May 2027 · 19:00</span></p>
    <h1 id="road">${BOTH ? 'Afonso &amp; Tiago to' : esc(name(WHO)) + '’s road to'} 42.2 km</h1>
    <div class="figs four"><div class="fig hot"><div class="big">${days}</div><span>days to go</span></div>${BOTH
      ? `<div class="fig"><div class="big ca">${esc(kmA)}</div><span>km Afonso</span></div><div class="fig"><div class="big ct">${esc(kmT)}</div><span>km Tiago</span></div><div class="fig"><div class="big"><b class="ca">${cfN('afonso')}</b><small>·</small><b class="ct">${cfN('tiago')}</b></div><span>CrossFit</span></div>`
      : `<div class="fig"><div class="big">${runs.filter(r => r.km).length}</div><span>runs</span></div><div class="fig"><div class="big">${esc(kmRun)}</div><span>km run</span></div><div class="fig"><div class="big">${cfs.length}</div><span>CrossFit</span></div>`}</div>
    ${BOTH
      ? `<div class="bar duo"><i style="width:${Math.max(1, pA)}%"></i><i class="t" style="width:${Math.max(1, pT)}%"></i></div><p class="pl">Runs: <span class="ca">Afonso ${pA}%</span> · <span class="ct">Tiago ${pT}%</span> of the ${Math.round(kmPlan)} km plan</p>
    <div class="bar duo cf"><i style="width:${Math.max(1, cfAll ? cfN('afonso') / cfAll * 100 : 0)}%"></i><i class="t" style="width:${Math.max(1, cfAll ? cfN('tiago') / cfAll * 100 : 0)}%"></i></div><p class="pl">CrossFit: <span class="ca">Afonso ${cfN('afonso')}</span> · <span class="ct">Tiago ${cfN('tiago')}</span> of ${cfAll} sessions · ${cfDue} due so far</p>`
      : `<div class="bar${WHO === 'tiago' ? ' tone' : ''}"><i style="width:${Math.max(1, pct)}%"></i></div><p class="pl">Runs: ${pct}% of the ${Math.round(kmPlan)} km plan</p>
    <div class="bar cf${WHO === 'tiago' ? ' tone' : ''}"><i style="width:${Math.max(1, cfAll ? cfN(WHO) / cfAll * 100 : 0)}%"></i></div><p class="pl">CrossFit: ${cfN(WHO)} of ${cfAll} sessions · ${cfDue} due so far</p>`}
  </div></header>
  <nav class="tabs" aria-label="Sections"><div class="tabrow">${TABS.map(([id, l]) => `<button type="button" data-go="${id}" aria-pressed="${TAB === id}">${l}</button>`).join('')}</div></nav>
  <main class="wrap">
    <section data-tab="today"><div class="today${free ? ' isfree' : ''}">${todayHtml}</div></section>
    <div class="sheet" id="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-t" ${SHEET ? '' : 'hidden'}><div class="sheet-in">
      <div class="sheet-head"><h2 id="sheet-t">Log a workout</h2><button type="button" class="x" id="closeSheet" aria-label="Close">×</button></div>
      <form id="rform" class="form" novalidate>
        <div class="field wide"><span class="lab">Whose workout is this?</span><div class="seg who" role="group" aria-label="Whose workout">${['afonso', 'tiago'].map(w => `<button type="button" data-fr="${w}" aria-pressed="${FORM_WHO === w}">${name(w)}</button>`).join('')}</div></div>
        <div class="field wide"><span class="lab">Workout</span><div class="slide-seg" id="kseg" data-k="${FORM_KIND}" role="group" aria-label="Workout type"><span class="thumb" aria-hidden="true"></span><button type="button" data-kind="run" aria-pressed="${FORM_KIND === 'run'}">Run</button><button type="button" data-kind="cf" aria-pressed="${FORM_KIND === 'cf'}">CrossFit</button></div></div>
        <label class="wide">Garmin activity link<input id="f-garmin" type="url" inputmode="url" placeholder="https://connect.garmin.com/modern/activity/…"></label>
        <label class="wide">Date<input id="f-date" type="date" min="2026-12-01" max="2027-05-31" value="${today}"></label>
        <div class="kslider" id="kslider" data-k="${FORM_KIND}"><div class="strack"><div class="pane" data-pane="run" ${FORM_KIND === 'run' ? '' : 'inert'}>${kindPane('run')}</div><div class="pane" data-pane="cf" ${FORM_KIND === 'cf' ? '' : 'inert'}>${kindPane('cf')}</div></div></div>
        <div class="field wide"><span class="lab">Effort (1–5)</span><div class="eff" role="group" aria-label="Effort">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-eff="${n}" aria-pressed="${EFFORT === n}">${n}</button>`).join('')}</div></div>
        <label class="wide">Notes<textarea id="f-notes" rows="2" placeholder=""></textarea></label>
        <button type="submit" class="save"></button>
        <p class="msg" id="fmsg" hidden></p>
      </form>
      <p class="note" id="fnote"></p>
    </div></div>
    ${pendHtml.replace('<section id="pending">', '<section id="pending" data-tab="runs">')}
    <section data-tab="plan"><h2>This week</h2><div class="week">${weekHtml}</div><h2 class="h2b">Full plan to race day</h2><div class="plan">${planHtml}</div></section>
    <section data-tab="compare"><h2>Afonso vs Tiago</h2>${cmpHtml}</section>
    <section data-tab="hr"><h2>Heart rate${BOTH ? '' : ' · ' + esc(name(WHO))}</h2><p class="note hrnote">Average heart rate of each workout. Runs are checked against the 149 bpm easy cap; CrossFit sessions aren’t.</p>${hrHtml}</section>
    <section data-tab="runs"><h2>Log${BOTH ? '' : ' · ' + esc(name(WHO))}</h2>${chips('logk', LOGK)}
      <div data-logv="run"><h3 class="lt">Runs</h3><div class="scroll"><table class="stack"><thead><tr><th>Route</th><th>Date</th><th>Session</th><th class="n">Target km</th><th class="n">Km</th><th>Time</th><th>Pace /km</th><th class="n">HR avg / max</th><th class="n">Effort</th><th></th><th></th></tr></thead><tbody>${logHtml}</tbody></table></div></div>
      <div data-logv="cf"><h3 class="lt">CrossFit</h3><div class="scroll"><table class="stack cft"><thead><tr><th>Date</th><th>Session</th><th class="n">Calories</th><th>Time</th><th class="n">Avg HR</th><th class="n">Max HR</th><th class="n">Effort</th><th></th><th></th></tr></thead><tbody>${cfLogHtml}</tbody></table></div></div>
    </section>
  </main>
  <footer class="wrap">${ONLINE ? '' : '<strong>Offline: showing the last saved copy, saving is off.</strong> · '}Updated ${esc(DATA.updated || '')} · <button type="button" id="tourBtn" class="link">Show tutorial</button> · <button type="button" id="lock" class="link">Lock</button></footer>
  <div class="toast" id="toast" role="status" hidden></div>`;

  const drawHrNow = () => { const box = $('#hrbox'); if (box) drawHr(box, hrPick(), BOTH); };
  const showTab = id => { if (id === 'week') id = 'plan'; TAB = TABS.some(t => t[0] === id) ? id : 'today'; try { localStorage.setItem('mx-tab', TAB); } catch (e) {}
    document.querySelectorAll('[data-tab]').forEach(sct => { sct.hidden = sct.dataset.tab !== TAB; });
    document.querySelectorAll('[data-go]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.go === TAB)));
    const on = document.querySelector(`[data-go="${TAB}"]`); if (on) on.scrollIntoView({block: 'nearest', inline: 'center'});
    if (TAB === 'hr') drawHrNow(); };
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { showTab(b.dataset.go); window.scrollTo({top: 0}); }));
  showTab(TAB);
  fitTitle();
  setTimeout(mergeQueue, 0);
  $('#tourBtn').addEventListener('click', () => tour());
  let seen = false; try { seen = localStorage.getItem('mx-tour') === '2'; } catch (e) {}
  if (!seen && !tour.ran) { tour.ran = true; setTimeout(() => tour(), 400); }
  document.querySelectorAll('.stack').forEach(t => { const hs = [...t.querySelectorAll('thead th')].map(h => h.textContent); t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (td.colSpan === 1) td.dataset.l = hs[i] || ''; })); });
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { WHO = b.dataset.view; if (WHO !== 'both') FORM_WHO = WHO; try { localStorage.setItem('mx-who', WHO); } catch (e) {} render(); }));
  const saveLabel = () => { $('.save').textContent = 'Save ' + (FORM_KIND === 'cf' ? 'CrossFit' : 'run') + ' for ' + name(FORM_WHO); };
  const setKind = k => { FORM_KIND = k === 'cf' ? 'cf' : 'run';
    $('#kseg').dataset.k = FORM_KIND; $('#kslider').dataset.k = FORM_KIND;
    document.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.kind === FORM_KIND)));
    document.querySelectorAll('[data-pane]').forEach(p => { if (p.dataset.pane === FORM_KIND) p.removeAttribute('inert'); else p.setAttribute('inert', ''); });
    $('#f-garmin').placeholder = FORM_KIND === 'cf' ? 'Garmin HIIT activity link' : 'https://connect.garmin.com/modern/activity/…';
    $('#f-notes').placeholder = FORM_KIND === 'cf' ? 'WOD, weights, how it felt…' : 'How it felt, route, weather…';
    $('#fnote').textContent = FORM_KIND === 'cf'
      ? 'Log the session on Garmin as HIIT, then paste its link with the effort and save: calories, time and heart rate are filled in automatically at 12:43 and 20:43. Saving again for the same person and date updates that session.'
      : 'Paste the Garmin link with the effort and save: distance, time, pace and heart rate are filled in automatically at 12:43 and 20:43. Saving again for the same person and date updates that run and keeps anything you leave empty.';
    saveLabel(); const m = $('#fmsg'); if (m) m.hidden = true; };
  setKind(FORM_KIND);
  document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => setKind(b.dataset.kind)));
  const ks = $('#kslider'); let sx = null, sy = null;
  ks.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, {passive: true});
  ks.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setKind(dx < 0 ? 'cf' : 'run'); }, {passive: true});
  document.querySelectorAll('[data-fr]').forEach(b => b.addEventListener('click', () => { FORM_WHO = b.dataset.fr; document.querySelectorAll('[data-fr]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.fr === FORM_WHO))); saveLabel(); }));
  document.querySelectorAll('[data-eff]').forEach(b => b.addEventListener('click', () => { EFFORT = EFFORT === +b.dataset.eff ? null : +b.dataset.eff; document.querySelectorAll('[data-eff]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.eff === EFFORT))); }));
  const showLog = () => { document.querySelectorAll('[data-logv]').forEach(d => { d.hidden = LOGK !== 'all' && d.dataset.logv !== LOGK; }); document.querySelectorAll('[data-logk]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.logk === LOGK))); };
  showLog();
  document.querySelectorAll('[data-logk]').forEach(b => b.addEventListener('click', () => { LOGK = b.dataset.logk; try { localStorage.setItem('mx-logk', LOGK); } catch (e) {} showLog(); }));
  document.querySelectorAll('[data-hrk]').forEach(b => b.addEventListener('click', () => { HRK = b.dataset.hrk; try { localStorage.setItem('mx-hrk', HRK); } catch (e) {} document.querySelectorAll('[data-hrk]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.hrk === HRK))); drawHrNow(); }));
  $('#rform').addEventListener('submit', saveRun);
  const openSheet = () => { SHEET = true; $('#sheet').hidden = false; document.body.classList.add('lock'); setTimeout(() => { const g = $('#closeSheet'); if (g) g.focus({preventScroll: true}); }, 50); };
  const closeSheet = () => { SHEET = false; $('#sheet').hidden = true; document.body.classList.remove('lock'); $('#fab').focus(); };
  $('#fab').addEventListener('click', openSheet);
  $('#closeSheet').addEventListener('click', closeSheet);
  $('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
  document.onkeydown = e => { if (e.key === 'Escape' && SHEET) closeSheet(); };
  if (!SHEET) document.body.classList.remove('lock');
  document.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => delRun(b.dataset.del, b)));
  $('#lock').addEventListener('click', () => { KEY = null; DATA = null; try { localStorage.removeItem('mx-ans'); sessionStorage.removeItem('mx-ans'); } catch (e) {} gate(); });
  if (hrAll.length) { const box = $('#hrbox'); const ro = new ResizeObserver(drawHrNow); ro.observe(box); }
}
function row(k, v) { return `<div class="r"><span class="k">${esc(k)}</span><span class="v">${esc(v || '—')}</span></div>`; }

function drawHr(box, pts, both) {
  if (!pts.length) { box.innerHTML = `<p class="note" style="margin:0">Nothing with heart rate in this view yet.</p>`; return; }
  const W = box.clientWidth || 320, H = 210, m = {t: 18, r: 34, b: 24, l: 32}, CAP = 149;
  const xs = pts.map(p => at(p.date).getTime()); let x0 = Math.min(...xs), x1 = Math.max(...xs, at('2027-01-03').getTime());
  const lo = Math.min(110, ...pts.map(p => p.hrAvg - 5)), hi = Math.max(170, ...pts.map(p => (p.hrMax || p.hrAvg) + 5));
  const X = t => m.l + (x1 === x0 ? 0.5 : (t - x0) / (x1 - x0)) * (W - m.l - m.r), Y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  const ticks = [120, 140, 160, 180].filter(v => v > lo && v < hi);
  const runP = pts.filter(p => kindOf(p) === 'run');
  const mark = p => { const x = X(at(p.date).getTime()), y = Y(p.hrAvg), t = (p.runner || 'afonso') === 'tiago', cf = kindOf(p) === 'cf';
    const tip = `<title>${esc(fmt(p.date))} · ${cf ? 'CrossFit' : 'Run'}${both ? ' · ' + esc(name(p.runner || 'afonso')) : ''}: ${esc(p.hrAvg)} bpm</title>`;
    const shape = cf ? `<rect x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" rx="1.5" class="sq${t ? ' t' : ''}">${tip}</rect>` : `<circle cx="${x}" cy="${y}" r="5" class="${p.hrAvg > CAP ? 'hi' : (t ? 'pt t' : 'pt')}">${tip}</circle>`;
    return shape + `<text x="${x}" y="${cf ? y - 10 : y - 9}" text-anchor="middle" class="ax">${esc(p.hrAvg)}</text>`; };
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Average heart rate per workout against the 149 bpm cap">
    ${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${v}</text>`).join('')}
    <line x1="${m.l}" x2="${W - m.r}" y1="${Y(CAP)}" y2="${Y(CAP)}" class="cap"/><text x="${W - m.r + 4}" y="${Y(CAP) + 4}" class="ax">${CAP}</text>
    ${['afonso', 'tiago'].map(who => { const q = runP.filter(p => (p.runner || 'afonso') === who); return q.length > 1 ? `<path d="${q.map((p, i) => (i ? 'L' : 'M') + X(at(p.date).getTime()).toFixed(1) + ' ' + Y(p.hrAvg).toFixed(1)).join(' ')}" class="ln ${who === 'tiago' ? 't' : ''}"/>` : ''; }).join('')}
    ${pts.map(mark).join('')}
    <text x="${m.l}" y="${H - 6}" class="ax">${esc(fmt(iso(new Date(x0)), {day: 'numeric', month: 'short'}))}</text><text x="${W - m.r}" y="${H - 6}" text-anchor="end" class="ax">${esc(fmt(iso(new Date(x1)), {day: 'numeric', month: 'short'}))}</text></svg>`;
}

function parseRoute(v) {
  const pts = Array.isArray(v) ? v : String(v || '').trim().split(/\s+/).map(p => p.split(',').map(Number));
  const ok = pts.filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)).slice(0, 150);
  if (ok.length < 2) return null;
  const xs = ok.map(p => p[0]), ys = ok.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), span = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  return ok.map(([x, y]) => [Math.round((x - x0) / span * 1000) / 10, Math.round((y - y0) / span * 1000) / 10]);
}
function routeSvg(rt, cls) {
  if (!Array.isArray(rt) || rt.length < 2) return '';
  const w = Math.max(...rt.map(p => p[0])), h = Math.max(...rt.map(p => p[1]));
  const ox = (100 - w) / 2, oy = (100 - h) / 2;
  const pts = rt.map(([x, y]) => (x + ox).toFixed(1) + ',' + (y + oy).toFixed(1)).join(' ');
  const [sx, sy] = rt[0], [ex, ey] = rt[rt.length - 1];
  return `<svg class="${cls || 'route'}" viewBox="-8 -8 116 116" role="img" aria-label="Route outline"><polyline points="${pts}" class="rl"/><circle cx="${(sx + ox).toFixed(1)}" cy="${(sy + oy).toFixed(1)}" r="5" class="rs"/><circle cx="${(ex + ox).toFixed(1)}" cy="${(ey + oy).toFixed(1)}" r="5" class="re"/></svg>`;
}

const TOUR = [
  {sel: '.toprow .seg', text: 'Switch between Afonso, Tiago or Both to see each person’s training, or the two side by side.'},
  {sel: '#fab', text: 'Tap + after a workout. Choose whose it is, slide to Run or CrossFit, paste the Garmin link and tap your effort. That’s it.'},
  {sel: '#fab', text: 'Log CrossFit on Garmin as HIIT. No link? Type the numbers yourself: distance, time and heart rate for a run, or calories, time and average heart rate for CrossFit.'},
  {sel: '.figs', text: 'Your big numbers: days to race day, runs, kilometres and CrossFit sessions so far.'},
  {sel: '.tabrow', text: 'Jump between sections here: Today, Plan, Compare, Heart rate and Log.'},
  {sel: '.today', text: 'Today’s session. A run shows its targets, result and route; a CrossFit session shows calories, time and average heart rate.'},
  {sel: '[data-go="plan"]', text: 'Plan shows this week and every week up to 8 May, with kilometres and CrossFit sessions done. Tap a week to see its sessions.'},
  {sel: '[data-go="runs"]', text: 'Log lists every run and CrossFit session; filter with All, Runs or CrossFit. Garmin links are filled in automatically at 12:43 and 20:43, and you can delete a mistake there.'},
  {sel: '#tourBtn', text: 'You can replay this guide any time from here. Lock closes the app again.'}
];
function tour(i = 0) {
  document.querySelectorAll('.tour').forEach(e => e.remove());
  document.querySelectorAll('.tour-hl').forEach(e => e.classList.remove('tour-hl'));
  const done = () => { document.querySelectorAll('.tour').forEach(e => e.remove()); document.querySelectorAll('.tour-hl').forEach(e => e.classList.remove('tour-hl')); try { localStorage.setItem('mx-tour', '2'); } catch (e) {} };
  if (i >= TOUR.length) return done();
  const st = TOUR[i], el = document.querySelector(st.sel);
  if (!el) return tour(i + 1);
  if (i === 0 || i === 4) { TAB = 'today'; document.querySelectorAll('[data-tab]').forEach(sct => { sct.hidden = sct.dataset.tab !== 'today'; }); document.querySelectorAll('[data-go]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.go === 'today'))); }
  el.scrollIntoView({block: 'center', behavior: 'instant'});
  const r = el.getBoundingClientRect();
  const wrap = document.createElement('div'); wrap.className = 'tour';
  const shade = document.createElement('div'); shade.className = 'tour-shade';
  const ring = document.createElement('div'); ring.className = 'tour-ring';
  const b = document.createElement('div'); b.className = 'tour-bubble'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-live', 'polite');
  const p = document.createElement('p'); p.textContent = st.text;
  const row = document.createElement('div'); row.className = 'tour-row';
  const cnt = document.createElement('span'); cnt.className = 'tour-n'; cnt.textContent = (i + 1) + ' / ' + TOUR.length;
  const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'tour-skip'; skip.textContent = 'Skip';
  const next = document.createElement('button'); next.type = 'button'; next.className = 'tour-next'; next.textContent = i === TOUR.length - 1 ? 'Got it' : 'Next';
  row.append(cnt, skip, next); b.append(p, row); wrap.append(shade, ring, b); document.body.append(wrap);
  Object.assign(ring.style, {left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px'});
  const below = r.bottom + 180 < innerHeight || r.top < 200;
  const bw = Math.min(320, innerWidth - 24);
  const cx = Math.min(Math.max(r.left + r.width / 2, 12 + bw / 2), innerWidth - 12 - bw / 2);
  b.style.width = bw + 'px'; b.style.left = (cx - bw / 2) + 'px';
  b.style.setProperty('--ax', Math.min(Math.max(r.left + r.width / 2 - (cx - bw / 2), 18), bw - 18) + 'px');
  if (below) { b.classList.add('down'); b.style.top = (r.bottom + 14) + 'px'; } else { b.classList.add('up'); b.style.bottom = (innerHeight - r.top + 14) + 'px'; }
  skip.addEventListener('click', done);
  next.addEventListener('click', () => tour(i + 1));
  shade.addEventListener('click', () => tour(i + 1));
  next.focus({preventScroll: true});
}

function toast(t) {
  const el = $('#toast'); if (!el) return;
  el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3500);
}

async function delRun(key, btn) {
  if (!ONLINE) return;
  if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Tap again to delete'; return; }
  const next = JSON.parse(JSON.stringify(DATA));
  next.runs = (next.runs || []).filter(r => keyOf(r) !== key);
  try { const v = await encrypt(KEY, next); v.updatedAt = new Date().toISOString(); await setDoc(REF, v); VAULT = v; DATA = next; if (QUEUE.some(q => q.id === key)) await saveQueue(QUEUE.filter(q => q.id !== key)); render(); }
  catch (e) { btn.textContent = 'Not deleted, try again'; }
}

async function saveRun(e) {
  e.preventDefault();
  const msg = (t, bad) => { const m = $('#fmsg'); m.hidden = false; m.textContent = t; m.className = 'msg' + (bad ? ' bad' : ''); };
  const CF = FORM_KIND === 'cf';
  const num = id => $(id).value ? Number($(id).value) : null;
  const garmin = $('#f-garmin').value.trim(), date = $('#f-date').value;
  if (garmin && !/^https:\/\/connect\.garmin\.com\/(modern|app)\/activity\/\d+/.test(garmin)) return msg('That doesn’t look like a Garmin Connect activity link.', true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !$('#f-date').validity.valid) return msg('Pick the date of the ' + (CF ? 'session.' : 'run.'), true);
  let w;
  if (CF) {
    const kv = $('#c-kcal').value, time = $('#c-time').value.trim();
    if (!garmin && !kv && !time) return msg('Add the Garmin link, or at least the calories or time.', true);
    if (time && !TIME_RE.test(time)) return msg('Write the time as mm:ss or h:mm:ss.', true);
    const kcal = kv ? Math.round(Number(kv)) : null;
    w = {runner: FORM_WHO, date, kind: 'cf', kcal, time: time || null, hrAvg: num('#c-hr'), hrMax: num('#c-hrmax'),
      effort: EFFORT, notes: $('#f-notes').value.trim() || null, garminUrl: garmin || null, status: garmin && kcal == null && !time ? 'pending' : 'entered', savedAt: new Date().toISOString()};
  } else {
    const kmv = $('#f-km').value, time = $('#f-time').value.trim();
    if (!garmin && !kmv && !time) return msg('Add the Garmin link, or at least the distance or time.', true);
    if (time && !TIME_RE.test(time)) return msg('Write the time as mm:ss or h:mm:ss.', true);
    const km = kmv ? Number(kmv) : null;
    w = {runner: FORM_WHO, date, km, time: time || null, pace: paceOf(km, time) || null, hrAvg: num('#f-hr'), hrMax: num('#f-hrmax'),
      effort: EFFORT, notes: $('#f-notes').value.trim() || null, garminUrl: garmin || null, status: garmin && km == null ? 'pending' : 'entered', savedAt: new Date().toISOString()};
  }
  if (!ONLINE) return msg('Not connected to the shared database, so this can’t be saved. Check your internet and reopen the app.', true);
  const qid = keyOf(w);
  const next = JSON.parse(JSON.stringify(DATA));
  const old = (next.runs || []).find(r => keyOf(r) === qid);
  if (old) { for (const k of Object.keys(w)) if (w[k] == null || w[k] === '') w[k] = old[k] ?? null;
    const has = CF ? w.kcal != null : w.km != null;
    if (has && (w.status === 'pending' || old.garminUrl)) w.status = 'imported';
    if (!CF) w.pace = paceOf(w.km, w.time) || w.pace;
    if (old.route && !CF) w.route = old.route; if (old.place) w.place = old.place; }
  next.runs = (next.runs || []).filter(r => r !== old);
  next.runs.push(w); next.runs.sort((a, b) => a.date < b.date ? -1 : 1);
  next.updated = new Date().toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
  $('.save').disabled = true; msg('Saving…');
  try {
    const v = await encrypt(KEY, next);
    v.updatedAt = new Date().toISOString();
    await setDoc(REF, v);
    VAULT = v; DATA = next; EFFORT = null; SHEET = false;
    const rest = QUEUE.filter(q => q.id !== qid);
    if (w.status === 'pending' && w.garminUrl) rest.push({id: qid, runner: w.runner, date: w.date, kind: CF ? 'cf' : 'run', garminUrl: w.garminUrl, status: 'pending', addedAt: new Date().toISOString()});
    if (rest.length !== QUEUE.length || w.status === 'pending') await saveQueue(rest);
    render();
    const what = CF ? 'CrossFit' : 'run';
    toast(w.status === 'pending' ? 'Saved ' + what + ' for ' + name(w.runner) + ' · waiting for Garmin import' : 'Saved ' + what + ' for ' + name(w.runner));
  } catch (err) {
    $('.save').disabled = false;
    msg('That wasn’t saved. Check your internet and try again.', true);
  }
}

async function saveQueue(items) {
  if (!QREF) return;
  try { await setDoc(QREF, {items, updatedAt: new Date().toISOString()}); QUEUE = items; } catch (e) { console.warn('queue', e); }
}
const qReady = q => q.kind === 'cf' ? (q.kcal != null || !!q.time) : q.km != null;
async function mergeQueue() {
  if (!KEY || !DATA || MERGING || !ONLINE) return;
  const filled = QUEUE.filter(q => q.status === 'filled' && qReady(q) && !MERGED.has(q.id + q.filledAt));
  if (!filled.length) return;
  MERGING = true;
  try {
    const next = JSON.parse(JSON.stringify(DATA));
    next.runs = next.runs || [];
    for (const q of filled) {
      const k = q.kind === 'cf' ? 'cf' : 'run';
      let r = next.runs.find(x => (x.runner || 'afonso') === q.runner && x.date === q.date && kindOf(x) === k);
      if (!r) { r = {runner: q.runner, date: q.date, garminUrl: q.garminUrl || null, effort: null, notes: null}; if (k === 'cf') r.kind = 'cf'; next.runs.push(r); }
      const hr = {hrAvg: q.hrAvg != null ? Number(q.hrAvg) : r.hrAvg ?? null, hrMax: q.hrMax != null ? Number(q.hrMax) : r.hrMax ?? null};
      if (k === 'cf') Object.assign(r, {kcal: q.kcal != null ? Math.round(Number(q.kcal)) : r.kcal ?? null, time: q.time || r.time || null}, hr, {status: 'imported'});
      else { Object.assign(r, {km: Number(q.km), time: q.time || r.time || null}, hr, {status: 'imported'}); r.pace = paceOf(r.km, r.time) || r.pace || null; const rt = parseRoute(q.route); if (rt) r.route = rt; }
      if (q.notes && !r.notes) r.notes = q.notes;
      if (q.place) r.place = String(q.place).slice(0, 80);
    }
    next.runs.sort((a, b) => a.date < b.date ? -1 : 1);
    next.updated = new Date().toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
    const v = await encrypt(KEY, next); v.updatedAt = new Date().toISOString();
    await setDoc(REF, v); VAULT = v; DATA = next;
    for (const q of filled) MERGED.add(q.id + q.filledAt);
    const ids = new Set(filled.map(q => q.id));
    await saveQueue(QUEUE.filter(q => !ids.has(q.id)));
    const a = document.activeElement;
    if (!(a && a.closest && a.closest('#rform') && a.matches('input,textarea'))) render();
  } catch (e) { console.warn('merge', e); }
  MERGING = false;
}

async function connect() {
  if (!FIREBASE_CONFIG || !FIREBASE_CONFIG.projectId) return;
  try {
    const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
    const { getFirestore, doc, getDoc, onSnapshot } = fs; setDoc = fs.setDoc;
    const app = initializeApp(FIREBASE_CONFIG);
    await signInAnonymously(getAuth(app));
    FS = getFirestore(app);
    REF = doc(FS, 'vault', 'main');
    const snap = await getDoc(REF);
    if (snap.exists()) VAULT = snap.data();
    else await setDoc(REF, Object.assign({}, SEED, {updatedAt: new Date().toISOString()}));
    ONLINE = true;
    QREF = doc(FS, 'queue', 'main');
    onSnapshot(QREF, q => { QUEUE = (q.exists() && Array.isArray(q.data().items)) ? q.data().items : []; mergeQueue(); }, () => {});
    onSnapshot(REF, async s => {
      if (!s.exists() || s.metadata.hasPendingWrites) return;
      const v = s.data();
      if (v.ct === VAULT.ct) return;
      VAULT = v;
      if (!KEY) return;
      try { DATA = await decrypt(KEY); } catch (e) { return; }
      const a = document.activeElement;
      if (a && a.closest && a.closest('#rform') && a.matches('input,textarea')) return;
      render();
    });
  } catch (e) { CONN_ERR = String(e && (e.code || e.message) || e).slice(0, 120); console.warn('Offline mode', e); }
}

(async () => {
  $('#root').className = ''; $('#root').innerHTML = '<main class="gate"><div class="gbox"><p class="kick">Loading…</p></div></main>';
  await connect();
  let saved = null; try { saved = sessionStorage.getItem('mx-ans') || localStorage.getItem('mx-ans'); } catch (e) {}
  if (saved) { try { const k = await deriveKey(saved); DATA = await decrypt(k); KEY = k; return render(); } catch (e) { try { localStorage.removeItem('mx-ans'); } catch (e2) {} } }
  gate();
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
