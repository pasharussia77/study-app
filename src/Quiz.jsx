import React, { useEffect, useMemo, useRef, useState } from 'react';
import { backend } from './firebase.js';
import { shuffle } from './parse.js';
import { defaultPick, queueFor, isCorrect, normalize } from './stats.js';
import { isChoiceOnly, withNumber, spreadGroups, contextFor } from './deck.js';
import Marked from './Marked.jsx';
import { useStats, StatsSheet, CardPicker, TypePicker, RoundDone, ScreenHead, PlayTop, StartFab } from './Session.jsx';
import { Icon, Scenery, TileArt } from './art.jsx';
import { diagLog } from './diag.js';
import { alike } from './reading.js';
import { useOverlay, back } from './nav.js';
import { OrderBoard } from './OrderBoard.jsx';
import { arrangeChoices } from './arrange.js';
import ScrollHint from './ScrollHint.jsx';

// The correct answer as separate lines (for several answers) or one line.
function AnswerBlock({ q }) {
  if (q.lines) return (<><p className="answer-line">{q.mode === 'order' ? 'Correct order:' : 'Correct answers:'}</p><ul className="ans-list small" data-testid="answer-lines">{q.lines.map((x, n) => <li key={n}><span className="k">{x.k}</span><span className="t">{x.text}</span></li>)}</ul></>);
  return <p className="answer-line">Answer: <b>{q.expected}</b></p>;
}

// How one question is asked: what is shown, what counts as right, and the choices if any.
function plan(c, cards, ask, how) {
  if (c.type === 'multi') return { mode: 'multi', shown: withNumber(c, c.prompt), expected: c.answers.join('; '), label: 'Select all that apply', options: shuffle(c.choices), answers: c.answers, lines: c.answers.map((t) => ({ k: '•', text: t })) };
  if (c.type === 'order') {
    let options = shuffle(c.choices);
    if (options.every((o, k) => o === c.sequence[k])) options = [...options.slice(1), options[0]]; // never start already in order
    return { mode: 'order', shown: withNumber(c, c.prompt), expected: c.sequence.map((t, k) => `${k + 1}. ${t}`).join('; '), label: 'Put these in order', options, sequence: c.sequence, lines: c.sequence.map((t, k) => ({ k: String(k + 1), text: t })) };
  }
  if (isChoiceOnly(c)) {
    return { mode: 'choice', shown: withNumber(c, c.prompt), expected: c.answer, label: c.type === 'tf' ? 'True or false?' : 'Choose the correct answer', options: c.type === 'tf' ? c.choices : shuffle(c.choices) };
  }
  const reversed = c.type === 'term' && ask === 'definition';
  const shown = withNumber(c, reversed ? c.definition : c.prompt);
  const expected = reversed ? c.term : c.answer;
  const label = c.type === 'qa' ? 'Answer this question' : reversed ? 'Which word matches this definition?' : 'What is the definition of…';
  let mode = 'type', options = [];
  if (c.type === 'qa' && Array.isArray(c.bank) && c.bank.length >= 3 && how === 'choice') {
    return { mode: 'choice', shown, expected, label: 'Choose the correct answer', options: c.bank }; // the whole printed box, as on the paper
  }
  if (how === 'choice') {
    const pool = cards.filter((x) => x.type === c.type && x.key !== c.key).map((x) => (reversed ? x.term : x.answer)).filter((t) => normalize(t) !== normalize(expected));
    const uniq = [...new Map(pool.map((t) => [normalize(t), t])).values()];
    // Wrong choices: never text already in the question, and alike answers first (a date for a date, about the same length).
    const fit = uniq.filter((t) => !normalize(shown).includes(normalize(t)));
    const picks = [...shuffle(fit.filter((t) => alike(expected, t))), ...shuffle(fit.filter((t) => !alike(expected, t)))].slice(0, 3);
    if (picks.length >= 1) { mode = 'choice'; options = shuffle([expected, ...picks]); }
  }
  return { mode, shown, expected, label, options, bank: c.type === 'qa' && Array.isArray(c.bank) ? c.bank : null };
}

export default function Quiz({ cards, code, projectId, onExit, student = false }) {
  const { sum, sumNow } = useStats(code, projectId, cards);
  const [phase, setPhase] = useState('setup');
  const [ask, setAsk] = useState(student ? 'definition' : 'term'); // what you are shown, for words (students get the definition and give the word)
  const [how, setHow] = useState('choice');
  const [mix, setMix] = useState(false);
  const [pick, setPick] = useState(null);
  const [kind, setKind] = useState('all');
  const [deck, setDeck] = useState([]);
  const [i, setI] = useState(0);
  const [answer, setAnswer] = useState('');
  const [picks, setPicks] = useState([]); // choices tapped so far (select all), or the order that was checked (put in order)
  const [place, setPlace] = useState({}); // put in order: answer -> the number placed on it
  const [result, setResult] = useState(null); // { right, given, overridden }
  const [round, setRound] = useState({ right: 0, wrong: 0 });
  const [showStats, setShowStats] = useState(false);
  const [fix, setFix] = useState(null); // true/false with a correction: { step: 'type' | 'locked' | 'reveal', text }
  const [introSeen, setIntroSeen] = useState(-1); // index of the question whose group note was already read
  const inputRef = useRef(null);
  const detailsRef = useRef(null);
  useOverlay(phase !== 'setup', () => setPhase('setup'));
  useOverlay(showStats, () => setShowStats(false));
  const chosen = pick || defaultPick(sum);
  const hasTerm = cards.some((c) => c.type === 'term');
  const hasTyped = cards.some((c) => c.type === 'term' || c.type === 'qa');
  const hasChoiceOnly = cards.some(isChoiceOnly);
  const filtered = (which, s) => queueFor(which, cards, s).filter((c) => kind === 'all' || c.type === kind);
  const available = filtered(chosen, sum).length;

  const begin = (which) => {
    const q = filtered(which, sumNow());
    if (!q.length) return;
    diagLog(projectId, { type: 'session_start', mode: 'written quiz', shows: hasTerm ? (ask === 'term' ? 'word' : 'definition') : 'question', how: hasTyped ? (how === 'type' ? 'typing' : 'choosing') + (hasChoiceOnly ? ' (true/false and multiple choice always choose)' : '') : 'choosing', pick: which + (kind !== 'all' ? ', only ' + kind : ''), shuffle: mix, deckSize: q.length });
    setDeck((mix ? spreadGroups(shuffle(q)) : q)); setI(0); setAnswer(''); setPicks([]); setPlace({}); setResult(null); setFix(null); setIntroSeen(-1);
    setRound({ right: 0, wrong: 0 }); setPhase('play');
  };
  const reset = async () => { await backend.resetStats(code, projectId); setKind('all'); begin('all'); };

  const c = deck[i];
  // Student page: always choosing, and typing only where it is needed (a plain question with no printed word box, or a word asked from its definition).
  const howFor = (card) => (student ? (card.type === 'qa' && Array.isArray(card.bank) && card.bank.length >= 3 ? 'choice' : 'type') : how);
  const q = useMemo(() => (c ? plan(c, cards, ask, howFor(c)) : null), [i, deck, ask, how, student]); // eslint-disable-line
  const mode = q && q.mode;

  useEffect(() => { if (phase === 'play' && mode === 'type' && !result) inputRef.current?.focus(); }, [phase, i, mode, result]);

  const record = (right, fix = false) => backend.saveResult(code, projectId, c.key, right, fix).catch(() => {});
  const count = (right) => setRound((r) => ({ right: r.right + (right ? 1 : 0), wrong: r.wrong + (right ? 0 : 1) }));
  const submitTyped = () => {
    if (!answer.trim() || result) return;
    const right = isCorrect(answer, q.expected);
    if (!right && q.expected.trim().split(/\s+/).length > 6) {
      // Long answers can be worded many ways: show the answer and let the student judge.
      setResult({ right: false, given: answer.trim(), selfCheck: true });
      return;
    }
    diagLog(projectId, { type: 'answer', mode: `quiz ${c.type} (typed)`, question: q.shown, expected: q.expected, given: answer.trim(), correct: right });
    setResult({ right, given: answer.trim() });
    record(right); count(right);
  };
  const choose = (opt) => {
    if (result || fix) return;
    const right = normalize(opt) === normalize(q.expected);
    if (right && c.type === 'tf' && c.correction) { setFix({ step: 'type', text: '' }); return; } // false is right: now type the correction
    diagLog(projectId, { type: 'answer', mode: `quiz ${c.type} (choice)`, question: q.shown, expected: q.expected, given: opt, correct: right });
    setResult({ right, given: opt });
    record(right); count(right);
  };
  const finishFix = () => {
    const typed = fix.text.trim();
    const right = isCorrect(typed, c.correction);
    diagLog(projectId, { type: 'answer', mode: 'quiz tf (False + typed correction)', question: q.shown, expected: 'False; correction: ' + c.correction, given: 'False; ' + typed, correct: right });
    setResult({ right, given: 'False', typed });
    setFix(null);
    record(right); count(right);
  };
  const tap = (opt) => { if (!result) setPicks(picks.includes(opt) ? picks.filter((x) => x !== opt) : [...picks, opt]); };
  const submitPicks = () => {
    // for "put in order" the list is the answers sorted by the number placed on each
    const list = mode === 'order' ? [...q.options].filter((o) => place[o] != null).sort((a, b) => place[a] - place[b]) : picks;
    if (result || !list.length || (mode === 'order' && list.length !== q.options.length)) return;
    if (mode === 'order') setPicks(list);
    const right = mode === 'multi'
      ? list.length === q.answers.length && q.answers.every((a) => list.includes(a))
      : list.length === q.sequence.length && list.every((p, k) => p === q.sequence[k]);
    const given = mode === 'multi' ? q.options.filter((o) => list.includes(o)).join('; ') : list.map((t, k) => `${k + 1}. ${t}`).join('; ');
    diagLog(projectId, { type: 'answer', mode: `quiz ${c.type} (${mode === 'multi' ? 'select all' : 'put in order'})`, question: q.shown, expected: q.expected, given, correct: right });
    setResult({ right, given });
    record(right); count(right);
  };
  const decide = (right) => {
    diagLog(projectId, { type: 'answer', mode: `quiz ${c.type} (typed, self-checked)`, question: q.shown, expected: q.expected, given: result.given, correct: right });
    setResult({ right, given: result.given, selfChecked: true });
    record(right); count(right);
  };
  const override = () => {
    diagLog(projectId, { type: 'override', question: q.shown });
    setResult({ ...result, right: true, overridden: true });
    record(true, true);
    setRound((r) => ({ right: r.right + 1, wrong: r.wrong - 1 }));
  };
  const next = () => {
    if (i + 1 < deck.length) { setI(i + 1); setAnswer(''); setPicks([]); setPlace({}); setResult(null); }
    else { diagLog(projectId, { type: 'round_done', mode: 'quiz', right: round.right, wrong: round.wrong }); setPhase('done'); }
  };

  if (phase === 'setup') return (
    <section>
      <ScreenHead onBack={onExit} icon={<TileArt kind="quiz" />} title="Written quiz" />
      <StartFab disabled={available === 0} onClick={() => begin(chosen)} />
      {hasTerm && !student && (
        <fieldset className="seg" aria-label="Question shows">
          <legend>Question shows (for words)</legend>
          <button className={ask === 'term' ? 'on' : ''} onClick={() => setAsk('term')}>Word</button>
          <button className={ask === 'definition' ? 'on' : ''} onClick={() => setAsk('definition')}>Definition</button>
        </fieldset>
      )}
      {hasTyped && !student && (
        <fieldset className="seg" aria-label="Answer by">
          <legend>Answer by</legend>
          <button className={how === 'type' ? 'on' : ''} onClick={() => setHow('type')}>Typing</button>
          <button className={how === 'choice' ? 'on' : ''} onClick={() => setHow('choice')}>Choosing</button>
        </fieldset>
      )}
      {hasChoiceOnly && !student && <p className="muted tiny">True/false, multiple-choice, select-all and put-in-order questions are always answered by choosing.</p>}
      <TypePicker deck={cards} value={kind} onChange={setKind} />
      <CardPicker sum={sum} value={chosen} onChange={setPick} />
      <label className="switch">
        <Icon name="shuffle" />
        <span>Shuffle the questions</span>
        <input type="checkbox" checked={mix} onChange={(e) => setMix(e.target.checked)} />
      </label>
      {available === 0 && <p className="hint">Nothing to ask with this selection.</p>}
    </section>
  );

  if (phase === 'done') return <RoundDone round={round} sum={sum} onPractice={begin} onReset={reset} onExit={onExit} />;

  // A group of true/false statements that need a correction: say how it works, once, before the first one (not when shuffled).
  const inRun = (k) => deck[k] && deck[k].type === 'tf';
  const groupStart = !!c && c.type === 'tf' && !(i > 0 && inRun(i - 1));
  const groupHasFix = groupStart && (() => { for (let k = i; inRun(k); k++) if (deck[k].correction) return true; return false; })();
  if (!mix && groupHasFix && introSeen !== i && !result) {
    return (
      <section className="play on-scene quiz">
        <Scenery kind="haze" />
        <PlayTop onExit={back} index={i} total={deck.length} onStats={() => setShowStats(true)} title="Written quiz" />
        <div className="question" data-testid="fix-intro">
          <small>Before you start</small>
          <b>Choose True or False. If a statement is false, you will type the correction for the underlined word(s).</b>
        </div>
        <div className="dock"><button className="btn primary" data-testid="intro-ok" onClick={() => setIntroSeen(i)}>Got it</button></div>
        {showStats && <StatsSheet sum={sum} onClose={() => setShowStats(false)} />}
      </section>
    );
  }

  return (
    <section className="play on-scene quiz">
      <Scenery kind="haze" />
      <PlayTop onExit={back} index={i} total={deck.length} onStats={() => setShowStats(true)} title="Written quiz" />
      <div className="question">
        <small>{q.label}</small>
        {contextFor(c) && <span className="card-ctx" data-testid="card-ctx">{contextFor(c)}</span>}
        <b data-testid="question"><Marked text={q.shown} phrase={c.underlined} /></b>
      </div>

      {mode === 'type' && !result && q.bank && q.bank.length >= 3 && (
        <p className="bank-ref" data-testid="bank-ref"><span>Word box</span> {q.bank.join(' · ')}</p>
      )}
      {mode === 'type' && !result && (
        <div className="stack">
          <input ref={inputRef} className="big-input" value={answer} onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitTyped()} placeholder="Type your answer"
            autoCapitalize="none" autoCorrect="off" spellCheck="false" aria-label="Your answer" />
          <button className="btn primary" disabled={!answer.trim()} onClick={submitTyped}>Check</button>
        </div>
      )}

      {mode === 'choice' && (
        <div className={'stack' + (arrangeChoices(q.options).wide ? ' grid2' : '') + (q.options.length >= 10 ? ' many' : '')} role="group" aria-label="Answer choices" key={'choices' + i}>
          {arrangeChoices(q.options).options.map((o) => {
            const wide = arrangeChoices(q.options).wide;
            const isRight = normalize(o) === normalize(q.expected);
            const picked = !!result && o === result.given;
            const cls = !result ? '' : isRight ? (picked ? ' right' : ' right missed') : picked ? ' wrong' : ' dim';
            // A right answer you did not pick: green, circle left empty, a check mark on the right.
            return <button key={o} className={'opt' + cls + (wide ? (wide.has(o) ? ' wide' : ' half') : '')} onClick={() => choose(o)} disabled={!!result && !isRight && o !== result.given} data-row={!result ? undefined : isRight ? (picked ? 'right' : 'missed') : picked ? 'wrong' : 'other'}><span className="radio-dot" aria-hidden="true" /><span className="opt-text">{o}</span>{result && isRight && !picked && <span className="ok-mark" aria-label="Correct answer">✅</span>}</button>;
          })}
        </div>
      )}

      {mode === 'order' && !result && <OrderBoard key={'o' + i} options={q.options} place={place} setPlace={setPlace} />}
      {(mode === 'multi' || (mode === 'order' && result)) && (
        <div className={'stack' + (result ? ' judged-list' : '')} role="group" aria-label="Answer choices">
          {result && <span className="jhead" data-testid="jhead">Correct choice</span>}
          {q.options.map((o) => {
            const at = picks.indexOf(o);
            const picked = at >= 0;
            const dot = <span className={'radio-dot ' + (mode === 'multi' ? 'box' : 'num')} aria-hidden="true">{mode === 'order' ? (picked ? at + 1 : '') : picked ? '✓' : ''}</span>;
            if (!result) {
              return (
                <button key={o} className={'opt' + (picked ? ' on' : '')} onClick={() => tap(o)} aria-pressed={picked}>
                  {dot}<span className="opt-text">{o}</span>
                </button>
              );
            }
            // After Check: my own marks stay (greyed), every row is green or red, and a column on the right shows how it should be checked.
            const should = mode === 'multi' ? q.answers.includes(o) : true;
            const good = mode === 'multi' ? should === picked : at === q.sequence.indexOf(o);
            return (
              <div key={o} className="jrow">
                <button className={'opt judged ' + (good ? 'right' : 'wrong')} disabled aria-pressed={picked} data-row={good ? 'right' : 'wrong'}>
                  {dot}<span className="opt-text">{o}</span>
                </button>
                <span className="jslot" data-testid="corr" data-on={should ? 'yes' : 'no'}>
                  <span className={'radio-dot ' + (mode === 'multi' ? 'box' : 'num') + ' ok-dot' + (should ? ' on' : '')} aria-hidden="true">{mode === 'order' ? q.sequence.indexOf(o) + 1 : should ? '✓' : ''}</span>
                </span>
              </div>
            );
          })}
          {!result && <p className="muted tiny center">{mode === 'multi' ? 'Tap every correct choice, then Check.' : 'Tap them in order, first to last. Tap again to take one back.'}</p>}
        </div>
      )}
      {fix && (
        <div className="fix-back" role="dialog" aria-modal="true" aria-label="Type the right answer" data-testid="fix-sheet">
          <div className="fix-sheet">
            <h2>Type the right answer</h2>
            <p className="fix-stmt"><Marked text={q.shown} phrase={c.underlined} /></p>
            {fix.step !== 'reveal' && (
              <input className="big-input" autoFocus readOnly={fix.step === 'locked'} value={fix.text} aria-label="Your answer"
                onChange={(e) => setFix({ ...fix, text: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck="false" />
            )}
            {fix.step === 'type' && fix.text.trim() && <button className="btn primary" data-testid="fix-confirm" onClick={() => setFix({ ...fix, step: 'locked' })}>Confirm</button>}
            {fix.step === 'locked' && <button className="btn primary" data-testid="fix-check" onClick={() => setFix({ ...fix, step: 'reveal' })}>Check against correct answer</button>}
            {fix.step === 'reveal' && (
              <>
                <div className="fix-pair"><span>Your answer</span><b data-testid="fix-yours">{fix.text.trim()}</b></div>
                <div className="fix-pair"><span>Correct answer</span><b data-testid="fix-correct">{c.correction}</b></div>
                <button className="btn primary" data-testid="fix-done" onClick={finishFix}>Continue</button>
              </>
            )}
          </div>
        </div>
      )}
      {!result && !fix && (mode === 'choice' || mode === 'multi' || mode === 'order') && <ScrollHint watch={i + mode} lift={mode !== 'choice'} />}
      {(mode === 'multi' || mode === 'order') && !result && (
        <div className="dock"><button className="btn primary" data-testid="check" disabled={mode === 'multi' ? !picks.length : Object.keys(place).length !== q.options.length} onClick={submitPicks}>Check</button></div>
      )}

      {result && result.selfCheck && (
        <>
          <div className="feedback check" role="status" data-testid="feedback">
            <b>Compare your answer</b>
            <p className="given">You wrote: {result.given}</p>
            <AnswerBlock q={q} />
            <p className="muted tiny">Long answers can be worded in many ways, so you decide.</p>
          </div>
          <div className="dock">
            <div className="row">
              <button className="btn miss" onClick={() => decide(false)}>Missed it</button>
              <button className="btn primary" onClick={() => decide(true)}>I got it</button>
            </div>
          </div>
        </>
      )}

      {result && !result.selfCheck && (() => {
        const verdict = result.selfChecked ? (result.right ? 'Counted as correct' : 'Counted as missed') : result.overridden ? 'Counted as correct' : result.right ? 'Correct' : 'Not quite';
        const showGiven = !result.right && mode === 'type' && !result.selfChecked;
        const rows = mode === 'multi' || mode === 'order'; // the rows themselves show what was right
        const showAnswer = !rows && mode !== 'choice' && (!result.right || (mode === 'type' && result.given.trim() !== q.expected)); // with choices, the green row already shows the answer
        const details = showGiven || showAnswer || !!c.correction || !!result.typed;
        return (
          <>
            {details && (
              <div className={'feedback ' + (result.right || !showGiven ? 'good' : 'bad')} role="status" data-testid="feedback" ref={detailsRef}>
                {showGiven && <p className="given">You wrote: {result.given}</p>}
                {result.typed && <p className="given" data-testid="quiz-typed">You wrote: {result.typed}</p>}
                {showAnswer && <AnswerBlock q={q} />}
                {c.correction && <p className="answer-line" data-testid="quiz-correction">Correction: <b>{c.correction}</b></p>}
              </div>
            )}
            <div className="dock">
              <div className={'verdict ' + (result.right ? 'good' : 'bad')} data-testid="verdict" role="status">
                <span>{result.right ? '✓ ' : '✗ '}{verdict}</span>
                {details && !result.right && <button className="link inline" onClick={() => detailsRef.current && detailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{showAnswer || showGiven ? 'See the answer' : 'See the correction'}</button>}
              </div>
              <div className="row">
                {showGiven && <button className="btn ghost" onClick={override}>I was right</button>}
                <button className="btn primary" onClick={next} data-testid="next">{i + 1 < deck.length ? 'Next' : 'Finish'}</button>
              </div>
            </div>
          </>
        );
      })()}
      {showStats && <StatsSheet sum={sum} onClose={() => setShowStats(false)} />}
    </section>
  );
}
