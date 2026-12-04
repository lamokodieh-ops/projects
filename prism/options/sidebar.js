/* The sidebar of Settings and the dashboard (both pages load this file before their own script).
   On a narrow window the sidebar is a bar across the top and its links a strip that scrolls sideways; on a short window
   the links scroll up and down. Either way the edge with hidden links fades out, and the open section's link is scrolled
   into view when the page opens and whenever the section changes (a click, the address, a search result).
   On the bar, the note beside the logo is hidden when it doesn't fit (it was cut to "All changes s…"), and once the page
   scrolls under the bar the bar turns more frosted, so the text passing beneath it doesn't run into the bar's own. */
(function () {
  const side = document.querySelector('.side'), nav = side && side.querySelector('nav');
  if (!nav) return;
  const FADE = 28;                                                  // px of fade at an edge that hides links
  let touched = false;                                              // the page's own first moves are instant, later ones glide
  const glide = () => touched && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { touched = true; }, { capture: true, once: true });

  function fade() {
    const maxX = nav.scrollWidth - nav.clientWidth, maxY = nav.scrollHeight - nav.clientHeight;
    const x = maxX > 1, y = !x && maxY > 1;
    nav.classList.toggle('fade-x', x); nav.classList.toggle('fade-y', y);
    const px = v => Math.max(0, Math.min(FADE, Math.round(v))) + 'px';     // grows as more is hidden, gone at the end
    nav.style.setProperty('--fade-start', px(x ? nav.scrollLeft : y ? nav.scrollTop : 0));
    nav.style.setProperty('--fade-end', px(x ? maxX - nav.scrollLeft : y ? maxY - nav.scrollTop : 0));
  }
  // the open section's link: centred in the sideways strip (its neighbours show on both sides); in the up-and-down list
  // moved only as far as needed, so the links don't shift under the pointer when you click one that is already in view
  function reveal() {
    const a = nav.querySelector('a.active'); if (!a) return;
    const n = nav.getBoundingClientRect(), r = a.getBoundingClientRect(), to = {};
    if (nav.scrollWidth - nav.clientWidth > 1) to.left = nav.scrollLeft + (r.left - n.left) - (nav.clientWidth - r.width) / 2;
    else if (nav.scrollHeight - nav.clientHeight > 1) {
      const pad = FADE + 4;
      if (r.top < n.top + pad) to.top = nav.scrollTop - (n.top + pad - r.top);
      else if (r.bottom > n.bottom - pad) to.top = nav.scrollTop + (r.bottom - (n.bottom - pad));
    }
    if ('left' in to || 'top' in to) nav.scrollTo({ ...to, behavior: glide() ? 'smooth' : 'auto' });
  }
  const note = side.querySelector('.side-foot');
  function fitNote() {
    if (!note) return;
    note.classList.remove('cramped');
    if (note.scrollWidth > note.clientWidth + 1) note.classList.add('cramped');
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fade(); }); } };
  nav.addEventListener('scroll', later, { passive: true });
  new ResizeObserver(() => { fade(); reveal(); fitNote(); }).observe(nav);
  new MutationObserver(ms => {
    if (ms.some(m => m.type === 'attributes' && m.attributeName === 'class' && m.target.tagName === 'A' && m.target.classList.contains('active'))) reveal();
    later();                                                         // a count pill appeared or changed: the strip's width did too
  }).observe(nav, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  if (note) new MutationObserver(fitNote).observe(note, { subtree: true, childList: true, characterData: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fade(); reveal(); fitNote(); }).catch(() => {});

  // the page scrolled under the bar: more frost (options.css), and the glass reads its settings again (ui/glass.js)
  let under = null;
  const onScroll = () => {
    const now = (window.scrollY || document.documentElement.scrollTop || 0) > 2;
    if (now === under) return;
    const first = under === null; under = now;
    document.body.classList.toggle('under-bar', now);
    if (!first && globalThis.APGlass && side.__glass) globalThis.APGlass.surface(side);
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();
