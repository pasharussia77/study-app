import worker from './worker.js';
const ORIGIN = 'https://pasharussia77.github.io';
const env = { OPENAI_API_KEY: 'sk-test-123' };
let calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  if (String(url).includes('firestore.googleapis.com')) {
    const ok = String(url).endsWith('/families/good-code-123') && init.headers.Authorization === 'Bearer goodtoken-aaaaaaaaaaaaaaaaaaaaaa';
    return new Response('{}', { status: ok ? 200 : 403 });
  }
  if (String(url).includes('/audio/speech')) return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  if (String(url).includes('/audio/transcriptions')) {
    const m = init.body.get('model');
    if (globalThis.__sttFailPrimary && m === 'gpt-transcribe') return new Response(JSON.stringify({ error: { message: 'The model `gpt-transcribe` does not exist or you do not have access to it.' } }), { status: 404 });
    return new Response(JSON.stringify({ text: 'it is a small furry pet', languages: [{ code: 'en' }] }), { status: 200 });
  }
  if (String(url).includes('vision.googleapis.com')) {
    if (init.headers['x-goog-api-key'] !== 'gv-good') return new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 });
    const sym = (text, br) => ({ text, ...(br ? { property: { detectedBreak: { type: br } } } : {}) });
    const v = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
    return new Response(JSON.stringify({ responses: [{ fullTextAnnotation: { pages: [{ width: 800, height: 600, blocks: [{ paragraphs: [{ words: [
      { boundingBox: { vertices: v(10, 20, 30, 12) }, symbols: [sym('I'), sym('I', 'SPACE')] },
      { boundingBox: { vertices: v(60, 20, 40, 12) }, symbols: [sym('Hi'), sym('!', 'LINE_BREAK')] }] }] }] }] } }] }), { status: 200 });
  }
  if (String(url).includes('api.github.com')) return new Response('{}', { status: init.headers.Authorization === 'Bearer gh-good' ? 201 : 401 });
  if (String(url).includes('api.openai.com')) return new Response(JSON.stringify({ choices: [{ message: { content: 'hi there' } }], usage: { total_tokens: 5 } }), { status: 200 });
  throw new Error('unexpected ' + url);
};
const req = (path, { method = 'POST', origin = ORIGIN, headers = {}, body } = {}) =>
  new Request('https://api.test' + path, { method, headers: { ...(origin ? { Origin: origin } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const good = { Authorization: 'Bearer goodtoken-aaaaaaaaaaaaaaaaaaaaaa', 'X-Family-Code': 'good-code-123', 'Content-Type': 'application/json' };
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL', name)); };

let r = await worker.fetch(req('/chat', { method: 'OPTIONS' }), env); check('preflight ok', r.status === 204 && r.headers.get('Access-Control-Allow-Origin') === ORIGIN);
r = await worker.fetch(req('/chat', { method: 'OPTIONS', origin: 'https://evil.example' }), env); check('preflight blocks other origin', r.status === 403);
r = await worker.fetch(req('/chat', { origin: 'https://evil.example', headers: good, body: { messages: [{ role: 'user', content: 'x' }] } }), env); check('blocks other origin', r.status === 403);
r = await worker.fetch(req('/health', { method: 'GET' }), env); let j = await r.json(); check('health', r.status === 200 && j.hasKey === true && j.model === 'gpt-5.6-luna' && !JSON.stringify(j).includes('sk-test'));
r = await worker.fetch(req('/chat', { body: { messages: [{ role: 'user', content: 'x' }] } }), env); check('no auth 401', r.status === 401);
r = await worker.fetch(req('/chat', { headers: { ...good, 'X-Family-Code': 'wrong-code-999' }, body: { messages: [{ role: 'user', content: 'x' }] } }), env); check('wrong family 401', r.status === 401);
r = await worker.fetch(req('/chat', { headers: { ...good, Authorization: 'Bearer badtoken-aaaaaaaaaaaaaaaaaaaaaaaa' }, body: { messages: [{ role: 'user', content: 'x' }] } }), env); check('bad token 401', r.status === 401);
calls = [];
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'hello' }], maxTokens: 999999, json: true } }), env); j = await r.json();
check('valid chat 200', r.status === 200 && j.text === 'hi there');
const oa = calls.find((c) => c.url.includes('openai')); const sent = JSON.parse(oa.init.body);
check('uses key', oa.init.headers.Authorization === 'Bearer sk-test-123');
check('model default', sent.model === 'gpt-5.6-luna'); check('token cap', sent.max_completion_tokens === 4000);
check('json mode', sent.response_format?.type === 'json_object'); check('effort low', sent.reasoning_effort === 'low');
check('key not in response', !JSON.stringify(j).includes('sk-test'));
calls = [];
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'again' }] } }), { ...env, BRAIN_MODEL: 'other-model' });
check('cached family check (no 2nd firestore call)', !calls.some((c) => c.url.includes('firestore')));
check('env model override', JSON.parse(calls.find((c) => c.url.includes('openai')).init.body).model === 'other-model');
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://evil.example/x.png' } }] }] } }), env); check('rejects remote image url', r.status === 400);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: [{ type: 'text', text: 'read this' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } }] }] } }), env); check('accepts data image', r.status === 200);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'hacker', content: 'x' }] } }), env); check('rejects bad role', r.status === 400);
r = await worker.fetch(req('/chat', { headers: good, body: { nope: 1 } }), env); check('rejects missing messages', r.status === 400);
r = await worker.fetch(req('/other', { headers: good, body: {} }), env); check('404 unknown path', r.status === 404);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'x' }] } }), {}); check('missing key 500', r.status === 500);
// ---- optional reasoning effort ----
calls = [];
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'quick' }], effort: 'none' } }), env);
check('effort none passes', JSON.parse(calls.find((c) => c.url.includes('openai')).init.body).reasoning_effort === 'none');
calls = [];
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'quick' }], effort: 'xhigh' } }), env);
check('other efforts are ignored', JSON.parse(calls.find((c) => c.url.includes('openai')).init.body).reasoning_effort === 'low');
calls = [];
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'quick' }] } }), { ...env, REASONING_EFFORT: 'none' });
check('env effort still the default', JSON.parse(calls.find((c) => c.url.includes('openai')).init.body).reasoning_effort === 'none');

// ---- voice: text to speech and speech to text ----
calls = [];
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'Hello there, nice work!' } }), env);
check('tts 200 audio', r.status === 200 && r.headers.get('content-type') === 'audio/mpeg' && (await r.arrayBuffer()).byteLength === 4);
let sp = JSON.parse(calls.find((c) => c.url.includes('/audio/speech')).init.body);
check('tts uses key', calls.find((c) => c.url.includes('/audio/speech')).init.headers.Authorization === 'Bearer sk-test-123');
check('tts defaults: calm voice and gentle style', sp.model === 'gpt-4o-mini-tts' && sp.voice === 'sage' && sp.response_format === 'mp3' && sp.input === 'Hello there, nice work!' && /calm, gentle, warm and patient/.test(sp.instructions) && /Never sound stern/.test(sp.instructions) && sp.speed === undefined);
const lastSpeech = () => JSON.parse(calls.filter((c) => c.url.includes('/audio/speech')).pop().init.body);
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'Hi', voice: 'marin', speed: 0.9 } }), env); sp = lastSpeech();
check('tts accepts a listed voice and a gentle speed', sp.voice === 'marin' && sp.speed === 0.9);
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'Hi', voice: 'evil-voice', speed: 3 } }), env); sp = lastSpeech();
check('tts ignores unknown voice and extreme speed', sp.voice === 'sage' && sp.speed === undefined);
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'Hi' } }), { ...env, TTS_VOICE: 'cedar', TTS_STYLE: 'Be brief.' }); sp = lastSpeech();
check('tts env overrides', sp.voice === 'cedar' && sp.instructions === 'Be brief.');
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'Hi' } }), { ...env, TTS_MODEL: 'tts-1', TTS_VOICE: 'nova' }); sp = lastSpeech();
check('tts older model: no instructions', sp.model === 'tts-1' && sp.voice === 'nova' && sp.instructions === undefined);
check('tts audio keys not leaked', !(await r.clone().text()).includes('sk-test'));
r = await worker.fetch(req('/tts', { headers: good, body: { text: '' } }), env); check('tts rejects empty', r.status === 400);
r = await worker.fetch(req('/tts', { headers: good, body: { text: 'x'.repeat(1501) } }), env); check('tts rejects long', r.status === 400);
r = await worker.fetch(req('/tts', { origin: 'https://evil.example', headers: good, body: { text: 'Hi' } }), env); check('tts blocks other origin', r.status === 403);
r = await worker.fetch(req('/tts', { headers: { ...good, 'X-Family-Code': 'wrong-code-999' }, body: { text: 'Hi' } }), env); check('tts needs family', r.status === 401);

const audioReq = (headers, file, extra = {}) => { const f = new FormData(); if (file !== null) f.append('file', file, 'answer.webm'); Object.entries(extra).forEach(([k, v]) => f.append(k, v)); return new Request('https://api.test/stt', { method: 'POST', headers: { Origin: ORIGIN, ...headers }, body: f }); };
const { 'Content-Type': _ct, ...goodNoType } = good;
const sttCall = () => calls.filter((c) => c.url.includes('/audio/transcriptions')).pop();
const audio = () => new Blob([new Uint8Array(200)], { type: 'audio/webm' });
calls = [];
r = await worker.fetch(audioReq(goodNoType, audio(), { keywords: JSON.stringify(['giraffe', 'elephant', '<b>penguin</b>', 'line\nbreak', '']), prompt: 'A student is answering study questions out loud in English.' }), env); j = await r.json();
check('stt 200 text, model and languages', r.status === 200 && j.text === 'it is a small furry pet' && j.model === 'gpt-transcribe' && j.languages[0].code === 'en');
let body = sttCall().init.body;
check('stt uses key and the newer model', sttCall().init.headers.Authorization === 'Bearer sk-test-123' && body.get('model') === 'gpt-transcribe' && body.get('file').size === 200);
check('stt sends languages[] (never the old language field) and no response_format', body.getAll('languages[]').join() === 'en' && body.get('language') === null && body.get('response_format') === null);
check('stt sends cleaned keywords', body.getAll('keywords[]').join('|') === 'giraffe|elephant|b penguin /b|line break');
check('stt keywords hold no angle brackets or line breaks', body.getAll('keywords[]').every((k) => !/[<>\r\n]/.test(k)));
check('stt sends the prompt', body.get('prompt') === 'A student is answering study questions out loud in English.');
r = await worker.fetch(audioReq(goodNoType, audio(), { keywords: JSON.stringify(Array.from({ length: 80 }, (_, i) => 'word' + i)) }), env); body = sttCall().init.body;
check('stt caps the keyword list', body.getAll('keywords[]').length === 50);
r = await worker.fetch(audioReq(goodNoType, audio(), { keywords: 'not json', prompt: 'x'.repeat(900) }), env); body = sttCall().init.body;
check('stt survives bad keywords and trims a long prompt', r.status === 200 && body.getAll('keywords[]').length === 0 && body.get('prompt').length === 400);
globalThis.__sttFailPrimary = true; calls = [];
r = await worker.fetch(audioReq(goodNoType, audio(), { keywords: JSON.stringify(['giraffe']) }), env); j = await r.json();
const sttCalls = calls.filter((c) => c.url.includes('/audio/transcriptions'));
check('stt falls back to the older model when the new one is not available', r.status === 200 && j.model === 'gpt-4o-mini-transcribe' && sttCalls.length === 2 && sttCalls[1].init.body.get('language') === 'en' && sttCalls[1].init.body.get('languages[]') === null && sttCalls[1].init.body.get('response_format') === 'json');
globalThis.__sttFailPrimary = false; calls = [];
r = await worker.fetch(audioReq(goodNoType, audio()), { ...env, STT_MODEL: 'gpt-4o-mini-transcribe' }); j = await r.json(); body = sttCall().init.body;
check('stt env model override uses the old-style language field', j.model === 'gpt-4o-mini-transcribe' && body.get('language') === 'en' && body.get('languages[]') === null);
r = await worker.fetch(audioReq(goodNoType, null), env); check('stt rejects no file', r.status === 400);
r = await worker.fetch(audioReq(goodNoType, new Blob([])), env); check('stt rejects empty file', r.status === 400);
r = await worker.fetch(audioReq(goodNoType, new Blob([new Uint8Array(6_000_001)])), env); check('stt rejects huge file', r.status === 400);
r = await worker.fetch(audioReq({ ...goodNoType, 'X-Family-Code': 'wrong-code-999' }, new Blob([new Uint8Array(10)])), env); check('stt needs family', r.status === 401);
r = await worker.fetch(new Request('https://api.test/stt', { method: 'POST', headers: { Origin: ORIGIN, ...good }, body: 'not a form' }), env); check('stt rejects non-form', r.status === 400);

calls = [];
r = await worker.fetch(req('/report', { headers: good, body: { name: 'Chapter 5 – notes', text: 'Report ✓ é' } }), { ...env, GITHUB_TOKEN: 'gh-good' }); j = await r.json();
const gh = calls.find((c) => c.url.includes('api.github.com')); const ghb = gh && JSON.parse(gh.init.body);
check('report saved to the reports branch', r.status === 200 && /^reports\/\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_chapter-5-notes\.txt$/.test(j.path) && ghb.branch === 'reports' && new TextDecoder().decode(Uint8Array.from(atob(ghb.content), (c) => c.charCodeAt(0))) === 'Report ✓ é');
check('report token not in response', !JSON.stringify(j).includes('gh-good'));
r = await worker.fetch(req('/report', { headers: good, body: { name: 'x', text: 'y' } }), env); check('report without token says so', r.status === 500);
r = await worker.fetch(req('/report', { headers: good, body: { name: 'x', text: 'y' } }), { ...env, GITHUB_TOKEN: 'gh-bad' }); check('report with a bad token fails clearly', r.status === 502);
r = await worker.fetch(req('/report', { headers: good, body: { name: 'x', text: '' } }), { ...env, GITHUB_TOKEN: 'gh-good' }); check('empty report rejected', r.status === 400);
r = await worker.fetch(req('/report', { headers: { ...good, 'X-Family-Code': 'wrong-code-999' }, body: { name: 'x', text: 'y' } }), { ...env, GITHUB_TOKEN: 'gh-good' }); check('report needs family', r.status === 401);
r = await worker.fetch(req('/vision', { headers: good, body: { image: 'AAAA' } }), env); check('vision without key says so', r.status === 500);
r = await worker.fetch(req('/vision', { headers: good, body: { image: 'AAAA' } }), { ...env, GOOGLE_VISION_KEY: 'gv-bad' }); j = await r.json(); check('vision with a bad key fails clearly, key not shown', r.status === 502 && !JSON.stringify(j).includes('gv-bad'));
r = await worker.fetch(req('/vision', { headers: good, body: { image: 'AAAA' } }), { ...env, GOOGLE_VISION_KEY: 'gv-good' }); j = await r.json();
check('vision returns words with corners and line ends', r.status === 200 && j.W === 800 && j.H === 600 && j.words.length === 2 && j.words[0].t === 'II' && j.words[0].b === '' && j.words[1].t === 'Hi!' && j.words[1].b === 'L' && j.words[1].v.length === 8 && j.words[1].v[0] === 60);
check('vision key goes in a header, not the address', !calls[calls.length - 1].url.includes('gv-good') && calls[calls.length - 1].init.headers['x-goog-api-key'] === 'gv-good');
r = await worker.fetch(req('/vision', { headers: good, body: { image: '' } }), { ...env, GOOGLE_VISION_KEY: 'gv-good' }); check('vision rejects an empty photo', r.status === 400);
r = await worker.fetch(req('/vision', { headers: { ...good, 'X-Family-Code': 'wrong-code-999' }, body: { image: 'AAAA' } }), { ...env, GOOGLE_VISION_KEY: 'gv-good' }); check('vision needs family', r.status === 401);

// ---------- door, classes, approved families ----------
const kv = () => { const m = new Map(); return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const cenv = { ...env, ADMIN_PASSWORD: 'pw-teacher', DOOR_CODE: 'door-friends', CLASS: kv() };
const adm = (body, e = cenv, origin = ORIGIN) => worker.fetch(req('/class/admin', { origin, body: { password: 'pw-teacher', ...body } }), e);
r = await worker.fetch(req('/door', { body: { password: 'door-friends' } }), cenv); check('door: right door code', r.status === 200 && (await r.json()).ok === true);
r = await worker.fetch(req('/door', { body: { password: 'pw-teacher' } }), cenv); check('door: the admin password is NOT a door code', r.status === 401);
r = await worker.fetch(req('/door', { body: { password: 'nope' } }), cenv); check('door: wrong code 401', r.status === 401);
r = await worker.fetch(req('/door', { origin: 'https://evil.example', body: { password: 'door-friends' } }), cenv); check('door: other origin blocked', r.status === 403);
r = await worker.fetch(req('/door', { body: { password: 'door-friends' } }), env); check('door: no secret set gives 500, not a pass', r.status === 500);
r = await worker.fetch(req('/class/admin', { body: { password: 'door-friends', action: 'classes' } }), cenv); check('classes: the door code cannot manage classes', r.status === 401);
r = await adm({ password: 'bad', action: 'classes' }); check('classes: wrong password 401', r.status === 401);
r = await adm({ action: 'classes' }); j = await r.json(); check('classes: starts empty', r.status === 200 && j.classes.length === 0);
r = await adm({ action: 'createClass', name: '  Mrs Smith 4B ' }); j = await r.json(); const c1 = j.code;
check('classes: create gives a code like abcde-fghij', /^[a-z0-9]{5}-[a-z0-9]{5}$/.test(c1) && j.classes.length === 1 && j.classes[0].name === 'Mrs Smith 4B');
r = await adm({ action: 'createClass', name: 'Grade 5' }); j = await r.json(); const c2 = j.code; check('classes: a second class gets its own code', c2 !== c1 && j.classes.length === 2);
r = await adm({ action: 'createClass', name: '   ' }); check('classes: a class needs a name', r.status === 400);
const proj = { id: 'p1', name: 'Constitution test', kind: 'reading', testDate: '2026-12-18', deck: [{ key: 'k1', type: 'qa', prompt: 'Q?', answer: 'A' }], lines: [{ text: 'The Senate has 100 members.', context: '' }] };
r = await adm({ action: 'put', code: c1, project: proj }); j = await r.json(); check('class: put adds a project', r.status === 200 && j.projects.length === 1 && j.projects[0].cards === 1 && j.projects[0].testDate === '2026-12-18');
r = await worker.fetch(req('/class/read?c=' + c1, { method: 'GET' }), cenv); j = await r.json();
check('class: students read it with no sign-in, with the class name', r.status === 200 && j.name === 'Mrs Smith 4B' && j.projects.length === 1 && j.projects[0].deck[0].prompt === 'Q?' && j.projects[0].lines.length === 1);
check('class: reading sends no password back', !JSON.stringify(j).includes('pw-teacher') && !JSON.stringify(j).includes('door-friends'));
r = await worker.fetch(req('/class/read?c=' + c2, { method: 'GET' }), cenv); j = await r.json(); check('class: the other class does not see it', r.status === 200 && j.projects.length === 0);
r = await worker.fetch(req('/class/read?c=zzzzz-zzzzz', { method: 'GET' }), cenv); check('class: wrong code 404', r.status === 404);
r = await worker.fetch(req('/class/read', { method: 'GET' }), cenv); check('class: no code 404', r.status === 404);
r = await worker.fetch(req('/class/read?c=' + c1, { method: 'POST', body: {} }), cenv); check('class: students cannot write through the read address', r.status !== 200);
r = await adm({ password: 'bad', action: 'put', code: c1, project: { ...proj, name: 'Hacked' } }); check('class: put with wrong password 401', r.status === 401);
r = await worker.fetch(req('/class/read?c=' + c1, { method: 'GET' }), cenv); j = await r.json(); check('class: wrong-password put changed nothing', j.projects[0].name === 'Constitution test');
r = await adm({ action: 'put', code: c1, project: { ...proj, deck: [{ key: 'k1', type: 'qa', prompt: 'Q2?', answer: 'A' }] } }); j = await r.json(); check('class: sending again updates, not duplicates', j.projects.length === 1);
r = await adm({ action: 'date', code: c1, id: 'p1', testDate: '2027-01-05' }); j = await r.json(); check('class: change the date', j.projects[0].testDate === '2027-01-05');
r = await adm({ action: 'date', code: c1, id: 'p1', testDate: 'soon' }); j = await r.json(); check('class: a bad date becomes empty', j.projects[0].testDate === '');
r = await adm({ action: 'put', code: c1, project: { id: 'p2', name: 'No date', deck: [] } }); j = await r.json(); check('class: the test date is optional', r.status === 200 && j.projects.length === 2);
r = await adm({ action: 'put', code: c1, project: { id: '../x', name: 'Bad id', deck: [] } }); check('class: a bad project id is refused', r.status === 400);
r = await adm({ action: 'put', code: c1, project: { id: 'big', name: 'Big', deck: [{ x: 'y'.repeat(950000) }] } }); check('class: a huge project is refused', r.status === 413);
r = await adm({ action: 'archive', code: c1, id: 'p1' }); j = await r.json(); check('archive: it stays in the admin list, marked archived', j.projects.find((p) => p.id === 'p1').archived === true);
r = await worker.fetch(req('/class/read?c=' + c1, { method: 'GET' }), cenv); j = await r.json(); check('archive: students no longer see it', j.projects.length === 1 && j.projects[0].id === 'p2' && !JSON.stringify(j).includes('archived'));
r = await adm({ action: 'put', code: c1, project: { ...proj, name: 'Constitution test v2' } }); j = await r.json(); check('archive: sending again does not bring it back by itself', j.projects.find((p) => p.id === 'p1').archived === true);
r = await adm({ action: 'archive', code: c1, id: 'p1', archived: false }); j = await r.json(); check('archive: restore', j.projects.find((p) => p.id === 'p1').archived === false);
r = await adm({ action: 'classes' }); j = await r.json(); check('classes: counts of active and archived', j.classes.find((c) => c.code === c1).active === 2 && j.classes.find((c) => c.code === c2).active === 0);
r = await adm({ action: 'renameClass', code: c2, name: 'Grade 5B' }); j = await r.json(); check('classes: rename', j.classes.some((c) => c.name === 'Grade 5B'));
r = await worker.fetch(req('/class/read?c=' + c2, { method: 'GET' }), cenv); j = await r.json(); check('classes: students see the new name', j.name === 'Grade 5B');
r = await adm({ action: 'remove', code: c1, id: 'p1' }); j = await r.json(); check('class: remove', j.projects.length === 1 && j.projects[0].id === 'p2');
r = await adm({ action: 'info', code: 'zzzzz-zzzzz' }); check('class: info for an unknown class 404', r.status === 404);
r = await adm({ action: 'deleteClass', code: c2 }); j = await r.json(); check('classes: delete a class', j.classes.length === 1);
r = await worker.fetch(req('/class/read?c=' + c2, { method: 'GET' }), cenv); check('classes: a deleted class link stops working', r.status === 404);
r = await adm({ action: 'classes' }, { ...env, ADMIN_PASSWORD: 'pw-teacher' }); check('classes: no storage bound gives 500', r.status === 500);
r = await adm({ action: 'classes' }, cenv, 'https://evil.example'); check('classes: other origin blocked', r.status === 403);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'x' }] } }), { ...env, APPROVED_FAMILIES: 'someone-else-1' }); check('approved list: a real family not on the list gets 403', r.status === 403);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'x' }] } }), { ...env, APPROVED_FAMILIES: 'Someone-else-1, good-code-123' }); check('approved list: a family on the list works', r.status === 200);
r = await worker.fetch(req('/chat', { headers: good, body: { messages: [{ role: 'user', content: 'x' }] } }), { ...env, APPROVED_FAMILIES: '  ' }); check('approved list: an empty list lets every real family in', r.status === 200);
console.log(`worker tests: ${pass} passed, ${fail} failed`);
