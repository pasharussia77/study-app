import React, { useState } from 'react';
import { Icon } from './art.jsx';
import { shortName } from './parse.js';
import { classAdmin, getPw, savePw, forgetPw, classLink, copyText, shareLink, qrSvg, saveQrPicture } from './class.js';

const shortDate = (d) => { if (!d) return 'no test date'; const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };

// Admin only: the directory of classes. Open one to see its projects, change dates, archive or delete, and share its link.
export default function ClassCard() {
  const [open, setOpen] = useState(false);
  const [classes, setClasses] = useState(null);
  const [cur, setCur] = useState(null); // { code, name, projects }
  const [typed, setTyped] = useState('');
  const [newName, setNewName] = useState('');
  const [rename, setRename] = useState(null); // text while renaming
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState('');
  const [note, setNote] = useState('');
  const [showArch, setShowArch] = useState(false);

  const call = async (action, extra, password = getPw() || typed) => {
    setBusy(true); setErr('');
    try { const d = await classAdmin(action, extra, password); savePw(password); return d; }
    catch (e) { if (e.status === 401) { forgetPw(); setClasses(null); setCur(null); } setErr(e.message); return null; }
    finally { setBusy(false); }
  };
  const loadList = async (password) => { const d = await call('classes', {}, password); if (d) setClasses(d.classes); };
  const show = async () => { setOpen(true); if (getPw()) await loadList(getPw()); };
  const openClass = async (code) => { const d = await call('info', { code }); if (d) { setCur(d); setQr(''); setNote(''); setShowArch(false); setRename(null); } };
  const act = async (action, extra) => { const d = await call(action, { code: cur.code, ...extra }); if (d) setCur(d); };
  const create = async () => { const d = await call('createClass', { name: newName }); if (d) { setClasses(d.classes); setNewName(''); } };
  const backToList = async () => { setCur(null); setQr(''); await loadList(getPw()); };
  const delClass = async () => {
    if (!confirm(`Delete the class "${cur.name}" and everything in it? Its link stops working. Your own copies stay.`)) return;
    const d = await call('deleteClass', { code: cur.code }); if (d) { setClasses(d.classes); setCur(null); }
  };
  const doRename = async () => { const d = await call('renameClass', { code: cur.code, name: rename }); if (d) { setCur({ ...cur, name: rename.trim() || cur.name }); setRename(null); } };

  const link = cur ? classLink(cur.code) : '';
  const toggleQr = async () => setQr(qr ? '' : await qrSvg(link));
  const share = async () => { const r = await shareLink('StudyBuddy: ' + cur.name, `Study materials for ${cur.name}. Open the link to practice.`, link); setNote(r === 'copied' ? 'Link copied' : r === 'failed' ? 'Could not share. Use Copy the class link.' : ''); };
  const nameOf = (p) => shortName(p.name);
  const active = cur ? cur.projects.filter((p) => !p.archived) : [];
  const archived = cur ? cur.projects.filter((p) => p.archived) : [];

  if (!open) return <button className="btn ghost" onClick={show} data-testid="class-open"><Icon name="users" />Classes</button>;
  return (
    <div className="card class-card" data-testid="class-card">
      <div className="card-head"><b><Icon name="users" size={18} /> {cur ? cur.name : 'Classes'}</b><button className="link inline" onClick={() => { setOpen(false); setCur(null); setQr(''); }}>Close</button></div>
      {err && <p className="error" role="alert" data-testid="class-card-error">{err}</p>}
      {!classes && !cur && (
        <>
          <p className="muted tiny">Type the admin password to manage the classes.</p>
          <input className="big-input" type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && typed && loadList(typed)} aria-label="Admin password" data-testid="class-card-pw" />
          <button className="btn primary" disabled={!typed || busy} onClick={() => loadList(typed)} data-testid="class-card-go">{busy ? 'Checking…' : 'Open'}</button>
        </>
      )}
      {classes && !cur && (
        <>
          {classes.length === 0 && <p className="muted" data-testid="class-empty">No classes yet. Make one below, or open a project and tap "Send a copy to…", then "A class…".</p>}
          <ul className="class-list">
            {classes.map((c) => (
              <li key={c.code}><button className="card-row" onClick={() => openClass(c.code)} data-testid="class-item">
                <span className="row-main"><span className="row-title">{c.name}</span><span className="muted">{c.active} {c.active === 1 ? 'test' : 'tests'}{c.archived ? ` · ${c.archived} archived` : ''}</span></span>
                <Icon name="right" className="row-go" />
              </button></li>
            ))}
          </ul>
          <input className="big-input" value={newName} maxLength={60} placeholder="New class name" onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newName.trim() && create()} aria-label="New class name" data-testid="class-card-name" />
          <button className="btn ghost" disabled={!newName.trim() || busy} onClick={create} data-testid="class-card-create">Create the class</button>
        </>
      )}
      {cur && (
        <>
          <button className="link inline" onClick={backToList} data-testid="class-back">← All classes</button>
          <p className="muted tiny">Students open this link once. New tests appear there by themselves.</p>
          <div className="stack">
            <button className="btn ghost" onClick={async () => setNote((await copyText(link)) ? 'Link copied' : 'Could not copy')} data-testid="class-card-copy">Copy the class link</button>
            <button className="btn ghost" onClick={share} data-testid="class-card-share">Share…</button>
            <button className="btn ghost" onClick={toggleQr} data-testid="class-card-qr">{qr ? 'Hide QR code' : 'Show QR code'}</button>
            <button className="btn ghost" onClick={async () => setNote((await saveQrPicture(link, 'QR-' + cur.name.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') + '.png')) ? 'QR picture saved' : 'Could not save the picture')} data-testid="class-card-saveqr">Save QR picture</button>
          </div>
          {note && <p className="muted tiny" aria-live="polite" data-testid="class-note">{note}</p>}
          {qr && <div className="class-qr" data-testid="class-qr" dangerouslySetInnerHTML={{ __html: qr }} />}
          {active.length === 0 && <p className="muted" data-testid="class-empty">No tests here yet. Open a project and tap "Send a copy to…", then "A class…".</p>}
          <ul className="class-list">
            {active.map((p) => (
              <li key={p.id} data-testid="class-row">
                <div className="class-row-main"><b>{nameOf(p)}</b><span className="muted tiny">{p.cards} cards · {shortDate(p.testDate)}</span></div>
                <input type="date" className="class-date" value={p.testDate || ''} aria-label={'Test date for ' + p.name} onChange={(e) => act('date', { id: p.id, testDate: e.target.value })} />
                <div className="row">
                  <button className="link inline" onClick={() => act('archive', { id: p.id, archived: true })} data-testid="class-archive">Archive</button>
                  <button className="link danger" onClick={() => { if (confirm(`Delete "${nameOf(p)}" from the class? Your own copy stays.`)) act('remove', { id: p.id }); }} data-testid="class-remove"><Icon name="trash" size={16} />Delete</button>
                </div>
              </li>
            ))}
          </ul>
          {archived.length > 0 && (
            <>
              <button className="link inline" onClick={() => setShowArch(!showArch)} data-testid="class-arch-toggle">{showArch ? 'Hide' : 'Show'} archived ({archived.length})</button>
              {showArch && (
                <ul className="class-list">
                  {archived.map((p) => (
                    <li key={p.id} data-testid="class-arch-row">
                      <div className="class-row-main"><b>{nameOf(p)}</b><span className="muted tiny">{p.cards} cards · {shortDate(p.testDate)} · hidden from students</span></div>
                      <div className="row">
                        <button className="link inline" onClick={() => act('archive', { id: p.id, archived: false })} data-testid="class-restore">Restore</button>
                        <button className="link danger" onClick={() => { if (confirm(`Delete "${nameOf(p)}" for good?`)) act('remove', { id: p.id }); }}><Icon name="trash" size={16} />Delete</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {rename === null ? <button className="link inline" onClick={() => setRename(cur.name)} data-testid="class-rename-open">Rename this class</button> : (
            <div className="row">
              <input className="big-input" value={rename} maxLength={60} onChange={(e) => setRename(e.target.value)} aria-label="Class name" data-testid="class-rename-input" />
              <button className="btn primary" disabled={!rename.trim() || busy} onClick={doRename} data-testid="class-rename-save">Save</button>
            </div>
          )}
          <button className="link danger" onClick={delClass} data-testid="class-delete"><Icon name="trash" size={18} />Delete this class</button>
        </>
      )}
    </div>
  );
}
