// The deck is everything studyable: typed "word - definition" lines plus the AI-made items.
import { cardKey, normalize } from './stats.js';

// Everything shown to the student carries the question's number from the page, when it has one.
// The number stays glued to the first word (no line break after it), and a blank like ________ is always the same short length.
export const tidy = (text) => String(text ?? '').replace(/_{3,}/g, '_____');
export const withNumber = (c, text) => (c && c.number != null && c.number !== '' && text ? `${c.number}.\u00A0${tidy(text)}` : tidy(text));

// For a card: the number goes on a line of its own, with the text under it. Returns [number or null, text].
// The small label above a card: what the block is about ("Constitutional amendments"). Left out when the question already says it or when it would give the answer away.
const plainText = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
export function contextFor(c) {
  const ctx = String((c && c.context) || '').trim();
  if (!ctx) return '';
  const x = plainText(ctx), a = plainText(c.answer), p = plainText(c.prompt);
  if (!x || (p && p.includes(x))) return '';
  if (a && (x.includes(a) || a.includes(x))) return '';
  return ctx;
}

// Splits a statement into pieces, marking the underlined phrase (the first place it appears). Used to draw true/false statements the way the page printed them.
export function markParts(text, phrase) {
  const t = String(text == null ? '' : text), p = String(phrase || '').trim();
  if (!p) return [{ t, u: false }];
  const at = t.toLowerCase().indexOf(p.toLowerCase());
  if (at < 0) return [{ t, u: false }];
  return [{ t: t.slice(0, at), u: false }, { t: t.slice(at, at + p.length), u: true }, { t: t.slice(at + p.length), u: false }].filter((x) => x.t);
}

export function numberParts(c, shown) {
  const prefix = c && c.number != null && c.number !== '' ? `${c.number}.\u00A0` : null;
  return prefix && String(shown).startsWith(prefix) ? [`${c.number}.`, String(shown).slice(prefix.length)] : [null, shown];
}

// Items in the order of the pages: the photos in the order they were added, then the order on each page.
export function inPageOrder(items, files = []) {
  const fileTime = new Map(files.map((f) => [f.id, f.createdAt ?? 0]));
  const firstSeen = new Map();
  for (const it of items) if (it.fileId !== 'text') firstSeen.set(it.fileId, Math.min(firstSeen.get(it.fileId) ?? Infinity, it.createdAt ?? 0));
  const rank = (it) => (it.fileId === 'text' ? -1 : fileTime.has(it.fileId) ? fileTime.get(it.fileId) : firstSeen.get(it.fileId) ?? 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
}

// The printed word box for a fill-in question: used only if the right answer is in it (else the box was misread).
function bankFor(it) {
  const b = Array.isArray(it.bank) ? it.bank : [];
  return b.length >= 3 && b.some((w) => normalize(w) === normalize(it.answer)) ? { bank: b } : {};
}

export function buildDeck(textCards, items, files = []) {
  const deck = [];
  // Once the AI has made study items from the typed text, those replace the simple typed cards.
  const textMade = items.some((i) => i.fileId === 'text');
  for (const c of textMade ? [] : textCards) {
    // progress is saved under what the line said at first, so it is not lost when the rules change
    deck.push({ key: cardKey({ term: c.rawTerm ?? c.term, definition: c.rawDefinition ?? c.definition }), type: 'term', prompt: c.term, answer: c.definition, term: c.term, definition: c.definition, number: c.number ?? null });
  }
  let notReady = 0;
  for (const it of inPageOrder(items, files)) {
    if (it.off) continue; // unticked in the review: kept in the list, left out of study
    if (!it.answer || !it.question) { notReady++; continue; }
    const key = 'i' + cardKey({ term: it.id, definition: it.answer });
    const base = { key, type: it.type, prompt: it.question, answer: it.answer, itemId: it.id, group: it.blockId ? it.fileId + ':' + it.blockId : '', number: it.number, section: it.section, context: it.context || '', correction: it.type === 'tf' && it.correction ? it.correction : '', underlined: it.type === 'tf' && it.underlined ? it.underlined : '' };
    if (it.type === 'term') deck.push({ ...base, term: it.question, definition: it.answer });
    else if (it.type === 'qa') deck.push({ ...base, ...bankFor(it) });
    else if (it.type === 'multi' || it.type === 'order') {
      const text = (l) => (it.choices.find((c) => c.label === l) || {}).text;
      const labels = it.type === 'multi' ? it.correctLabels : it.correctOrder;
      const list = Array.isArray(labels) ? labels.map(text).filter(Boolean) : [];
      if (!list.length || (it.type === 'order' && list.length !== it.choices.length)) { notReady++; continue; }
      deck.push({ ...base, choices: it.choices.map((c) => c.text), ...(it.type === 'multi' ? { answers: list } : { sequence: list }) });
    }
    else deck.push({ ...base, choices: it.choices.map((c) => c.text) });
  }
  return { deck, notReady };
}

export const isChoiceOnly = (c) => c.type === 'tf' || c.type === 'mc' || c.type === 'multi' || c.type === 'order';
const LETTER = (i) => String.fromCharCode(65 + i);
// The letters of the right answer, as shown beside the choices: several for "select all", in order for "put in order".
export const answerLetters = (c) => (c.type === 'multi' ? c.answers : c.sequence).map((t) => LETTER(c.choices.indexOf(t)));

// What each side of a flashcard shows.
export function cardFaces(c, first) {
  if (c.type === 'term') {
    const t = first === 'term';
    return { fl: t ? 'word' : 'definition', ft: withNumber(c, t ? c.term : c.definition), bl: t ? 'definition' : 'word', bt: t ? c.definition : c.term, extra: null };
  }
  if (c.type === 'qa') return { fl: 'question', ft: withNumber(c, c.prompt), bl: 'answer', bt: c.answer, extra: null };
  if (c.type === 'tf') return { fl: 'true or false?', ft: withNumber(c, c.prompt), bl: 'answer', bt: c.correction ? `${c.answer} (correct: ${c.correction})` : c.answer, extra: null };
  const L = LETTER;
  const lettered = c.choices.map((x, i) => `${L(i)}. ${x}`);
  if (c.type === 'multi') return { mc: true, fl: 'select all that apply', ft: withNumber(c, c.prompt), bl: 'answers', bt: c.answers.map((t) => `${L(c.choices.indexOf(t))}. ${t}`).join('\n'), extra: lettered, list: c.answers.map((t) => ({ k: L(c.choices.indexOf(t)), text: t })) };
  if (c.type === 'order') return { fl: 'put in order', ft: withNumber(c, c.prompt), bl: 'correct order', bt: c.sequence.map((t, i) => `${i + 1}. ${t}`).join('\n'), extra: lettered, // the answers stay where they are on the front (A, B, C...); each one just gets its number
    list: c.choices.map((t, i) => ({ k: String(c.sequence.indexOf(t) + 1), text: `${L(i)}. ${t}`, dot: true })) };
  const idx = c.choices.findIndex((x) => x === c.answer);
  return { mc: true, fl: 'multiple choice', ft: withNumber(c, c.prompt), bl: 'answer', bt: `${L(idx < 0 ? 0 : idx)}. ${c.answer}`, extra: c.choices.map((x, i) => `${L(i)}. ${x}`) };
}

export function deckTypes(deck) {
  const counts = {};
  deck.forEach((c) => { counts[c.type] = (counts[c.type] || 0) + 1; });
  return counts;
}

// After shuffling: moves cards so two questions on the same information block do not come one after the other (when possible).
export function spreadGroups(list) {
  const a = [...list];
  const g = (x) => (x && x.group) || null;
  const same = (x, y) => !!g(x) && g(x) === g(y);
  const clashAt = (pos, card, skip) => [pos - 1, pos + 1].some((n) => n !== skip && n >= 0 && n < a.length && same(card, a[n]));
  for (let i = 1; i < a.length; i++) {
    if (!same(a[i], a[i - 1])) continue;
    for (let k = 0; k < a.length; k++) {
      if (k === i || k === i - 1) continue;
      // put a[k] at i and a[i] at k, only if neither then touches its own block
      const ci = a[i], ck = a[k];
      a[i] = ck; a[k] = ci;
      if (!clashAt(i, ck, -1) && !clashAt(k, ci, -1)) break;
      a[i] = ci; a[k] = ck;
    }
  }
  return a;
}
