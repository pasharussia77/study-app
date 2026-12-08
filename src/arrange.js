// Many choices: long answers first (one per row), short answers after (two side by side).
// Order inside each group is kept. Fewer than MIN_MANY choices stay as they are.
export const MIN_MANY = 6;
export const SHORT_MAX = 14; // characters

export function arrangeChoices(options) {
  if (!Array.isArray(options) || options.length < MIN_MANY) return { options, wide: null };
  const isShort = (o) => String(o).trim().length <= SHORT_MAX;
  const long = options.filter((o) => !isShort(o));
  const short = options.filter(isShort);
  if (!short.length || !long.length && short.length < 2) return { options, wide: null };
  return { options: [...long, ...short], wide: new Set(long) };
}
