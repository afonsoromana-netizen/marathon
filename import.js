import { FIREBASE_CONFIG } from './config.js?v=5';
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = s => document.querySelector(s);
let setDoc, QREF, ITEMS = [];
function draw() {
  const pend = ITEMS.filter(i => i.status === 'pending');
  $('#status').textContent = pend.length ? pend.length + ' run(s) waiting' : 'Nothing waiting.';
  $('#list').innerHTML = pend.map(i => `<form class="item" data-id="${esc(i.id)}">
    <div><b>${esc(i.runner === 'tiago' ? 'Tiago' : 'Afonso')}</b> · ${esc(i.date)}</div>
    ${/^https:\/\/connect\.garmin\.com\//.test(i.garminUrl || '') ? `<a href="${esc(i.garminUrl)}" target="_blank" rel="noopener">${esc(i.garminUrl)}</a>` : ''}
    <div class="grid">
      <label>Distance (km)<input name="km" type="number" step="0.01" min="0" max="60" required></label>
      <label>Time (mm:ss or h:mm:ss)<input name="time" type="text" pattern="^(\\d{1,2}:)?\\d{1,2}:\\d{2}$" required></label>
      <label>Avg HR<input name="hrAvg" type="number" min="40" max="230"></label>
      <label>Max HR<input name="hrMax" type="number" min="40" max="240"></label>
      <label class="wide">Note (optional)<input name="notes" type="text" maxlength="200"></label>
      <button type="submit">Save numbers</button>
      <span class="msg" hidden></span>
    </div></form>`).join('');
  document.querySelectorAll('form.item').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const d = new FormData(f), id = f.dataset.id, m = f.querySelector('.msg');
    const items = ITEMS.map(i => i.id !== id ? i : Object.assign({}, i, {
      km: Number(d.get('km')), time: String(d.get('time')).trim(),
      hrAvg: d.get('hrAvg') ? Number(d.get('hrAvg')) : null, hrMax: d.get('hrMax') ? Number(d.get('hrMax')) : null,
      notes: String(d.get('notes') || '').trim() || null, status: 'filled', filledAt: new Date().toISOString()}));
    try { await setDoc(QREF, {items, updatedAt: new Date().toISOString()}); m.hidden = false; m.textContent = 'Saved.'; }
    catch (err) { m.hidden = false; m.textContent = 'Not saved: ' + (err.code || err.message); }
  }));
}
(async () => {
  try {
    const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
    setDoc = fs.setDoc;
    const app = initializeApp(FIREBASE_CONFIG);
    await signInAnonymously(getAuth(app));
    QREF = fs.doc(fs.getFirestore(app), 'queue', 'main');
    fs.onSnapshot(QREF, s => { ITEMS = s.exists() && Array.isArray(s.data().items) ? s.data().items : []; draw(); },
      e => { $('#status').textContent = 'Can’t read the queue: ' + (e.code || e.message); });
  } catch (e) { $('#status').textContent = 'Not connected: ' + (e.code || e.message); }
})();
