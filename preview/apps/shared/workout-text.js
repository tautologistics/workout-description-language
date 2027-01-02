/**
 * A workout's text in its colors: each part (`workout-parts.js`) in a span named
 * for what it is. `workout-text.css` says what they look like, once for every page.
 */
import { readParts } from './workout-parts.js';

/** The nodes of one line, from its parts. */
export const partNodes = (parts) => parts.map(({ part, text }) => {
  if (!part) return document.createTextNode(text);
  const span = document.createElement('span');
  span.className = `p-${part}`;
  span.textContent = text;
  return span;
});

/** The whole text, to go in a `<pre>`. */
export const workoutText = (text) => readParts(text)
  .flatMap(({ parts }, i) => [...(i ? [document.createTextNode('\n')] : []), ...partNodes(parts)]);
