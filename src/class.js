import { isMock } from './firebase.js';

const WORKER_URL = 'https://study-api.pasharussia77.workers.dev';
export const CLASS_PAGE = 'https://pasharussia77.github.io/study-app/class/';
export const classLink = (code) => CLASS_PAGE + '#' + code;
export const MOCK_PASSWORD = 'class-pass';
export const MOCK_DOOR = 'class-door';

const ls = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
export const getPw = () => ls.get('classPw');
export const savePw = (v) => ls.set('classPw', v);
export const forgetPw = () => ls.del('classPw');
export const doorPassed = () => ls.get('door') === '1';
export const markDoor = () => ls.set('door', '1');
// The door screen and the admin password are checked for real everywhere except the test copy (unless asked for with ?door=1).
export const doorNeeded = () => !isMock || new URLSearchParams(location.search).has('door');

function fail(message, status) { const e = new Error(message); e.status = status; return e; }

// A stand-in for the Worker, so the test copy of the app can try the whole class flow.
function mockServer() {
  const m = (window.__classMock ||= { n: 0, classes: {}, projects: {} });
  const sum = (p) => ({ id: p.id, name: p.name, testDate: p.testDate || '', archived: !!p.archived, updatedAt: p.updatedAt, cards: p.deck.length });
  const list = () => Object.values(m.classes).map((c) => { const ps = Object.values(m.projects[c.code] || {}); return { code: c.code, name: c.name, active: ps.filter((p) => !p.archived).length, archived: ps.filter((p) => p.archived).length }; }).sort((x, y) => x.name.localeCompare(y.name));
  return {
    door: (pw) => pw === MOCK_DOOR,
    admin(body) {
      if (body.password !== MOCK_PASSWORD) throw fail('Wrong password.', 401);
      if (body.action === 'classes') return { classes: list() };
      if (body.action === 'createClass') {
        const name = String(body.name || '').trim();
        if (!name) throw fail('The class needs a name.', 400);
        const code = 'abcde-fgh' + String(++m.n).padStart(2, '0');
        m.classes[code] = { code, name }; m.projects[code] = {};
        return { code, classes: list() };
      }
      const c = m.classes[body.code];
      if (!c) throw fail('Class not found.', 404);
      const ps = m.projects[c.code];
      if (body.action === 'renameClass') { c.name = String(body.name || '').trim() || c.name; return { classes: list() }; }
      if (body.action === 'deleteClass') { delete m.classes[c.code]; delete m.projects[c.code]; return { classes: list() }; }
      if (body.action === 'put') ps[body.project.id] = { ...JSON.parse(JSON.stringify(body.project)), testDate: body.project.testDate || '', archived: !!(ps[body.project.id] || {}).archived, updatedAt: Date.now() };
      if (body.action === 'remove') delete ps[body.id];
      if (body.action === 'date' && ps[body.id]) ps[body.id].testDate = body.testDate || '';
      if (body.action === 'archive' && ps[body.id]) ps[body.id].archived = body.archived !== false;
      return { code: c.code, name: c.name, projects: Object.values(ps).map(sum) };
    },
    read: (code) => { const c = m.classes[code]; return c ? { name: c.name, projects: Object.values(m.projects[code]).filter((p) => !p.archived) } : null; }
  };
}

export async function checkDoor(password) {
  if (isMock) return mockServer().door(password);
  try {
    const res = await fetch(WORKER_URL + '/door', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    return res.ok;
  } catch { throw fail('Could not reach the server. Check your internet connection.', 0); }
}

// Teacher calls. action: classes | createClass | renameClass | deleteClass | info | put | remove | date | archive.
export async function classAdmin(action, extra = {}, password = getPw()) {
  const body = { password, action, ...extra };
  if (isMock) return mockServer().admin(JSON.parse(JSON.stringify(body)));
  let res;
  try { res = await fetch(WORKER_URL + '/class/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw fail('Could not reach the server. Check your internet connection.', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(res.status === 401 ? 'Wrong password.' : (data.error || 'The class server had a problem.'), res.status);
  return data;
}

// Students: the projects of one class.
export async function classRead(code) {
  if (isMock) { const d = mockServer().read(code); if (!d) throw fail('Class not found.', 404); return d; }
  let res;
  try { res = await fetch(WORKER_URL + '/class/read?c=' + encodeURIComponent(code), { cache: 'no-store' }); }
  catch { throw fail('Could not reach the server. Check your internet connection.', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(res.status === 404 ? 'Class not found.' : 'The class could not be loaded.', res.status);
  return data;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export async function shareLink(title, text, url) {
  // Inside the Android app the browser share menu does not exist, so the app's own bridge opens the phone's share menu.
  try {
    if (typeof window !== 'undefined' && window.StudyBuddyApp && typeof window.StudyBuddyApp.shareText === 'function') {
      window.StudyBuddyApp.shareText(title, text + '\n' + url);
      return 'shared';
    }
  } catch {}
  if (navigator.share) { try { await navigator.share({ title, text, url }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; } }
  return (await copyText(url)) ? 'copied' : 'failed';
}

// A QR code for the link as an SVG string. The QR library loads only when it is needed.
export async function qrSvg(link) {
  const mod = await import('qrcode-generator');
  const q = (mod.default || mod)(0, 'M'); q.addData(link); q.make();
  return q.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
}

// Saves that QR code as a picture (PNG) the admin can attach to an email.
export async function saveQrPicture(link, fileName) {
  const svg = await qrSvg(link);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = c.height = 800;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 800); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 800, 800);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return true;
  } catch { return false; } finally { URL.revokeObjectURL(url); }
}
