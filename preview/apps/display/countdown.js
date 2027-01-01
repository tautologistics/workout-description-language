/**
 * The seconds between pressing Start and the workout starting, and the choice of
 * how many.
 *
 * Start is pressed with the phone in the hand or from across the room, and the
 * first rep is done somewhere else. So the board counts down first, and the
 * workout's clock starts when the countdown is out.
 *
 * What is chosen is about the person and the room and not about the workout, so it
 * is kept on the device and never goes into the link or the record.
 */

const KEY = 'wdl.countdown';

/** What can be chosen, in seconds. 0 starts at once. */
export const LENGTHS = [0, 5, 10, 20, 30];
const USUAL = 10;

export const nameOf = (seconds) => (seconds ? `${seconds} s` : 'Off');

/** `store` is a function, because a browser may refuse even the mention of its storage. */
export function countdown(store = () => localStorage) {
  let seconds = USUAL;
  try {
    const kept = store().getItem(KEY);
    // Not `Number(kept)` alone: nothing kept would read as 0, which is Off.
    if (kept !== null && LENGTHS.includes(Number(kept))) seconds = Number(kept);
  } catch { /* refused */ }

  return {
    get seconds() { return seconds; },
    set(to) {
      if (!LENGTHS.includes(to)) return;
      seconds = to;
      try { store().setItem(KEY, String(to)); } catch { /* refused: it holds until the page closes */ }
    },
    /** The same choice in more than one place: the footer has one and a phone another. */
    offer(...selects) {
      const show = () => { for (const s of selects) s.value = String(seconds); };
      for (const s of selects) {
        s.replaceChildren(...LENGTHS.map((n) => Object.assign(document.createElement('option'), { value: String(n), textContent: nameOf(n) })));
        s.onchange = () => { this.set(Number(s.value)); show(); };
      }
      show();
    },
  };
}
