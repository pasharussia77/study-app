import React, { useEffect, useState } from 'react';
import { backend } from './firebase.js';
import { classRead } from './class.js';
import { installLocalStats, readStats, clearStats, daysLeft, dayLabel, sortProjects } from './classStore.js';
import { summarize } from './stats.js';
import { APP_VERSION } from './version.js';
import Flashcards from './Flashcards.jsx';
import Quiz from './Quiz.jsx';
import Missed from './Missed.jsx';
import Worn from './Worn.jsx';
import { Scenery } from './art.jsx';
import { startNav, pushScreen, goUp } from './nav.js';

installLocalStats(backend); // progress stays in this browser only

const CODE_RE = /^[a-z0-9]{5}-[a-z0-9]{5}$/;
const readCode = () => { try { return decodeURIComponent(location.hash.replace(/^#/, '')).trim().toLowerCase(); } catch { return ''; } };

function Shell({ children }) { return <main className="shell">{children}<Worn /></main>; }

function Notice({ title, text, action }) {
  return (
    <Shell>
      <section className="cls-notice" data-testid="cls-notice">
        <h1>{title}</h1>
        <p>{text}</p>
        {action}
      </section>
    </Shell>
  );
}

function Project({ code, p, onStudy }) {
  const [tick, setTick] = useState(0);
  const [sure, setSure] = useState(false);
  const deck = Array.isArray(p.deck) ? p.deck : [];
  const lines = Array.isArray(p.lines) ? p.lines : [];
  const sum = summarize(deck, readStats(code, p.id));
  const left = daysLeft(p.testDate);
  const state = left == null ? '' : left < 0 ? ' past' : left <= 3 ? ' soon' : '';
  return (
    <article className="card cls-proj" data-testid="cls-project" key={tick}>
      <div className="cls-top">
        <b className="cls-name">{p.name}</b>
        {left != null && <span className={'cls-days' + state} data-testid="cls-days">{dayLabel(left)}</span>}
      </div>
      <p className="muted tiny cls-meta">{deck.length} {deck.length === 1 ? 'question' : 'questions'} · {sum.covered} of {sum.total} covered{sum.incorrect ? ` · ${sum.incorrect} missed` : ''}</p>
      <div className="cls-btns">
        <button className="btn primary" disabled={!deck.length} onClick={() => onStudy('flashcards', p)} data-testid="cls-flash">Flashcards</button>
        <button className="btn primary" disabled={!deck.length} onClick={() => onStudy('quiz', p)} data-testid="cls-quiz">Written quiz</button>
        {lines.length > 0 && <button className="btn primary" onClick={() => onStudy('missed', p)} data-testid="cls-missed">What&apos;s Missed?</button>}
      </div>
      {sum.covered > 0 && (
        <button className="link cls-reset" onClick={() => { if (!sure) { setSure(true); return; } clearStats(code, p.id); setSure(false); setTick(tick + 1); }} data-testid="cls-reset">
          {sure ? 'Tap again to erase your progress' : 'Start over'}
        </button>
      )}
    </article>
  );
}

export default function ClassApp() {
  const code = readCode();
  const [view, setView] = useState({ screen: 'class' });
  const [data, setData] = useState({ status: CODE_RE.test(code) ? 'loading' : 'nocode' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { startNav([{ screen: 'class' }], setView); }, []);
  useEffect(() => { const f = () => location.reload(); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    if (!CODE_RE.test(code)) return undefined;
    let live = true;
    setData({ status: 'loading' });
    classRead(code)
      .then((d) => { if (live) setData({ status: 'ok', name: d.name, projects: Array.isArray(d.projects) ? d.projects : [] }); })
      .catch((e) => { if (live) setData({ status: e.status === 404 ? 'missing' : e.status === 0 ? 'offline' : 'error' }); });
    return () => { live = false; };
  }, [code, attempt]);
  useEffect(() => { document.title = data.status === 'ok' && data.name ? data.name + ' – study page' : 'Class study page'; }, [data]);

  if (data.status === 'nocode') return <Notice title="Ask your teacher for the link" text="This page needs the class link your teacher shares. Open that link or scan the QR code you were given." />;
  if (data.status === 'missing') return <Notice title="This link doesn’t work" text="It may be mistyped or no longer in use. Ask your teacher for a new link." />;
  if (data.status === 'offline' || data.status === 'error') return (
    <Notice title={data.status === 'offline' ? 'No connection' : 'The class could not be loaded'} text={data.status === 'offline' ? 'Check your internet connection and try again.' : 'Please try again in a moment.'}
      action={<button className="btn primary" onClick={() => setAttempt(attempt + 1)} data-testid="cls-retry">Try again</button>} />
  );
  if (data.status === 'loading') return <Shell><p className="cls-loading" role="status">Loading…</p></Shell>;

  if (view.screen === 'study') {
    const p = view.project;
    const Mode = view.mode === 'quiz' ? Quiz : view.mode === 'missed' ? Missed : Flashcards;
    const cards = view.mode === 'missed' ? (p.lines || []) : p.deck;
    return <Shell><Mode key={p.id + view.mode} cards={cards} code={code} projectId={p.id} onExit={goUp} student /></Shell>;
  }

  const list = sortProjects(data.projects);
  return (
    <Shell>
      <Scenery kind="peaks" />
      <header className="cls-head">
        <h1 data-testid="cls-title">{data.name}</h1>
        <p className="muted">Pick something to study.</p>
      </header>
      {list.length === 0 && <p className="card cls-empty" data-testid="cls-empty">Nothing to study here yet. Check back soon.</p>}
      {list.map((p) => <Project key={p.id} code={code} p={p} onStudy={(mode, project) => pushScreen({ screen: 'study', mode, project })} />)}
      <p className="muted tiny cls-foot">Your progress is saved only on this phone and browser. Studying on another device starts fresh.<br />Class page {APP_VERSION}</p>
    </Shell>
  );
}
