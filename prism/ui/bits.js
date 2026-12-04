/* React Bits (reactbits.dev, MIT + Commons Clause) ported to plain JS for ApplyPilot's pages and its on-page card:
   - SpotlightCard: a soft light follows the pointer inside a surface
   - MagicBento border glow: each tile's rim lights up by how close the pointer is
   - CountUp: numbers ease up to their value (drawn through data-shown, so the element's real text never changes)
   - Dock: icons swell toward the pointer
   - AnimatedList: rows rise in as a list first appears; the scroll edges fade (top/bottom) as you scroll
   - ClickSpark: a short burst of strokes where you click
   - Micro: Rubber Segment (the thumb stretches toward the new option, then settles), Swipe Toast and Hold Button
   Everything here is cosmetic and is skipped when the system asks for reduced motion. */
(function () {
  if (globalThis.APBits) return;
  const reduce = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const raf = f => requestAnimationFrame(f);

  // ---------------------------------------------------------------- SpotlightCard
  // The element gets a light layer (.ap-light) that the stylesheet paints at --mx/--my.
  function spotlight(el) {
    if (!el || el.__apSpot) return;
    el.__apSpot = true;
    if (!el.querySelector(':scope > .ap-light')) { const l = document.createElement('i'); l.className = 'ap-light'; l.setAttribute('aria-hidden', 'true'); el.prepend(l); }
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left).toFixed(0) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top).toFixed(0) + 'px');
    }, { passive: true });
  }

  // ---------------------------------------------------------------- MagicBento border glow
  // One listener on the container; every tile matching `selector` gets --glow (0…1 by distance) and --gx/--gy.
  function proximityGlow(container, selector, { radius = 240 } = {}) {
    if (!container || container.__apGlow || reduce()) return;
    container.__apGlow = true;
    let last = { x: -1e5, y: -1e5 }, queued = false;
    const paint = () => {
      queued = false;
      for (const t of container.querySelectorAll(selector)) {
        if (!t.querySelector(':scope > .ap-rim')) { const r = document.createElement('i'); r.className = 'ap-rim'; r.setAttribute('aria-hidden', 'true'); t.prepend(r); }
        const b = t.getBoundingClientRect();
        const dx = Math.max(b.left - last.x, 0, last.x - b.right), dy = Math.max(b.top - last.y, 0, last.y - b.bottom);
        const g = Math.max(0, 1 - Math.hypot(dx, dy) / radius);
        t.style.setProperty('--glow', g.toFixed(3));
        t.style.setProperty('--gx', (((last.x - b.left) / (b.width || 1)) * 100).toFixed(1) + '%');
        t.style.setProperty('--gy', (((last.y - b.top) / (b.height || 1)) * 100).toFixed(1) + '%');
      }
    };
    const queue = () => { if (!queued) { queued = true; raf(paint); } };
    container.addEventListener('pointermove', e => { last = { x: e.clientX, y: e.clientY }; queue(); }, { passive: true });
    container.addEventListener('pointerleave', () => { last = { x: -1e5, y: -1e5 }; queue(); });
  }

  // ---------------------------------------------------------------- CountUp
  // <b class="ap-count" data-shown="0"><span class="ap-sr">26</span></b>: the stylesheet shows data-shown, the hidden
  // span keeps the true value for screen readers (and for anything reading the text).
  function countUp(el, to, { from, duration = 900 } = {}) {
    if (!el) return;
    to = Number(to) || 0;
    const start = from != null ? Number(from) || 0 : Number(el.dataset.shown || 0) || 0;
    if (reduce() || start === to) { el.dataset.shown = String(to); return; }
    const t0 = performance.now(), d = Math.max(200, duration);
    clearTimeout(el.__apCountT);
    const step = now => {
      const t = Math.min(1, (now - t0) / d);
      const e = t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);            // fast, then settles (the component's spring, without overshoot)
      el.dataset.shown = String(Math.round(start + (to - start) * e));
      if (t < 1) raf(step);
    };
    raf(step);
    el.__apCountT = setTimeout(() => { el.dataset.shown = String(to); }, d + 120);   // a hidden tab doesn't run frames
  }
  function counts(root) { for (const el of (root || document).querySelectorAll('.ap-count[data-to]')) countUp(el, el.dataset.to); }

  // ---------------------------------------------------------------- Dock
  // Icons (`.ap-dock-ic` inside each item) grow by how close the pointer is, like the macOS dock.
  function dock(container, itemSel, { magnification = 1.28, distance = 84 } = {}) {
    if (!container || container.__apDock || reduce()) return;
    container.__apDock = true;
    let x = null, queued = false;
    const paint = () => {
      queued = false;
      for (const it of container.querySelectorAll(itemSel)) {
        const b = it.getBoundingClientRect();
        const s = x == null ? 1 : 1 + (magnification - 1) * Math.max(0, 1 - Math.abs(x - (b.left + b.width / 2)) / distance);
        it.style.setProperty('--dock', s.toFixed(3));
      }
    };
    const queue = () => { if (!queued) { queued = true; raf(paint); } };
    container.addEventListener('pointermove', e => { x = e.clientX; queue(); }, { passive: true });
    container.addEventListener('pointerleave', () => { x = null; queue(); });
  }

  // ---------------------------------------------------------------- AnimatedList
  // Rows already on screen rise in one after another; rows below the fold just appear (nothing is ever left hidden).
  function stagger(container, itemSel, { step = 26, max = 16 } = {}) {
    if (!container || reduce()) return;
    const vh = window.innerHeight || 800;
    let i = 0;
    for (const it of container.querySelectorAll(itemSel)) {
      const b = it.getBoundingClientRect();
      if (b.bottom < 0 || b.top > vh || i >= max) continue;
      it.style.animationDelay = (i++ * step) + 'ms';
      it.classList.remove('ap-rise'); void it.offsetWidth; it.classList.add('ap-rise');
    }
  }
  // Fade the top/bottom edges of a scroller by how much is hidden there (a mask, so it works over glass).
  function edgeFade(scroller, { size = 22 } = {}) {
    if (!scroller || scroller.__apFade) return;
    scroller.__apFade = true;
    scroller.classList.add('ap-fade');
    const upd = () => {
      const top = Math.min(size, scroller.scrollTop), bottom = Math.min(size, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
      scroller.style.setProperty('--fade-t', Math.max(0, top) + 'px'); scroller.style.setProperty('--fade-b', Math.max(0, bottom) + 'px');
    };
    scroller.addEventListener('scroll', upd, { passive: true });
    try { new ResizeObserver(upd).observe(scroller); } catch (e) { /* ignore */ }
    try { new MutationObserver(() => raf(upd)).observe(scroller, { childList: true, subtree: true }); } catch (e) { /* ignore */ }
    upd();
  }

  // ---------------------------------------------------------------- ClickSpark
  // A burst of short strokes at the click point, drawn on a throwaway canvas over the page (or inside `host`).
  function spark(ev, { color = '#5b73f2', count = 9, radius = 26, size = 10, duration = 440, host } = {}) {
    if (reduce() || !ev) return;
    const x = ev.clientX, y = ev.clientY;
    if (!(x || y)) return;                                         // keyboard "click": no burst
    const c = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1, S = (radius + size) * 2 + 8;
    c.width = S * dpr; c.height = S * dpr;
    c.style.cssText = `position:fixed;left:${x - S / 2}px;top:${y - S / 2}px;width:${S}px;height:${S}px;pointer-events:none;z-index:2147483647`;
    (host || document.body || document.documentElement).appendChild(c);
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
    const t0 = performance.now();
    const draw = now => {
      const p = Math.min(1, (now - t0) / duration), e = p * (2 - p);
      ctx.clearRect(0, 0, S, S);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const a = (2 * Math.PI * i) / count, d = e * radius, l = size * (1 - e);
        ctx.beginPath(); ctx.moveTo(S / 2 + d * Math.cos(a), S / 2 + d * Math.sin(a)); ctx.lineTo(S / 2 + (d + l) * Math.cos(a), S / 2 + (d + l) * Math.sin(a)); ctx.stroke();
      }
      if (p < 1) raf(draw); else c.remove();
    };
    raf(draw);
    setTimeout(() => c.remove(), duration + 400);
  }

  // ---------------------------------------------------------------- Rubber Segment
  // A thumb behind the active option of a segmented control. When the option changes it slides there, stretching
  // toward the new option first and squashing as it lands. `isActive(btn)` says which option is on.
  function segment(container, { items = 'button', isActive } = {}) {
    if (!container) return null;
    let thumb = container.querySelector(':scope > .ap-thumb');
    if (!thumb) { thumb = document.createElement('i'); thumb.className = 'ap-thumb'; thumb.setAttribute('aria-hidden', 'true'); container.prepend(thumb); }
    container.classList.add('ap-seg');
    const active = () => Array.from(container.querySelectorAll(items)).find(b => isActive ? isActive(b) : (b.classList.contains('active') || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true'));
    let lastLeft = null;
    const place = (animate) => {
      const b = active(); if (!b) { thumb.style.opacity = '0'; return; }
      const left = b.offsetLeft, width = b.offsetWidth;
      thumb.style.opacity = '1';
      thumb.style.width = width + 'px';
      if (animate && lastLeft != null && lastLeft !== left && !reduce()) {
        const dir = left > lastLeft ? 1 : -1;
        thumb.animate([
          { transform: `translateX(${lastLeft}px) scaleX(1)` },
          { transform: `translateX(${lastLeft + (left - lastLeft) * 0.55}px) scaleX(${1 + Math.min(0.5, Math.abs(left - lastLeft) / width * 0.3)})`, offset: 0.45 },
          { transform: `translateX(${left + dir * 2}px) scaleX(.94)`, offset: 0.8 },
          { transform: `translateX(${left}px) scaleX(1)` }
        ], { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)' });
      }
      thumb.style.transform = `translateX(${left}px)`;
      lastLeft = left;
    };
    place(false);
    try { new MutationObserver(() => place(true)).observe(container, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-pressed'] }); } catch (e) { /* ignore */ }
    try { new ResizeObserver(() => place(false)).observe(container); } catch (e) { /* ignore */ }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => place(false)).catch(() => {});
    return { refresh: () => place(true) };
  }

  // ---------------------------------------------------------------- Hold Button
  // Destructive one-offs: hold for `ms` to confirm (the button fills up); let go early and nothing happens. No dialog.
  function hold(btn, onConfirm, { ms = 800, hint = 'Hold to confirm' } = {}) {
    if (!btn || btn.__apHold) return;
    btn.__apHold = true;
    btn.classList.add('ap-hold');
    if (!btn.title) btn.title = hint;
    let t = null, started = 0;
    const stop = () => { clearTimeout(t); t = null; btn.classList.remove('ap-holding'); btn.style.removeProperty('--hold'); };
    const start = e => {
      if (t) return;
      if (e && e.type === 'pointerdown' && e.button !== 0) return;
      started = Date.now();
      btn.style.setProperty('--hold', ms + 'ms');
      btn.classList.add('ap-holding');
      t = setTimeout(() => { stop(); btn.classList.add('ap-held'); setTimeout(() => btn.classList.remove('ap-held'), 600); onConfirm(); }, ms);
    };
    const cancel = () => {
      if (!t) return;
      const quick = Date.now() - started < 250;
      stop();
      if (quick) { btn.classList.remove('ap-nudge'); void btn.offsetWidth; btn.classList.add('ap-nudge'); }   // a plain click: show it needs a hold
    };
    btn.addEventListener('pointerdown', start);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, cancel);
    btn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); start(e); } });
    btn.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') cancel(); });
    btn.addEventListener('click', e => e.preventDefault());
  }

  // ---------------------------------------------------------------- Swipe Toast
  // A toast you can flick away sideways; `el` is the toast element, `onGone` removes it from the state.
  function swipeAway(el, onGone) {
    if (!el || el.__apSwipe) return;
    el.__apSwipe = true;
    let x0 = null, dx = 0;
    el.addEventListener('pointerdown', e => { if (e.target.closest('button,a')) return; x0 = e.clientX; dx = 0; el.setPointerCapture(e.pointerId); el.style.transition = 'none'; });
    el.addEventListener('pointermove', e => { if (x0 == null) return; dx = e.clientX - x0; el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(Math.max(0, 1 - Math.abs(dx) / 160)); });
    const end = () => {
      if (x0 == null) return;
      x0 = null; el.style.transition = '';
      if (Math.abs(dx) > 70) { el.style.transform = `translateX(${dx > 0 ? 260 : -260}px)`; el.style.opacity = '0'; setTimeout(() => onGone && onGone(), 180); }
      else { el.style.transform = ''; el.style.opacity = ''; }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }

  globalThis.APBits = { reduce, spotlight, proximityGlow, countUp, counts, dock, stagger, edgeFade, spark, segment, hold, swipeAway };
})();
