import React, { useEffect, useState } from 'react';

// A floating "Scroll down" button that shows only while more content is hidden below the screen.
export default function ScrollHint({ watch, lift }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const check = () => {
      const el = document.documentElement;
      setMore(el.scrollHeight - (window.scrollY + window.innerHeight) > 24);
    };
    check();
    const t = [setTimeout(check, 150), setTimeout(check, 600)];
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { t.forEach(clearTimeout); window.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [watch]);
  if (!more) return null;
  return (
    <button type="button" className={'scroll-hint' + (lift ? ' lift' : '')} data-testid="scroll-hint" aria-label="Scroll down to see more choices"
      onClick={() => window.scrollBy({ top: Math.round(window.innerHeight * 0.8), behavior: 'smooth' })}>
      Scroll down <span aria-hidden="true">↓</span>
    </button>
  );
}
