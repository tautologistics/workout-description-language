import { EXAMPLES, example, boardLink, builderLink } from './examples.js';

const box = document.getElementById('wdl');
const run = document.getElementById('run');
const edit = document.getElementById('edit');
const kinds = document.getElementById('kinds');

for (const a of document.querySelectorAll('[data-example]')) a.href = boardLink(example(a.dataset.example));

const follow = () => { run.href = boardLink(box.value); edit.href = builderLink(box.value); };
const press = (id) => { for (const b of kinds.children) b.setAttribute('aria-pressed', b.value === id); };

for (const { id, kind, source } of EXAMPLES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.value = id;
  b.textContent = kind;
  b.onclick = () => { box.value = source; press(id); follow(); };
  kinds.append(b);
}
// Typing makes it nobody's example any more. A browser may also bring typed text back.
const own = () => { press(EXAMPLES.find((e) => e.source === box.value)?.id); follow(); };
box.oninput = own;
addEventListener('pageshow', own);
own();
