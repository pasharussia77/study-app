import React from 'react';
import { markParts } from './deck.js';

// Text with one phrase underlined (the underlined words of a true/false statement). With no phrase it is just the text.
export default function Marked({ text, phrase }) {
  const parts = markParts(text, phrase);
  if (parts.length === 1 && !parts[0].u) return <>{parts[0].t}</>;
  return <>{parts.map((x, i) => (x.u ? <u key={i} className="under" data-testid="under">{x.t}</u> : <React.Fragment key={i}>{x.t}</React.Fragment>))}</>;
}
