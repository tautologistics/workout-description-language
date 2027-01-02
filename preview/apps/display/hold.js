/**
 * A button that goes on doing it for as long as it is held, for less and more beside a
 * number. Whoever makes one gives it a name for a screen reader.
 */
export function holdButton({ text, label, className = '', act }) {
  const b = document.createElement('button');
  Object.assign(b, { type: 'button', className, textContent: text });
  b.setAttribute('aria-label', label);
  let held;
  let ran = false;   // letting go of a held button clicks it too
  const stop = () => { clearTimeout(held); clearInterval(held); };
  b.onpointerdown = () => {
    stop();
    ran = false;
    held = setTimeout(() => { ran = true; held = setInterval(act, 120); }, 450);
  };
  b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
  b.oncontextmenu = (e) => e.preventDefault();
  b.onclick = () => { if (!ran) act(); ran = false; };
  return b;
}
