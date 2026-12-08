import React, { useEffect, useState } from 'react';
import { backend } from './firebase.js';
import { Icon, Avatar, avatarKind } from './art.jsx';
import { classAdmin, getPw, savePw, forgetPw, classLink, copyText } from './class.js';

// Admin only. Two ways to send a finished project: a copy into another account's list, or into a class.
// Either way the copy is independent; progress is not copied.
export default function SendSheet({ code, projectId, name, kind, deck, lines, onClose }) {
  const [step, setStep] = useState('pick'); // pick | class
  const [people, setPeople] = useState(null);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState(null); // { text, link? }
  const [err, setErr] = useState('');
  const [pw, setPw] = useState(getPw());
  const [typed, setTyped] = useState('');
  const [classes, setClasses] = useState(null);
  const [cls, setCls] = useState(null); // the class chosen
  const [newName, setNewName] = useState('');
  const [date, setDate] = useState('');
  const [already, setAlready] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    backend.getFamily(code).then((f) => setPeople(((f && f.profiles) || []).map((p, i) => ({ ...p, i })).filter((p) => !p.test))).catch(() => setErr('Could not load the family.'));
  }, [code]);

  const loadClasses = async (password) => {
    setBusy('load'); setErr('');
    try { const d = await classAdmin('classes', {}, password); savePw(password); setPw(password); setClasses(d.classes); }
    catch (e) { if (e.status === 401) { forgetPw(); setPw(''); } setErr(e.message); }
    setBusy('');
  };
  useEffect(() => { if (step === 'class' && pw && !classes) loadClasses(pw); }, [step]); // eslint-disable-line

  const pickClass = async (c) => {
    setCls(c); setErr(''); setAlready(false); setDate('');
    try { const d = await classAdmin('info', { code: c.code }, pw); const here = d.projects.find((p) => p.id === projectId); if (here) { setAlready(true); setDate(here.testDate || ''); } } catch {}
  };
  const createClass = async () => {
    if (!newName.trim() || busy) return;
    setBusy('create'); setErr('');
    try { const d = await classAdmin('createClass', { name: newName }, pw); setClasses(d.classes); setNewName(''); await pickClass(d.classes.find((c) => c.code === d.code)); }
    catch (e) { setErr(e.message); }
    setBusy('');
  };
  const send = async (p) => {
    if (busy) return;
    setBusy(p.id); setErr('');
    try { await backend.copyProject(code, projectId, p.id); setDone({ text: `Sent to ${p.name}. It is in ${p.name}'s projects now.` }); }
    catch { setErr('Could not send. Check the connection and try again.'); }
    setBusy('');
  };
  const sendClass = async () => {
    if (busy) return;
    if (!deck.length) { setErr('This project has no questions yet. Make the questions first.'); return; }
    setBusy('class'); setErr('');
    try {
      await classAdmin('put', { code: cls.code, project: { id: projectId, name, kind, testDate: date, deck, lines: lines || [] } }, pw);
      setDone({ text: already ? `The copy in ${cls.name} is updated.` : `Sent to ${cls.name}.`, link: classLink(cls.code) });
    } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const back = () => { setErr(''); if (cls) setCls(null); else setStep('pick'); };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="stats-sheet send-sheet" role="dialog" aria-label="Send project" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <>
            <h2><Icon name="check" size={24} /> Done</h2>
            <p data-testid="send-done"><b>{done.text}</b></p>
            {done.link && <button className="btn ghost" onClick={async () => setCopied(await copyText(done.link))} data-testid="copy-class-link">{copied ? 'Link copied' : 'Copy the class link'}</button>}
            <button className="btn primary" onClick={onClose}>Done</button>
          </>
        ) : step === 'class' ? (
          <>
            <h2><Icon name="users" size={24} /> Send to a class</h2>
            {!classes ? (
              pw ? <p className="muted">{busy === 'load' ? 'Loading…' : ''}</p> : (
                <>
                  <p className="muted tiny">Type the admin password once on this phone.</p>
                  <input className="big-input" type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && typed && loadClasses(typed)} aria-label="Admin password" data-testid="class-pw" />
                  <button className="btn primary" disabled={!typed || !!busy} onClick={() => loadClasses(typed)} data-testid="class-pw-go">{busy === 'load' ? 'Checking…' : 'Continue'}</button>
                </>
              )
            ) : !cls ? (
              <>
                <p className="muted tiny">Which class gets this project?</p>
                <div className="send-list">
                  {classes.map((c) => <button key={c.code} className="btn ghost send-pick" onClick={() => pickClass(c)} data-testid="class-pick"><Icon name="users" size={30} />{c.name}</button>)}
                </div>
                <label className="muted tiny" htmlFor="newcls">{classes.length ? 'Or a new class' : 'Make the first class'}</label>
                <input id="newcls" className="big-input" value={newName} maxLength={60} placeholder="e.g. Mrs. Smith, 4th grade" onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createClass()} data-testid="class-name-input" />
                <button className="btn ghost" disabled={!newName.trim() || !!busy} onClick={createClass} data-testid="class-create">{busy === 'create' ? 'Creating…' : 'Create the class'}</button>
              </>
            ) : (
              <>
                <p className="muted tiny">{already ? `Already in ${cls.name}. Sending again updates it.` : `Students of ${cls.name} will see this project. They can only study it.`}</p>
                <label className="muted" htmlFor="tdate">Test date (optional)</label>
                <input id="tdate" className="big-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="class-date" />
                <button className="btn primary" disabled={!!busy} onClick={sendClass} data-testid="class-send">{busy === 'class' ? 'Sending…' : already ? 'Update the class' : 'Send to ' + cls.name}</button>
              </>
            )}
            {err && <p className="error" role="alert" data-testid="class-error">{err}</p>}
            <button className="btn ghost" onClick={back}>Back</button>
          </>
        ) : (
          <>
            <h2><Icon name="plus" size={24} /> Send a copy to…</h2>
            <p className="muted tiny">Tap a name. They get their own copy. Your project stays as it is.</p>
            {people === null && !err && <p className="muted">Loading…</p>}
            <div className="send-list">
              {(people || []).map((p) => (
                <button key={p.id} className="btn ghost send-pick" disabled={!!busy} onClick={() => send(p)} data-testid={'send-' + p.id}>
                  <Avatar kind={avatarKind(p, p.i)} size={36} />{busy === p.id ? 'Sending…' : p.name}
                </button>
              ))}
              <button className="btn ghost send-pick" disabled={!!busy} onClick={() => { setStep('class'); setErr(''); }} data-testid="send-class-open"><Icon name="users" size={30} />A class…</button>
            </div>
            {err && <p className="muted tiny" role="alert">{err}</p>}
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}
