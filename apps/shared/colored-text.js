/**
 * A box to type a workout in, with the text in its colors (`workout-text.css`).
 *
 *     <div class="colored"><pre aria-hidden="true"></pre><textarea></textarea></div>
 *
 * The `<textarea>` is the real control, so paste, undo and a phone's keyboard work as they do
 * anywhere. Its letters are transparent, and the `<pre>` under it holds the same text in colors.
 * The colors come from the text alone (`workout-parts.js`), because a line half typed has no parse.
 *
 * The page also needs `colored-text.css`, and gives both of them one font, size and padding.
 */
import { readParts } from './workout-parts.js';
import { partNodes } from './workout-text.js';

/** Gives back what paints `layer` from what `box` holds now: call it whenever that changed. Each line is an element. */
export function coloredText(box, layer) {
  const follow = () => { layer.scrollTop = box.scrollTop; layer.scrollLeft = box.scrollLeft; };
  box.addEventListener('scroll', follow);
  return () => {
    layer.replaceChildren(...readParts(box.value).map(({ parts }) => {
      const row = document.createElement('div');
      row.append(...(parts.length ? partNodes(parts) : [document.createElement('br')]));
      return row;
    }));
    follow();
  };
}
