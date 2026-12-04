/* GlassSurface — ReactBits' <GlassSurface> (React) ported to plain JS for ApplyPilot's pages and the on-page card.
   Same recipe as the component: an SVG displacement map the size of the element (black frame, red → x ramp,
   blue → y ramp blended with "difference", a blurred 50%-grey plate in the middle) drives three feDisplacementMaps —
   one per colour channel, each with its own scale (distortionScale + red/green/blue offset) — screened back together
   and set as the element's backdrop-filter: url(#filter) saturate(s). Whatever is behind the surface bends around its
   rim with a slight chromatic split, like a slab of glass. Props become data attributes (data-glass-displace="6",
   data-glass-background-opacity=".4" …) with the component's defaults; the box-shadow stack and the no-SVG-filter
   fallback (blur + saturate + brightness) are the component's too. Works inside shadow roots (the filter lives
   inside the element). Chromium only for the refraction; Safari/Firefox get the fallback. */
(function () {
  const SVG = 'http://www.w3.org/2000/svg';
  const DEFAULTS = {
    borderRadius: null,            // null → the element's CSS border-radius
    borderWidth: 0.07, brightness: 50, opacity: 0.93, blur: 11, displace: 0, backgroundOpacity: 0, saturation: 1,
    distortionScale: -180, redOffset: 0, greenOffset: 10, blueOffset: 20, xChannel: 'R', yChannel: 'G', mixBlendMode: 'difference'
  };
  const SHADOW = {
    light: '0 0 2px 1px color-mix(in oklch, black, transparent 85%) inset, 0 0 10px 4px color-mix(in oklch, black, transparent 90%) inset, 0px 4px 16px rgba(17, 17, 26, 0.05), 0px 8px 24px rgba(17, 17, 26, 0.05), 0px 16px 56px rgba(17, 17, 26, 0.05), 0px 4px 16px rgba(17, 17, 26, 0.05) inset, 0px 8px 24px rgba(17, 17, 26, 0.05) inset, 0px 16px 56px rgba(17, 17, 26, 0.05) inset',
    dark: '0 0 2px 1px color-mix(in oklch, white, transparent 65%) inset, 0 0 10px 4px color-mix(in oklch, white, transparent 85%) inset, 0px 4px 16px rgba(17, 17, 26, 0.05), 0px 8px 24px rgba(17, 17, 26, 0.05), 0px 16px 56px rgba(17, 17, 26, 0.05), 0px 4px 16px rgba(17, 17, 26, 0.05) inset, 0px 8px 24px rgba(17, 17, 26, 0.05) inset, 0px 16px 56px rgba(17, 17, 26, 0.05) inset'
  };
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const isDark = () => !!(mq && mq.matches);
  // Settings of the computer that glass must give way to: "reduce transparency" (Windows: Transparency effects off;
  // macOS: Reduce transparency), more contrast, and Windows contrast themes (forced colors). The surfaces are then
  // solid sheets — under forced colors, the system's own colours.
  const PLAIN_Q = typeof matchMedia === 'function' ? ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)', '(forced-colors: active)'].map(q => matchMedia(q)) : [];
  const isPlain = () => PLAIN_Q.some(m => m.matches);
  const isForced = () => !!(PLAIN_Q[2] && PLAIN_Q[2].matches);

  function supportsSVGFilters() {
    try {
      const ua = navigator.userAgent;
      const isWebkit = /Safari/.test(ua) && !/Chrome|Chromium/.test(ua), isFirefox = /Firefox/.test(ua);
      if (isWebkit || isFirefox) return false;
      const div = document.createElement('div');
      div.style.backdropFilter = 'url(#glass-probe)';
      return div.style.backdropFilter !== '';
    } catch (e) { return false; }
  }
  const supportsBackdropFilter = () => typeof CSS !== 'undefined' && CSS.supports && (CSS.supports('backdrop-filter', 'blur(10px)') || CSS.supports('-webkit-backdrop-filter', 'blur(10px)'));
  const SVG_OK = supportsSVGFilters(), BF_OK = supportsBackdropFilter();

  // data-glass-distortion-scale="-120" → distortionScale: -120
  function readOpts(el) {
    const o = {};
    for (const k of Object.keys(DEFAULTS)) {
      const v = el.dataset['glass' + k[0].toUpperCase() + k.slice(1)];
      if (v == null || v === '') continue;
      o[k] = v !== '' && !isNaN(+v) ? +v : v;
    }
    return o;
  }
  // CSS custom properties let a stylesheet tune surfaces per class and per colour scheme: --gs-bg: .4; --gs-scale: -110 …
  const CSS_VARS = { '--gs-bg': 'backgroundOpacity', '--gs-scale': 'distortionScale', '--gs-displace': 'displace', '--gs-saturation': 'saturation', '--gs-red': 'redOffset', '--gs-green': 'greenOffset', '--gs-blue': 'blueOffset', '--gs-border': 'borderWidth', '--gs-blur': 'blur', '--gs-brightness': 'brightness', '--gs-opacity': 'opacity', '--gs-radius': 'borderRadius' };
  function readCssVars(cs) {
    const o = {};
    for (const [v, k] of Object.entries(CSS_VARS)) { const raw = cs.getPropertyValue(v).trim(); if (raw !== '' && !isNaN(+raw)) o[k] = +raw; }
    return o;
  }

  let n = 0;
  function displacementMap(w, h, radius, o, redGradId, blueGradId) {
    const edgeSize = Math.min(w, h) * (o.borderWidth * 0.5);
    const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">` +
      `<defs><linearGradient id="${redGradId}" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient>` +
      `<linearGradient id="${blueGradId}" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient></defs>` +
      `<rect x="0" y="0" width="${w}" height="${h}" fill="black"></rect>` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" fill="url(#${redGradId})" />` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" fill="url(#${blueGradId})" style="mix-blend-mode: ${o.mixBlendMode}" />` +
      `<rect x="${edgeSize}" y="${edgeSize}" width="${w - edgeSize * 2}" height="${h - edgeSize * 2}" rx="${radius}" fill="hsl(0 0% ${o.brightness}% / ${o.opacity})" style="filter:blur(${o.blur}px)" />` +
      `</svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  function surface(el, overrides) {
    if (!el || el.nodeType !== 1) return null;
    if (el.__glass) { if (overrides) Object.assign(el.__glass.fixed, overrides); el.__glass.update(); return el.__glass; }
    const fixed = { ...readOpts(el), ...(overrides || {}) };          // attributes and JS options beat the stylesheet
    const opts = { ...DEFAULTS, ...fixed };
    const uid = ++n;
    const filterId = 'glass-filter-' + uid, redGradId = 'red-grad-' + uid, blueGradId = 'blue-grad-' + uid;
    el.classList.add('glass-surface', SVG_OK ? 'glass-surface--svg' : 'glass-surface--fallback');
    let svg = null, feImage = null, channels = [], gauss = null;
    if (SVG_OK) {
      svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', 'glass-surface__filter'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
      // the filter's 100% units resolve against this <svg>: it must cover the surface exactly, with or without glass.css
      svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0;z-index:-1;overflow:hidden';
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      svg.innerHTML = `<defs><filter id="${filterId}" color-interpolation-filters="sRGB" x="0%" y="0%" width="100%" height="100%">` +
        `<feImage x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map"/>` +
        `<feDisplacementMap in="SourceGraphic" in2="map" result="dispRed"/><feColorMatrix in="dispRed" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>` +
        `<feDisplacementMap in="SourceGraphic" in2="map" result="dispGreen"/><feColorMatrix in="dispGreen" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>` +
        `<feDisplacementMap in="SourceGraphic" in2="map" result="dispBlue"/><feColorMatrix in="dispBlue" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>` +
        `<feBlend in="red" in2="green" mode="screen" result="rg"/><feBlend in="rg" in2="blue" mode="screen" result="output"/>` +
        `<feGaussianBlur in="output" stdDeviation="0.7"/></filter></defs>`;
      el.prepend(svg);
      feImage = svg.querySelector('feImage'); channels = Array.from(svg.querySelectorAll('feDisplacementMap')); gauss = svg.querySelector('feGaussianBlur');
    }
    let last = '';
    const update = () => {
      const cs = getComputedStyle(el);
      const o = Object.assign(rec.opts, DEFAULTS, readCssVars(cs), rec.fixed);
      const rect = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width || 400)), h = Math.max(1, Math.round(rect.height || 200));
      const radius = o.borderRadius != null ? +o.borderRadius : (parseFloat(cs.borderTopLeftRadius) || 20);
      const dark = isDark();
      // tint colour: white / black like the component, or a design colour from --gs-tint ("22 25 38")
      const tintRaw = cs.getPropertyValue('--gs-tint').trim();
      const tint = /^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(tintRaw) ? tintRaw : (dark ? '0 0 0' : '255 255 255');
      el.style.setProperty('--glass-frost', String(o.backgroundOpacity));
      el.style.setProperty('--glass-saturation', String(o.saturation));
      if (o.borderRadius != null) el.style.borderRadius = o.borderRadius + 'px';
      if (isForced()) {                                                      // the system's colours, nothing of ours
        el.classList.remove('glass-surface--svg', 'glass-surface--fallback');
        el.style.background = ''; el.style.webkitBackdropFilter = ''; el.style.backdropFilter = ''; el.style.boxShadow = '';
        return;
      }
      if (isPlain()) {                                                       // solid: nothing shows through
        el.classList.remove('glass-surface--svg'); el.classList.add('glass-surface--fallback');
        el.style.background = `rgb(${tint} / .97)`; el.style.webkitBackdropFilter = 'none'; el.style.backdropFilter = 'none';
        el.style.boxShadow = dark ? '0 6px 22px rgba(0,0,0,.45)' : '0 6px 22px rgba(20,28,60,.10)';
        return;
      }
      // a very tall surface (a long table) would cost the GPU a displacement pass over millions of pixels: plain frost there
      const huge = w * h > 2.4e6 || h > 2200;
      el.classList.toggle('glass-surface--svg', SVG_OK && !huge); el.classList.toggle('glass-surface--fallback', !(SVG_OK && !huge));
      if (SVG_OK && !huge) {
        const sig = [w, h, radius, JSON.stringify(o), dark].join('|');
        if (sig !== last) {
          last = sig;
          feImage.setAttribute('href', displacementMap(w, h, radius, o, redGradId, blueGradId));
          [o.redOffset, o.greenOffset, o.blueOffset].forEach((off, i) => { const c = channels[i]; c.setAttribute('scale', String(o.distortionScale + off)); c.setAttribute('xChannelSelector', o.xChannel); c.setAttribute('yChannelSelector', o.yChannel); });
          gauss.setAttribute('stdDeviation', String(o.displace));
        }
        el.style.background = `rgb(${tint} / ${o.backgroundOpacity})`;
        const bf = `url(#${filterId}) saturate(${o.saturation})`;
        el.style.webkitBackdropFilter = bf; el.style.backdropFilter = bf;
        el.style.boxShadow = dark ? SHADOW.dark : SHADOW.light;
      } else if (BF_OK) {
        el.style.background = `rgb(${tint} / ${Math.max(0.25, o.backgroundOpacity)})`;
        const bf = `blur(12px) saturate(1.8) brightness(${dark ? 1.1 : 1.2})`;
        el.style.webkitBackdropFilter = bf; el.style.backdropFilter = bf;
        el.style.boxShadow = dark ? '0 8px 32px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.1)' : '0 8px 32px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,.6)';
      } else {
        el.style.background = `rgb(${tint} / ${Math.max(0.6, o.backgroundOpacity)})`;
      }
    };
    const rec = { el, opts, fixed, update, filterId, destroy() { RO.unobserve(el); if (svg) svg.remove(); el.classList.remove('glass-surface', 'glass-surface--svg', 'glass-surface--fallback'); el.style.backdropFilter = ''; el.style.webkitBackdropFilter = ''; delete el.__glass; } };
    el.__glass = rec;
    RO.observe(el);
    update();
    return rec;
  }
  const RO = new ResizeObserver(entries => { for (const e of entries) if (e.target.__glass) e.target.__glass.update(); });
  function release(node) { if (node.__glass) node.__glass.destroy(); if (node.querySelectorAll) node.querySelectorAll('.glass-surface').forEach(e => e.__glass && e.__glass.destroy()); }
  const refresh = () => document.querySelectorAll('.glass-surface').forEach(e => e.__glass && e.__glass.update());
  if (mq && mq.addEventListener) mq.addEventListener('change', refresh);
  for (const m of PLAIN_Q) if (m.addEventListener) m.addEventListener('change', refresh);

  // Which elements become surfaces on the extension's own pages: cards, the sidebar, stat tiles, board columns, the
  // drawer, tab strips and notices. Not the per-field rows of a long list (dozens of filters would make scrolling heavy).
  // Repeated list items (memory cards, AI documents, samples, queue rows, import rows) are solid translucent sheets, not
  // surfaces: 120 memory cards as 120 refraction filters made scrolling 5x slower (glass.css styles them).
  const AUTO = '.glass-surface, .glass-r, .card:not(.field):not(.learned-item):not(.slim):not(.mem):not(.ver):not(.sample):not(.imp):not(.aprow), .side, .stat, .col, .drawer, .tabs, .mode, .notice';
  function scan(root, sel) { (root || document).querySelectorAll(sel || AUTO).forEach(e => { if (!e.__glass) surface(e); }); }
  // Extension pages enhance themselves (and anything added later); on job pages the card calls APGlass.surface() itself.
  if (typeof location !== 'undefined' && /^(chrome|moz)-extension:$/.test(location.protocol) && typeof document !== 'undefined') {
    const start = () => {
      scan();
      new MutationObserver(ms => {
        for (const m of ms) {
          for (const node of m.removedNodes) if (node.nodeType === 1 && !node.isConnected) release(node);   // re-rendered lists: drop their filters
          for (const node of m.addedNodes) if (node.nodeType === 1) { if (node.matches && node.matches(AUTO) && !node.__glass) surface(node); if (node.querySelectorAll) scan(node); }
        }
      }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
  globalThis.APGlass = { surface, scan, attach: surface, DEFAULTS, supported: SVG_OK, plain: isPlain, forced: isForced };
})();
