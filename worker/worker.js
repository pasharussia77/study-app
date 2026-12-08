// Family Study API: keeps the OpenAI key off the phones.
// Secrets/variables are set in the Cloudflare dashboard, never in this file:
//   OPENAI_API_KEY (secret)  BRAIN_MODEL (optional, default gpt-5.6-luna)  REASONING_EFFORT (optional, default low)
//   TTS_MODEL (optional, default gpt-4o-mini-tts)  TTS_VOICE (optional, default sage)  TTS_STYLE (optional)
//   STT_MODEL (optional, default gpt-transcribe)  STT_FALLBACK_MODEL (optional, default gpt-4o-mini-transcribe)
//   GITHUB_TOKEN (secret): saves diagnostic reports to the "reports" branch of the app's repo
//   GOOGLE_VISION_KEY (secret): reads where each word sits on a photo (Google Cloud Vision, document text mode)
//   DOOR_CODE (secret): the code a new phone types before joining or starting a family. Can be shared with friends.
//   ADMIN_PASSWORD (secret): only the family admins. The only thing that can create or change classes.
//   CLASS (KV namespace binding): holds the class projects that students read in StudyBuddy Class Edition
//   APPROVED_FAMILIES (variable, optional): family codes allowed to use the AI, separated by commas. Empty = every real family.

const ALLOWED_ORIGINS = ['https://pasharussia77.github.io'];
const FIREBASE_PROJECT = 'family-study-94e10';
const DEFAULT_MODEL = 'gpt-5.6-luna';
const MAX_BODY_BYTES = 8_000_000; // photos are sent as compressed data URLs
const MAX_MESSAGES = 40;
const MAX_OUTPUT_TOKENS = 4000;
const MAX_TTS_CHARS = 1500;
const MAX_AUDIO_BYTES = 6_000_000;
const MAX_REPORT_CHARS = 1_500_000;
const MAX_VISION_CHARS = 7_000_000; // a photo as base64 text
const REPORT_REPO = 'pasharussia77/study-app';
const REPORT_BRANCH = 'reports';
const MAX_CLASS_PROJECT_CHARS = 900_000;
const MAX_CLASS_TOTAL_CHARS = 8_000_000;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const verified = new Map(); // "code:token-tail" -> expiry time (ms)
const VERIFY_TTL_MS = 5 * 60 * 1000;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Family-Code',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...(origin ? cors(origin) : {}) }
  });
}

// The caller must hold a real Firebase sign-in AND know a real family code.
// We prove both by reading that family's document with the caller's own token.
async function familyIsValid(code, token) {
  if (!/^[a-z0-9-]{6,60}$/.test(code || '') || !token) return false;
  const key = code + ':' + token.slice(-24);
  const hit = verified.get(key);
  if (hit && hit > Date.now()) return true;
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/families/${code}`;
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (!res.ok) return false;
  if (verified.size > 500) verified.clear();
  verified.set(key, Date.now() + VERIFY_TTL_MS);
  return true;
}

// ---------- Class Edition: the teacher's classes, readable by anyone with that class's code ----------
function samePassword(given, real) {
  if (!real || typeof given !== 'string' || given.length !== real.length) return false;
  let diff = 0;
  for (let i = 0; i < real.length; i++) diff |= given.charCodeAt(i) ^ real.charCodeAt(i);
  return diff === 0;
}
function newClassCode() {
  const b = crypto.getRandomValues(new Uint8Array(10));
  const c = Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
  return c.slice(0, 5) + '-' + c.slice(5);
}
const CODE_RE = /^[a-z0-9]{5}-[a-z0-9]{5}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const classKey = (code) => 'c:' + code;
const getIndex = async (env) => (await env.CLASS.get('classes', 'json')) || { classes: {} };
const getClass = async (env, code) => (await env.CLASS.get(classKey(code), 'json')) || { projects: {} };
const summary = (p) => ({ id: p.id, name: p.name, testDate: p.testDate || '', archived: !!p.archived, updatedAt: p.updatedAt, cards: (p.deck || []).length });

// The door code: lets a new phone join or start a family. Can be shared with friends.
async function handleDoor(request, env, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400, origin); }
  if (!env.DOOR_CODE) return json({ error: 'The server has no DOOR_CODE yet.' }, 500, origin);
  if (!samePassword(body && body.password, env.DOOR_CODE)) {
    await new Promise((r) => setTimeout(r, 400));
    return json({ ok: false }, 401, origin);
  }
  return json({ ok: true }, 200, origin);
}

// Students: read only. Needs the class code from the link. Archived projects are hidden.
async function handleClassRead(url, env, origin) {
  if (!env.CLASS) return json({ error: 'Class storage is not set up.' }, 500, origin);
  const code = (url.searchParams.get('c') || '').toLowerCase();
  if (!CODE_RE.test(code)) return json({ error: 'Class not found.' }, 404, origin);
  const meta = (await getIndex(env)).classes[code];
  if (!meta) return json({ error: 'Class not found.' }, 404, origin);
  const data = await getClass(env, code);
  const res = json({ name: meta.name, projects: Object.values(data.projects || {}).filter((p) => !p.archived).map(({ archived, ...p }) => p) }, 200, origin); // eslint-disable-line no-unused-vars
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

// Teacher: needs the admin password.
async function handleClassAdmin(request, env, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400, origin); }
  if (!env.CLASS) return json({ error: 'Class storage is not set up.' }, 500, origin);
  if (!env.ADMIN_PASSWORD) return json({ error: 'The server has no ADMIN_PASSWORD yet.' }, 500, origin);
  if (!samePassword(body && body.password, env.ADMIN_PASSWORD)) {
    await new Promise((r) => setTimeout(r, 400));
    return json({ error: 'Wrong password.' }, 401, origin);
  }
  const index = await getIndex(env);
  const list = async () => {
    const out = [];
    for (const c of Object.values(index.classes)) {
      const ps = Object.values((await getClass(env, c.code)).projects || {});
      out.push({ code: c.code, name: c.name, active: ps.filter((p) => !p.archived).length, archived: ps.filter((p) => p.archived).length });
    }
    return out.sort((x, y) => x.name.localeCompare(y.name));
  };
  const action = body.action;
  if (action === 'classes') return json({ classes: await list() }, 200, origin);
  if (action === 'createClass') {
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return json({ error: 'The class needs a name.' }, 400, origin);
    if (Object.keys(index.classes).length >= 30) return json({ error: 'That is the most classes allowed.' }, 400, origin);
    let code = newClassCode();
    while (index.classes[code]) code = newClassCode();
    index.classes[code] = { code, name, createdAt: Date.now() };
    await env.CLASS.put('classes', JSON.stringify(index));
    return json({ code, classes: await list() }, 200, origin);
  }
  const code = String(body.code || '').toLowerCase();
  const meta = index.classes[code];
  if (!CODE_RE.test(code) || !meta) return json({ error: 'Class not found.' }, 404, origin);
  if (action === 'renameClass') {
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return json({ error: 'The class needs a name.' }, 400, origin);
    meta.name = name;
    await env.CLASS.put('classes', JSON.stringify(index));
    return json({ classes: await list() }, 200, origin);
  }
  if (action === 'deleteClass') {
    delete index.classes[code];
    await env.CLASS.put('classes', JSON.stringify(index));
    await env.CLASS.delete(classKey(code));
    return json({ classes: await list() }, 200, origin);
  }
  const data = await getClass(env, code);
  data.projects ||= {};
  const reply = () => json({ code, name: meta.name, projects: Object.values(data.projects).map(summary) }, 200, origin);
  const save = async () => {
    const text = JSON.stringify(data);
    if (text.length > MAX_CLASS_TOTAL_CHARS) return false;
    await env.CLASS.put(classKey(code), text);
    return true;
  };
  if (action === 'info') return reply();
  if (action === 'put') {
    const p = body.project;
    const idOk = p && typeof p.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(p.id);
    if (!idOk || typeof p.name !== 'string' || !Array.isArray(p.deck)) return json({ error: 'Invalid project.' }, 400, origin);
    const before = data.projects[p.id];
    const clean = { id: p.id, name: p.name.slice(0, 120), kind: p.kind === 'reading' ? 'reading' : 'questions', testDate: DATE_RE.test(p.testDate || '') ? p.testDate : '', archived: before ? !!before.archived : false, deck: p.deck, lines: Array.isArray(p.lines) ? p.lines : [], updatedAt: Date.now() };
    if (JSON.stringify(clean).length > MAX_CLASS_PROJECT_CHARS) return json({ error: 'This project is too big for the class.' }, 413, origin);
    data.projects[p.id] = clean;
    if (!(await save())) { if (before) data.projects[p.id] = before; else delete data.projects[p.id]; return json({ error: 'The class is full.' }, 413, origin); }
    return reply();
  }
  const id = String(body.id || '');
  if (action === 'remove') { delete data.projects[id]; await save(); return reply(); }
  if (action === 'date') {
    const p = data.projects[id];
    if (p) { p.testDate = DATE_RE.test(body.testDate || '') ? body.testDate : ''; p.updatedAt = Date.now(); await save(); }
    return reply();
  }
  if (action === 'archive') {
    const p = data.projects[id];
    if (p) { p.archived = body.archived !== false; p.updatedAt = Date.now(); await save(); }
    return reply();
  }
  return json({ error: 'Unknown action.' }, 400, origin);
}

function validMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return false;
  return messages.every((m) => {
    if (!m || !['system', 'user', 'assistant'].includes(m.role)) return false;
    if (typeof m.content === 'string') return m.content.length < 60000;
    if (!Array.isArray(m.content)) return false;
    return m.content.every((p) =>
      (p.type === 'text' && typeof p.text === 'string' && p.text.length < 60000) ||
      (p.type === 'image_url' && typeof p.image_url?.url === 'string' && p.image_url.url.startsWith('data:image/')));
  });
}

async function handleChat(request, env, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400, origin); }
  if (!validMessages(body.messages)) return json({ error: 'Invalid messages.' }, 400, origin);
  const payload = {
    model: env.BRAIN_MODEL || DEFAULT_MODEL,
    messages: body.messages,
    max_completion_tokens: Math.min(Math.max(parseInt(body.maxTokens, 10) || 2000, 100), MAX_OUTPUT_TOKENS),
    // The app may ask for no reasoning (faster) on quick tasks such as the voice tutor.
    reasoning_effort: ['none', 'low'].includes(body.effort) ? body.effort : (env.REASONING_EFFORT || 'low')
  };
  if (body.json) payload.response_format = { type: 'json_object' };
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.OPENAI_API_KEY },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: data?.error?.message || 'The AI service returned an error.' }, 502, origin);
  return json({ text: data.choices?.[0]?.message?.content ?? '', usage: data.usage || null }, 200, origin);
}

const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'];
const DEFAULT_STYLE = 'Speak in a calm, gentle, warm and patient tone, like a kind teacher who has all the time in the world. Use a soft, friendly intonation and a relaxed, unhurried rhythm with natural pauses. Questions should sound curious and inviting, never like a demand. Never sound stern, strict, rushed or impatient.';

// Text to speech: returns an mp3 of what the tutor says.
async function handleTts(request, env, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400, origin); }
  const text = String((body && body.text) || '').trim();
  if (!text || text.length > MAX_TTS_CHARS) return json({ error: 'Invalid text.' }, 400, origin);
  const model = env.TTS_MODEL || 'gpt-4o-mini-tts';
  const voice = VOICES.includes(body.voice) ? body.voice : (env.TTS_VOICE || 'sage');
  const payload = { model, voice, input: text, response_format: 'mp3' };
  const speed = Number(body.speed);
  if (speed >= 0.8 && speed <= 1.1 && speed !== 1) payload.speed = speed;
  if (model.startsWith('gpt-4o')) payload.instructions = env.TTS_STYLE || DEFAULT_STYLE;
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.OPENAI_API_KEY },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    return json({ error: (d && d.error && d.error.message) || 'The voice service returned an error.' }, 502, origin);
  }
  return new Response(res.body, { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', ...cors(origin) } });
}

const hint = (s, max) => String(s == null ? '' : s).replace(/[<>\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

async function transcribeOnce(env, model, file, keywords, prompt) {
  const out = new FormData();
  out.append('file', file, file.name || 'answer.webm');
  out.append('model', model);
  if (model.startsWith('gpt-transcribe')) {
    out.append('languages[]', 'en');
    keywords.forEach((k) => out.append('keywords[]', k));
  } else {
    out.append('language', 'en');
    out.append('response_format', 'json');
  }
  if (prompt) out.append('prompt', prompt);
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY }, body: out
  });
  return { res, data: await res.json().catch(() => ({})) };
}

// Speech to text: takes a short recording (and hints about the words to expect), returns what was said.
async function handleStt(request, env, origin) {
  let form;
  try { form = await request.formData(); } catch { return json({ error: 'Invalid upload.' }, 400, origin); }
  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size || file.size > MAX_AUDIO_BYTES) return json({ error: 'Invalid audio.' }, 400, origin);
  let keywords = [];
  try { keywords = JSON.parse(String(form.get('keywords') || '[]')); } catch { keywords = []; }
  keywords = (Array.isArray(keywords) ? keywords : []).map((k) => hint(k, 40)).filter(Boolean).slice(0, 50);
  const prompt = hint(form.get('prompt'), 400);
  let model = env.STT_MODEL || 'gpt-transcribe';
  let { res, data } = await transcribeOnce(env, model, file, keywords, prompt);
  // If the newer model is not available to this account, fall back to the older one once.
  const message = (data && data.error && data.error.message) || '';
  if (!res.ok && (res.status === 400 || res.status === 404) && model.startsWith('gpt-transcribe') && /model|not found|access|unsupported|parameter/i.test(message)) {
    model = env.STT_FALLBACK_MODEL || 'gpt-4o-mini-transcribe';
    ({ res, data } = await transcribeOnce(env, model, file, keywords, prompt));
  }
  if (!res.ok) return json({ error: (data && data.error && data.error.message) || 'The speech service returned an error.' }, 502, origin);
  return json({ text: (data && data.text) || '', model, languages: (data && data.languages) || null }, 200, origin);
}

// Saves a diagnostic report as a text file on the reports branch, so Claude can read it from GitHub.
function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function handleReport(request, env, origin) {
  if (!env.GITHUB_TOKEN) return json({ error: 'The server is missing its GitHub token.' }, 500, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400, origin); }
  const text = typeof body.text === 'string' ? body.text : '';
  if (!text || text.length > MAX_REPORT_CHARS) return json({ error: 'Invalid report.' }, 400, origin);
  const slug = String(body.name || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'report';
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/:/g, '-').replace('T', '_');
  const path = `reports/${stamp}_${slug}.txt`;
  const res = await fetch(`https://api.github.com/repos/${REPORT_REPO}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'study-api', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'report ' + stamp, content: toBase64(text), branch: REPORT_BRANCH })
  });
  if (!res.ok) return json({ error: `GitHub did not save the report (${res.status}). The token may have expired.` }, 502, origin);
  return json({ ok: true, path }, 200, origin);
}

// Google Cloud Vision: one photo in, every word with its four corners out (the phone turns them into lines).
// Each word: { t: text, v: [x0,y0,x1,y1,x2,y2,x3,y3] in photo pixels, b: 'L' when a line ends after it }.
function visionWords(resp) {
  const words = [];
  const pages = (resp && resp.fullTextAnnotation && resp.fullTextAnnotation.pages) || [];
  for (const pg of pages) for (const bl of pg.blocks || []) for (const pa of bl.paragraphs || []) for (const w of pa.words || []) {
    const sy = w.symbols || [];
    const t = sy.map((x) => x.text || '').join('');
    const vs = (w.boundingBox && w.boundingBox.vertices) || [];
    if (!t || vs.length < 4) continue;
    const last = sy.length ? sy[sy.length - 1] : null;
    const br = last && last.property && last.property.detectedBreak && last.property.detectedBreak.type;
    words.push({ t, v: vs.slice(0, 4).flatMap((q) => [q.x || 0, q.y || 0]), b: br === 'LINE_BREAK' || br === 'EOL_SURE_SPACE' ? 'L' : '' });
  }
  const pg0 = pages[0] || {};
  return { words, W: pg0.width || 0, H: pg0.height || 0 };
}
async function handleVision(request, env, origin) {
  if (!env.GOOGLE_VISION_KEY) return json({ error: 'The server is missing its Google Vision key.' }, 500, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400, origin); }
  const image = typeof body.image === 'string' ? body.image : '';
  if (!image || image.length > MAX_VISION_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: 'Invalid photo.' }, 400, origin);
  const res = await fetch('https://vision.googleapis.com/v1/images:annotate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GOOGLE_VISION_KEY },
    body: JSON.stringify({ requests: [{ image: { content: image }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['en'] } }] })
  });
  const data = await res.json().catch(() => ({}));
  const one = data && data.responses && data.responses[0];
  if (!res.ok || !one || one.error) {
    const msg = (data && data.error && data.error.message) || (one && one.error && one.error.message) || 'Google Vision returned an error.';
    return json({ error: String(msg).slice(0, 200) }, 502, origin);
  }
  return json(visionWords(one), 200, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const originOk = origin && ALLOWED_ORIGINS.includes(origin);

    if (request.method === 'OPTIONS') {
      return originOk ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    }
    if (url.pathname === '/health') {
      return json({ ok: true, hasKey: !!env.OPENAI_API_KEY, model: env.BRAIN_MODEL || DEFAULT_MODEL }, 200, originOk ? origin : null);
    }
    if (!originOk) return json({ error: 'Not allowed.' }, 403, null);

    // These need no family sign-in: students read the class, the teacher uses the password.
    if (url.pathname === '/class/read' && request.method === 'GET') return handleClassRead(url, env, origin);
    if (request.method === 'POST' && (url.pathname === '/door' || url.pathname === '/class/admin')) {
      if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) return json({ error: 'Too large.' }, 413, origin);
      return url.pathname === '/door' ? handleDoor(request, env, origin) : handleClassAdmin(request, env, origin);
    }
    if (!env.OPENAI_API_KEY) return json({ error: 'The server is missing its OpenAI key.' }, 500, origin);

    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const code = (request.headers.get('X-Family-Code') || '').toLowerCase();
    if (!(await familyIsValid(code, token).catch(() => false))) return json({ error: 'Family not recognized.' }, 401, origin);
    // Only approved families may use the AI (when the list is set), so a stranger's new family costs nothing.
    if (env.APPROVED_FAMILIES && env.APPROVED_FAMILIES.trim()) {
      const ok = env.APPROVED_FAMILIES.toLowerCase().split(/[\s,]+/).filter(Boolean).includes(code);
      if (!ok) return json({ error: 'This family is not approved to use the AI helper.' }, 403, origin);
    }

    if (request.method === 'POST') {
      if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) return json({ error: 'Too large.' }, 413, origin);
      if (url.pathname === '/chat') return handleChat(request, env, origin);
      if (url.pathname === '/tts') return handleTts(request, env, origin);
      if (url.pathname === '/stt') return handleStt(request, env, origin);
      if (url.pathname === '/report') return handleReport(request, env, origin);
      if (url.pathname === '/vision') return handleVision(request, env, origin);
    }
    return json({ error: 'Not found.' }, 404, origin);
  }
};
