// Student progress for the class page: kept only in this browser (localStorage), one entry per class and project.
// It plugs into the same `backend` calls the study screens already use, so they work unchanged.
const key = (code, pid) => 'cs:' + code + ':' + pid;
const listeners = new Set();

export function readStats(code, pid) {
  try { return JSON.parse(localStorage.getItem(key(code, pid)) || '{}'); } catch { return {}; }
}
function writeStats(code, pid, items) {
  try { localStorage.setItem(key(code, pid), JSON.stringify(items)); } catch {}
  listeners.forEach((f) => f());
}
export function clearStats(code, pid) { writeStats(code, pid, {}); }

export function installLocalStats(backend) {
  backend.watchStats = (code, pid, cb) => {
    const run = () => cb(readStats(code, pid));
    listeners.add(run); run();
    return () => listeners.delete(run);
  };
  backend.saveResult = async (code, pid, k, right, fix = false) => {
    const items = readStats(code, pid);
    const it = (items[k] ||= { right: 0, wrong: 0 });
    it.last = right ? 'right' : 'wrong'; it.t = Date.now();
    if (right) it.right = (it.right || 0) + 1; else it.wrong = (it.wrong || 0) + 1;
    if (fix) it.wrong = Math.max(0, (it.wrong || 0) - 1);
    writeStats(code, pid, items);
  };
  backend.resetStats = async (code, pid) => { writeStats(code, pid, {}); };
}

// Days until a test date ("YYYY-MM-DD"), counted from today on this phone. null = no date.
export function daysLeft(testDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(testDate || ''));
  if (!m) return null;
  const a = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / 86400000);
}
export function dayLabel(n) {
  if (n == null) return '';
  if (n < 0) return 'Test date passed';
  if (n === 0) return 'Test today';
  return n === 1 ? '1 day left' : n + ' days left';
}
// Nearest upcoming test first, then projects without a date, then dates that have passed.
export function sortProjects(list, now = new Date()) {
  const rank = (p) => { const d = daysLeft(p.testDate, now); return d == null ? [1, 0] : d >= 0 ? [0, d] : [2, -d]; };
  return [...list].sort((x, y) => { const a = rank(x), b = rank(y); return a[0] - b[0] || a[1] - b[1] || String(x.name).localeCompare(String(y.name)); });
}
