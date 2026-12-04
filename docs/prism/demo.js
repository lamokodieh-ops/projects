// The demo's Prism card. It hands Prism's real page script (prism/content.js) the made-up profile, the same way the
// extension's popup does, then lists what was filled and what was left for you.
(() => {
  const seed = window.PRISM_DEMO_SEED;
  const $ = id => document.getElementById(id);
  const fillBtn = $('prismFill'), undoBtn = $('prismUndo'), status = $('prismStatus');
  const left = $('prismLeft'), list = $('prismLeftList'), essayNote = $('prismEssays');
  const modeButtons = [...document.querySelectorAll('.prism__mode button')];
  let mode = 'tech';

  modeButtons.forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    modeButtons.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  }));

  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function show(report) {
    const rows = (report && report.fields) || [];
    const filled = rows.filter(r => r.status === 'filled' || r.status === 'kept');
    const mine = rows.filter(r => ['needs-you', 'unmatched', 'essay'].includes(r.status) && !r.quiet);
    if (!filled.length) {
      status.textContent = 'Prism found nothing to fill.';
    } else {
      status.textContent = `Filled ${count(filled.length, 'field', 'fields')}. ` +
        (mine.length ? `${count(mine.length, 'question is', 'questions are')} left for you.` : 'Nothing is left for you.');
    }
    const essays = mine.filter(r => r.status === 'essay' || r.key === 'essay');
    list.replaceChildren(...mine.map(r => {
      const li = document.createElement('li');
      const q = document.createElement('span');
      q.className = 'q';
      q.textContent = (r.label || r.question || 'A question').replace(/\s*\*\s*$/, '');
      li.append(q);
      if (!essays.includes(r)) {
        const n = document.createElement('span');
        n.className = 'n';
        n.textContent = r.note || 'Prism had no answer it was sure of, so it left this one alone.';
        li.append(n);
      }
      return li;
    }));
    essayNote.hidden = !essays.length;
    left.hidden = !mine.length;
  }

  async function fill() {
    const prism = window.__applyPilot, U = window.APUtil;
    if (!prism || !U || !seed) { status.textContent = 'Prism did not load. Reload the page and try again.'; return; }
    fillBtn.disabled = true;
    status.textContent = 'Filling…';
    try {
      const payload = {
        mode,
        profile: U.mergeProfile(seed.profiles, mode),
        learned: {}, standardOverrides: {}, brain: [], applied: [],
        options: {},
      };
      show(await prism.scanAndFill(payload));
      undoBtn.disabled = false;
    } catch (e) {
      status.textContent = 'Something went wrong while filling. Reload the page and try again.';
      console.error(e);
    } finally {
      fillBtn.disabled = false;
    }
  }

  async function undo() {
    const prism = window.__applyPilot;
    if (!prism) return;
    await prism.undo();
    status.textContent = 'Undone. The form is back the way it was.';
    left.hidden = true;
    list.replaceChildren();
    undoBtn.disabled = true;
  }

  fillBtn.addEventListener('click', fill);
  undoBtn.addEventListener('click', undo);

  // fold the card away on a small screen, so the form can be read
  const fold = $('prismFold'), body = $('prismBody');
  fold.addEventListener('click', () => {
    const open = fold.getAttribute('aria-expanded') !== 'true';
    fold.setAttribute('aria-expanded', String(open));
    fold.textContent = open ? 'Hide' : 'Show';
    body.hidden = !open;
  });

  // the made-up form sends nothing
  $('application').addEventListener('submit', e => {
    e.preventDefault();
    $('sent').textContent = 'This is a demo, so nothing was sent.';
  });
})();
