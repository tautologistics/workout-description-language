/**
 * A drawer at the foot of a phone's screen: closed, open to a third, or to half.
 *
 * The opener is what shows while it is closed. The handle drags it, and a tap on
 * the handle closes it. Which of the two shows, or neither, is the page's to
 * say, because the page knows what else wants the foot of the screen.
 */
const STOPS = [0, 1 / 3, 1 / 2];

export function drawer({ panel, handle, opener, onChange }) {
  let open = 0;
  const show = (share) => { panel.style.setProperty('--open', String(share)); };
  const set = (share) => { open = share; show(share); onChange(); };

  opener.addEventListener('click', () => { set(STOPS[1]); handle.focus({ preventScroll: true }); });

  let pull = null;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    pull = { y: e.clientY, from: panel.offsetHeight, to: open, moved: false };
    handle.setPointerCapture?.(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!pull) return;
    const by = pull.y - e.clientY;
    if (!pull.moved && Math.abs(by) < 6) return;
    pull.moved = true;
    panel.classList.add('pulled');
    pull.to = Math.min(STOPS.at(-1) + .04, Math.max(0, (pull.from + by) / innerHeight));
    show(pull.to);
  });
  const letGo = (keep) => {
    if (!pull?.moved) { pull = null; return; }
    const { to } = pull;
    panel.classList.remove('pulled');
    set(keep ? STOPS.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a)) : open);
    // The click that ends a drag is still to come, and it isn't a tap.
    setTimeout(() => { pull = null; });
  };
  handle.addEventListener('pointerup', () => letGo(true));
  handle.addEventListener('pointercancel', () => letGo(false));

  const close = () => { set(0); if (!opener.hidden) opener.focus({ preventScroll: true }); };
  handle.addEventListener('click', () => { if (!pull) close(); });
  handle.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = STOPS[STOPS.indexOf(open) + by];
    if (next === 0) close(); else if (next) set(next);
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
    e.preventDefault();
    close();
  });

  return { get open() { return open; } };
}
