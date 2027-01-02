/**
 * Dragging a row of the outline somewhere else, with a finger, a pen or a mouse.
 *
 * Pointer events and not the browser's own drag and drop, which a finger can't
 * start. A finger drags by the dots, so that swiping over the rows still
 * scrolls; a mouse can take the row anywhere.
 *
 * It aims at gaps, not at rows: before a thing, or at the end of a block or of
 * the workout. The gaps are read off the page. An `.item` is a thing with all it
 * holds, and a `.kids` is what holds them, with the block's line in `data-end`
 * (empty for the workout itself).
 */

const START = 5;      // px a mouse goes before a press is a drag
const EDGE = 60;      // px from the edge where the list starts to scroll

export function rowDrag({ outline, scroller, label, can = () => true, onStart = () => {}, onEnd = () => {}, onDrop }) {
  let press = null;
  let drag = null;

  outline.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.row');
    const grip = e.target.closest('.grip');
    if (!row?.querySelector('.grip') || !can() || e.button || drag || (e.pointerType !== 'mouse' && !grip)) return;
    press = { row, id: e.pointerId, x: e.clientX, y: e.clientY };
    if (grip) e.preventDefault();      // or the press would select text on the way
    if (grip && e.pointerType !== 'mouse') begin(e);
  });

  function begin(e) {
    const { row } = press;
    const line = Number(row.dataset.line);
    // A comment is a row of the thing it stands above, and moves without it.
    const item = row.matches('[data-comment]') ? row : row.closest('.item');
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = label(line);
    const mark = document.createElement('div');
    mark.className = 'drop-mark';
    mark.hidden = true;
    document.body.append(ghost, mark);
    item.classList.add('lifted');
    document.body.classList.add('row-dragging');
    drag = { line, item, comment: item === row, ghost, mark, x: e.clientX, y: e.clientY, to: null };
    // Capture goes to the outline: the row is one that a redraw may take away.
    outline.setPointerCapture?.(press.id);
    onStart();
    follow(e);
    requestAnimationFrame(scroll);
  }

  function follow(e) {
    drag.x = e.clientX;
    drag.y = e.clientY;
    const x = Math.min(drag.x + 14, Math.max(8, innerWidth - drag.ghost.offsetWidth - 8));
    drag.ghost.style.transform = `translate(${x}px, ${drag.y - drag.ghost.offsetHeight - 10}px)`;
    aim();
  }

  function aim() {
    let best = null;
    const offer = (y, to, box) => {
      const far = Math.abs(y - drag.y);
      if (!best || far < best.far) best = { far, y, to, box };
    };
    for (const kids of outline.querySelectorAll('.kids')) {
      if (drag.item.contains(kids)) continue;
      const box = kids.getBoundingClientRect();
      const items = [...kids.children].filter((i) => i.matches('.item:not([data-fixed])'));
      // Its own place is one of them, so that a short drag puts it back.
      for (const item of items) {
        offer(item.getBoundingClientRect().top, { target: Number(item.dataset.line), where: 'before' }, box);
      }
      const last = items.at(-1);
      // No comment at the end of a block: it reads as about what comes next.
      if (last && !(drag.comment && kids.dataset.end)) {
        offer(last.getBoundingClientRect().bottom, { target: Number(kids.dataset.end) || null, where: 'end' }, box);
      }
    }
    drag.to = best?.to ?? null;
    drag.mark.hidden = !best;
    if (best) Object.assign(drag.mark.style, { top: `${best.y - 2}px`, left: `${best.box.left}px`, width: `${best.box.width}px` });
    const into = best?.to.where === 'end' ? best.to.target
      : best && Number(outline.querySelector(`.item[data-line="${best.to.target}"]`).parentElement.dataset.end);
    for (const i of outline.querySelectorAll('.item.into')) i.classList.remove('into');
    if (into) outline.querySelector(`.item[data-line="${into}"]`)?.classList.add('into');
  }

  function scroll() {
    if (!drag) return;
    const box = scroller();
    const { top, bottom } = box.getBoundingClientRect();
    const by = drag.y < top + EDGE ? -8 : drag.y > Math.min(bottom, innerHeight) - EDGE ? 8 : 0;
    if (by) { box.scrollTop += by; aim(); }
    requestAnimationFrame(scroll);
  }

  function end(ok) {
    press = null;
    if (!drag) return;
    const { line, item, ghost, mark, to } = drag;
    drag = null;
    ghost.remove();
    mark.remove();
    item.classList.remove('lifted');
    for (const i of outline.querySelectorAll('.item.into')) i.classList.remove('into');
    document.body.classList.remove('row-dragging');
    onEnd();
    // The press ends in a click on whatever is under it, which nobody meant.
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, true), 0);
    if (ok && to) onDrop(line, to.target, to.where);
  }
  const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };

  addEventListener('pointermove', (e) => {
    if (e.pointerId !== press?.id) return;
    if (drag) follow(e);
    else if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > START) begin(e);
  });
  addEventListener('pointerup', (e) => { if (e.pointerId === press?.id) end(true); });
  addEventListener('pointercancel', (e) => { if (e.pointerId === press?.id) end(false); });
  addEventListener('keydown', (e) => { if (drag && e.key === 'Escape') { e.stopPropagation(); end(false); } }, true);
}
