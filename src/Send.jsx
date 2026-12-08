import React, { useEffect, useState } from 'react';
import { backend } from './firebase.js';
import { Icon, Avatar, avatarKind } from './art.jsx';

// Admin only: copies a finished project into another account's list. The copy is independent; progress is not copied.
export default function SendSheet({ code, projectId, onClose }) {
  const [people, setPeople] = useState(null);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    backend.getFamily(code).then((f) => setPeople(((f && f.profiles) || []).map((p, i) => ({ ...p, i })).filter((p) => !p.test))).catch(() => setErr('Could not load the family.'));
  }, [code]);
  const send = async (p) => {
    if (busy) return;
    setBusy(p.id); setErr('');
    try { await backend.copyProject(code, projectId, p.id); setDone(p.name); }
    catch { setErr('Could not send. Check the connection and try again.'); }
    setBusy('');
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="stats-sheet send-sheet" role="dialog" aria-label="Send project" onClick={(e) => e.stopPropagation()}>
        <h2><Icon name="plus" size={24} /> Send a copy to…</h2>
        {done ? (
          <>
            <p data-testid="send-done"><b>Sent to {done}.</b> It is in {done}'s projects now.</p>
            <button className="btn primary" onClick={onClose}>Done</button>
          </>
        ) : (
          <>
            <p className="muted tiny">{done ? '' : 'Tap a name. They get their own copy. Your project stays as it is.'}</p>
            {people === null && !err && <p className="muted">Loading…</p>}
            {people && people.length === 0 && <p className="muted">There are no other accounts.</p>}
            <div className="send-list">
              {(people || []).map((p) => (
                <button key={p.id} className="btn ghost send-pick" disabled={!!busy} onClick={() => send(p)} data-testid={'send-' + p.id}>
                  <Avatar kind={avatarKind(p, p.i)} size={36} />{busy === p.id ? 'Sending…' : p.name}
                </button>
              ))}
            </div>
            {err && <p className="muted tiny" role="alert">{err}</p>}
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}
