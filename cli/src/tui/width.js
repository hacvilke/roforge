// Terminal display-width helpers. JavaScript string length counts UTF-16 code
// units, not terminal columns; emoji, CJK and combining marks otherwise cause
// our manual wrapping/cursor math to drift and terminals to wrap unexpectedly.
const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const MARK = /\p{Mark}/u;

export function charWidth(ch) {
  if (!ch || ch === "\u200d" || MARK.test(ch)) return 0;
  return WIDE.test(ch) ? 2 : 1;
}

export function displayWidth(text) {
  let width = 0;
  for (const ch of String(text ?? "")) width += charWidth(ch);
  return width;
}
