import React, { useState } from 'react';
import { Icon } from './art.jsx';
import { useOverlay } from './nav.js';
import { checkDoor, classAdmin, doorNeeded, doorPassed, markDoor, getPw, savePw } from './class.js';

// The door code: asked once on a phone before joining or starting a family. Only the family admin knows it.
function DoorSheet({ onOk, onCancel }) {
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useOverlay(true, onCancel);
  const go = async () => {
    if (!val || busy) return;
    setBusy(true); setErr('');
    try {
      if (await checkDoor(val)) { markDoor(); onOk(); }
      else setErr('That is not the door code.');
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="stats-sheet" role="dialog" aria-label="Door code" onClick={(e) => e.stopPropagation()}>
        <h2><Icon name="lock" /> Door code</h2>
        <p className="muted">Type the door code to continue. Ask the family admin if you do not have it.</p>
        <input className="big-input" type="password" autoFocus autoComplete="off" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} aria-label="Door code" data-testid="door-input" />
        {err && <p className="error" role="alert" data-testid="door-error">{err}</p>}
        <div className="row">
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          <button className="btn primary" disabled={!val || busy} onClick={go} data-testid="door-go">{busy ? 'Checking…' : 'Continue'}</button>
        </div>
      </div>
    </div>
  );
}

// guard(fn) returns a click handler that runs fn at once if this phone already passed the door, otherwise after the code.
export function useDoor() {
  const [pending, setPending] = useState(null);
  const guard = (fn) => () => (!doorNeeded() || doorPassed() ? fn() : setPending(() => fn));
  const sheet = pending ? <DoorSheet onCancel={() => setPending(null)} onOk={() => { const f = pending; setPending(null); f(); }} /> : null;
  return { guard, sheet };
}

// Asked once per phone, right after the Admin PIN. The admin password is what lets this phone manage the classes.
export function AdminPasswordSheet({ onDone }) {
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useOverlay(true, onDone);
  const go = async () => {
    if (!val || busy) return;
    setBusy(true); setErr('');
    try { await classAdmin('classes', {}, val); savePw(val); onDone(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay">
      <div className="stats-sheet" role="dialog" aria-label="Admin password" onClick={(e) => e.stopPropagation()}>
        <h2><Icon name="lock" /> Admin password</h2>
        <p className="muted">Type it once on this phone. It lets you manage the classes. Only the family admins know it.</p>
        <input className="big-input" type="password" autoFocus autoComplete="off" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} aria-label="Admin password" data-testid="adminpw-input" />
        {err && <p className="error" role="alert" data-testid="adminpw-error">{err}</p>}
        <div className="row">
          <button className="btn ghost" onClick={onDone} data-testid="adminpw-skip">Not now</button>
          <button className="btn primary" disabled={!val || busy} onClick={go} data-testid="adminpw-go">{busy ? 'Checking…' : 'Continue'}</button>
        </div>
      </div>
    </div>
  );
}
export const adminPasswordNeeded = () => doorNeeded() && !getPw();
