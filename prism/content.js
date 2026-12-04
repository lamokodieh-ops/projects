/* ApplyPilot content script: scans the page's form, fills it from a profile, learns what the user
   types, inserts essay answers, and reports page context. Injected on demand (idempotent).
   Exposes window.__applyPilot = { scan, scanAndFill, fillValues, insertText, undo, getContext, getLearned, setMode }.
   Requires lib/util.js and lib/mapper.js to be injected first. */
(function () {
  // a copy left behind by a reloaded/updated extension is dead (chrome.runtime.id is gone): replace it
  const aliveRt = () => { try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  if (window.__applyPilot && window.__applyPilot.alive && window.__applyPilot.alive()) return;
  const U = globalThis.APUtil;
  const M = globalThis.APMapper;

  const state = {
    radioOrig: new Map(),   // id -> index of the radio that was checked before we filled (-1: none)
    fillOrder: [],          // ids in the order we first changed them (Undo goes backwards)
    touched: new Map(),     // element -> value, for boxes we wrote that aren't fields of their own ("Other: please specify")
    fields: new Map(),      // id -> { el, meta }
    filledBy: new Map(),    // id -> value we set (string)
    filledKey: new Map(),
    baseline: new Map(),    // id -> value the field had when we first saw it (to spot answers you typed yourself)   // id -> {key, source} that produced the value we set (for learning from your corrections)
    originals: new Map(),   // id -> original value snapshot
    learned: new Map(),     // normLabel -> entry (pending, this page)
    mode: 'tech',
    listening: false,
    lastReport: null
  };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const textOf = el => (el && (el.innerText != null ? el.innerText : el.textContent) || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();   // (MUI's empty Select shows a zero-width space)

  // ---------------------------------------------------------------- visibility
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0 && cs.position !== 'fixed') return false;
    return true;
  }
  // ---------------------------------------------------------------- can you see it? (what a fill may write to)
  // A field you cannot see is never filled: a page could put a short visible form in front of you and an off-screen,
  // transparent one behind it (phone, EEO answers, a file input for your resume), and one press of Autofill filled both.
  // Seen: no opacity 0 or visibility: hidden on it or around it, at least 4 × 4 px, on a part of the page you can
  // scroll to, and not cut away by a box around it (a 1-px "visually hidden" wrapper, a collapsed section, the next
  // slide of a carousel). Boxes that scroll (a modal's body) don't cut anything away: you can scroll to the field.
  const upOf = n => n.assignedSlot || n.parentElement || (n.parentNode && n.parentNode.host) || null;
  const cutO = o => o === 'hidden' || o === 'clip', scrollO = o => o === 'auto' || o === 'scroll';
  // The boxes around a field, from the inside out: does one cut it away (overflow hidden or clip with the field outside
  // it, or a box under 4 px), and what is left to place on the page (a box that scrolls carries the field: the outer
  // checks look at that box), or is the field fixed to the window?
  function boxesAround(el, r) {
    const doc = el.ownerDocument, win = doc.defaultView || window, html = doc.documentElement, body = doc.body;
    const out = { cut: false, fixed: false, rx: r, ry: r };
    let pageOwnsBody = true;                                         // body's overflow is the window's unless <html> sets its own
    try { const hc = win.getComputedStyle(html); pageOwnsBody = hc.overflowX === 'visible' && hc.overflowY === 'visible'; } catch (e) { /* default */ }
    let n = el;
    for (let i = 0; n && i < 80; i++) {
      let cs; try { cs = win.getComputedStyle(n); } catch (e) { return out; }
      if (cs.position === 'fixed') { out.fixed = true; return out; }
      let p = upOf(n);
      if (cs.position === 'absolute') {                             // only its containing block and the boxes around that can cut it
        for (; p && p !== html; p = upOf(p)) { const q = win.getComputedStyle(p); if (q.position !== 'static' || q.transform !== 'none' || q.contain !== 'none') break; }
      }
      if (!p || p === html || (p === body && pageOwnsBody)) return out;   // (the window's own scrolling: shown() looks at that)
      const pc = win.getComputedStyle(p);
      if (pc.display !== 'contents') {
        const b = p.getBoundingClientRect(), ox = pc.overflowX, oy = pc.overflowY;
        if (((cutO(ox) || scrollO(ox)) && b.width < 4) || ((cutO(oy) || scrollO(oy)) && b.height < 4)) { out.cut = true; return out; }
        if (cutO(ox) && (out.rx.right <= b.left || out.rx.left >= b.right)) { out.cut = true; return out; }
        if (cutO(oy) && (out.ry.bottom <= b.top || out.ry.top >= b.bottom)) { out.cut = true; return out; }
        if (scrollO(ox)) out.rx = b;
        if (scrollO(oy)) out.ry = b;
      }
      n = p;
    }
    return out;
  }
  function shown(el) {
    if (!el || !el.isConnected || !el.getBoundingClientRect) return false;
    const doc = el.ownerDocument, win = doc.defaultView || window;
    try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; }
    catch (e) { /* older Chrome */ }
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const b = boxesAround(el, r);
    if (b.cut) return false;
    if (b.fixed) return r.right > 0 && r.bottom > 0 && r.left < win.innerWidth && r.top < win.innerHeight;   // fixed: in the window, or never
    // the page: never left of or above it (nobody can scroll there), nor right of the window on a page that does not
    // scroll sideways (a page whose own scrolling is locked downwards, by a cookie banner say, is not a hiding place)
    let vx = 'visible', rtl = false;
    try { const hc = win.getComputedStyle(doc.documentElement), bc = doc.body ? win.getComputedStyle(doc.body) : hc; vx = hc.overflowX === 'visible' && hc.overflowY === 'visible' ? bc.overflowX : hc.overflowX; rtl = hc.direction === 'rtl'; } catch (e) { /* defaults */ }
    if (b.ry.bottom + win.scrollY <= 0) return false;
    if (!rtl && b.rx.right + win.scrollX <= 0) return false;
    if (!rtl && cutO(vx) && b.rx.left >= win.innerWidth) return false;
    return true;
  }
  // What you see of a field a site hides on purpose: a styled radio's or tick box's label, a file input's drop zone or
  // its label, a select2 / chosen box, a combobox's control. That part must be seen instead of the field itself.
  function shownPart(el, kind) {
    const parts = Array.from(el.labels || []);
    if (kind === 'checkbox' || kind === 'radio') { const w = el.closest('label'); if (w) parts.push(w); parts.push(ownBox(el)); }
    if (kind === 'file') parts.push(dropzoneOf(el), el.closest('.uppy-Dashboard, .filepond--root, .dropzone, [class*="dropzone" i], [data-automation-id*="attachments" i], [data-automation-id*="file-upload" i]'));
    if (kind === 'select') parts.push(enhancedSelectUI(el));
    parts.push(widgetBox(el));
    return parts.some(p => p && p !== el && shown(p));
  }
  // Native checkbox/radio/file inputs are often visually hidden behind styled replacements.
  function isUsable(el, kind) {
    if (el.disabled) return false;
    if (kind === 'file') return el.isConnected && (shown(el) || shownPart(el, kind));   // file inputs are routinely hidden behind drop zones: the zone shows
    if (kind === 'checkbox' && el.tagName !== 'INPUT') return isVisible(el) && shown(el);   // an ARIA checkbox is the visible control itself (never one in a closed popup)
    if (kind === 'checkbox' || kind === 'radio') {
      if (!el.isConnected) return false;
      // Ashby's Yes / No: the two buttons are the question; the tick box hidden beside them only mirrors them (checked
      // means Yes). Ticked as a question of its own, every answer became Yes ("ever been a registered representative?").
      if (el.tagName === 'INPUT' && el.closest('.ashby-application-form-input-yesno')) return false;
      const cs = getComputedStyle(el);
      if (cs.display !== 'none' || el.closest('label')) return shown(el) || shownPart(el, kind);
      // custom-styled choices: the real input is display:none and a separate <label for=…> is what you click
      const lab = el.id && (el.getRootNode ? el.getRootNode() : document).querySelector && (el.getRootNode ? el.getRootNode() : document).querySelector(`label[for="${CSS.escape(el.id)}"]`);
      return !!(lab && isVisible(lab) && shown(lab));
    }
    if (el.readOnly && kind !== 'custom-select') return false;
    if (kind === 'select' && (!isVisible(el) || el.getAttribute('aria-hidden') === 'true' || !shown(el)) && enhancedSelectUI(el)) return shownPart(el, kind) && (realOptionCount(el) >= 2 || /select2/.test(String(el.className || '') + ' ' + (el.getAttribute('data-select2-id') ? 'select2' : '')));   // select2 / chosen: fill the native select (select2 searching a server starts with none)
    // a dropdown's own search box (iCIMS "— Type to Search —" inside its Country and State lists): part of that list, never
    // a question of its own (two were listed as "needs you")
    if (el.tagName === 'INPUT' && !/^(checkbox|radio|file)$/.test(kind)) {
      const root = el.getRootNode ? el.getRootNode() : document, lab = el.id && root.querySelector ? root.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      const own = [el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('title'), lab && lab.textContent].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      if (/^[\s—–-]*(type to search|type to filter|search|filter|start typing)[\s.…—–-]*$/i.test(own) && el.closest('[class*="dropdown" i], [class*="select" i], [role="listbox"], [role="combobox"], .chosen-container')) return false;
    }
    // (a searchable dropdown's input can be a 2-px box, a styled <select> a transparent one over its own box: their
    // control must show)
    return isVisible(el) && (shown(el) || ((kind === 'custom-select' || kind === 'select') && shownPart(el, kind)));
  }
  // A sign-in form: a password box with at most a couple of other fields and no file upload. Leave it to you.
  const loginCache = new WeakMap();
  function inLoginForm(el) {
    const f = el.form || (el.closest && el.closest('form,[role="form"],section,fieldset'));
    if (!f) return false;
    if (loginCache.has(f)) return loginCache.get(f);
    const pw = f.querySelectorAll('input[type="password"]').length;
    const others = Array.from(f.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=submit]):not([type=button]):not([type=checkbox]),select,textarea')).filter(isVisible);
    const r = pw >= 1 && pw <= 2 && others.length <= 2 && !f.querySelector('input[type="file"]');
    loginCache.set(f, r); return r;
  }
  // Small side forms that live next to applications: the site's job search, "get job alerts", newsletter sign-ups.
  const sideCache = new WeakMap();
  function inSideForm(el) {
    if (el.closest && el.closest('[role="search"], header nav, [class*="job-alert" i], [id*="job-alert" i], [class*="newsletter" i], [id*="newsletter" i]')) return true;
    const f = el.form || (el.closest && el.closest('form'));
    if (!f) return false;
    if (sideCache.has(f)) return sideCache.get(f);
    const act = (f.getAttribute('action') || '') + ' ' + (f.getAttribute('role') || '') + ' ' + (f.id || '') + ' ' + String(f.className || '');
    const fields = Array.from(f.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea')).filter(isVisible);
    const text = textOf(f).slice(0, 400);
    const r = !f.querySelector('input[type="file"]') && fields.length <= 4 && (/search|job-?alert|subscribe|newsletter/i.test(act) || /\b(search jobs|find jobs|job alerts?|subscribe|newsletter|talent (community|network)|sign up for (updates|alerts))\b/i.test(text));
    sideCache.set(f, r); return r;
  }
  // select2 / chosen / selectize hide the real <select> and draw their own widget next to it.
  function enhancedSelectUI(sel) {
    if (!sel || sel.tagName !== 'SELECT') return null;
    const cls = String(sel.className || '');
    let ui = null;
    { const nx = sel.nextElementSibling; if (nx && /\b(select2|chosen-container|selectize-control|ts-wrapper|choices)\b/.test(String(nx.className || ''))) ui = nx; }   // its own widget sits right after it
    if (!ui && (/select2-hidden-accessible|select2-offscreen/.test(cls) || sel.getAttribute('data-select2-id'))) {
      const own = sel.id && document.getElementById('select2-' + sel.id + '-container');                    // select2 4: "select2-<id>-container"
      ui = (own && own.closest('.select2-container, .select2')) || (sel.parentElement && sel.parentElement.querySelectorAll(':scope > .select2-container, :scope > .select2').length === 1 ? sel.parentElement.querySelector(':scope > .select2-container, :scope > .select2') : null);
    }
    if (!ui && sel.parentElement && /\bchoices\b/.test(String(sel.parentElement.className || ''))) ui = sel.parentElement;
    return ui && isVisible(ui) ? ui : null;
  }
  function realOptionCount(sel) { return Array.from(sel.options || []).filter(o => o.value && !/^(select|choose|please|--)/i.test((o.text || '').trim())).length; }
  // The widget of an enhanced select whose native <select> we fill directly (skip it during the scan).
  function isEnhancedWidget(el) {
    const box = el.closest && el.closest('.select2-container, .select2, .chosen-container, .selectize-control');
    if (!box) return false;
    const sel = box.previousElementSibling && box.previousElementSibling.tagName === 'SELECT' ? box.previousElementSibling : (box.parentElement && box.parentElement.querySelector('select'));
    if (!sel) return false;
    // select2 (with a list or searching a server: its <select> starts empty) is filled through its <select> — which then
    // drives the widget's own search when the list has to come from the server
    return realOptionCount(sel) >= 2 || /select2-hidden-accessible|select2-offscreen/.test(String(sel.className || '')) || !!sel.getAttribute('data-select2-id');
  }

  // ---------------------------------------------------------------- deep DOM (open shadow roots)
  function deepQueryAll(selector, root = document) {
    const out = [];
    const walk = node => {
      let list = [];
      try { list = node.querySelectorAll(selector); } catch (e) { list = []; }
      out.push(...list);
      let all = [];
      try { all = node.querySelectorAll('*'); } catch (e) { all = []; }
      for (const el of all) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(root);
    return out;
  }

  function rootOf(el) { const r = el.getRootNode ? el.getRootNode() : document; return r && r.querySelector ? r : document; }

  // ---------------------------------------------------------------- labels
  function byIdRef(ids, root = document) {
    const nodes = String(ids || '').split(/\s+/).filter(Boolean).map(id => {
      let n = null;
      try { n = root.getElementById ? root.getElementById(id) : root.querySelector('#' + CSS.escape(id)); } catch (e) { n = null; }
      if (!n && root !== document) n = document.getElementById(id);
      return n;
    }).filter(Boolean);
    // Google Forms points at the question title AND the " *" inside it: don't read the inner one twice ("Full name * *")
    return nodes.filter(n => !nodes.some(o => o !== n && o.contains(n))).map(textOf).filter(Boolean).join(' ');
  }

  const GENERIC_ARIA_RE = /^(?:(?:open|close|toggle|show|hide|expand|collapse)\s+)?(?:the\s+)?(?:dropdown|drop-down|select|selector|menu|list|listbox|combo\s?box|options?|choices?|picker)(?:\s+(?:trigger|button|toggle|menu|list|options?|indicator|arrow))?$|^(?:toggle|open|expand|show options|choose|select an option|select one|please select|trigger)$/i;
  function explicitLabel(el) {
    const root = rootOf(el);
    if (el.getAttribute('aria-labelledby')) {
      let ids = el.getAttribute('aria-labelledby');
      // a list that also names ITSELF ("label-id select-id": MUI's Select, BambooHR's toggle, SAP UI5's Select) reads out
      // what it shows now — "–Select–" or the answer — after the question: only the question is its label
      if (el.hasAttribute('aria-haspopup') || /^(combobox|listbox)$/.test(el.getAttribute('role') || '')) {
        const own = id => { let n = null; try { n = root.getElementById ? root.getElementById(id) : null; } catch (e) { n = null; } n = n || document.getElementById(id); return !!n && (n === el || el.contains(n)); };
        const rest = ids.split(/\s+/).filter(id => id && !own(id));
        if (rest.length) ids = rest.join(' ');
      }
      const t = byIdRef(ids, root);
      if (t) return t;
    }
    const al = el.getAttribute('aria-label');
    // an aria-label that only names the widget ("Dropdown trigger" on every list of Discover Citadel's form, "Open menu",
    // "Toggle") is no question: the box's own <label for> says which one it is — "Degree" got "Other" when the label
    // was "Dropdown trigger"
    const generic = al && GENERIC_ARIA_RE.test(al.trim());
    if (al && al.trim() && !generic) return al.trim();
    if (generic && el.id) {
      try { const sel = `label[for="${CSS.escape(el.id)}"]`, lab = root.querySelector(sel) || document.querySelector(sel), t = lab ? labelText(lab) : ''; if (t && /[\p{L}\p{N}]/u.test(t)) return t; } catch (e) { /* ignore */ }
    }
    if (el.id) {
      try {
        const sel = `label[for="${CSS.escape(el.id)}"]`;
        let lab = root.querySelector(sel) || document.querySelector(sel);
        // the same id on several boxes (a cloned block — invalid HTML, and common): the first label[for] is the first
        // box's; this box's own is the one in the smallest block around it that holds exactly one of them
        if (lab && lab !== (lab.ownerDocument || document).querySelector('#' + CSS.escape(el.id)) && root.querySelectorAll('#' + CSS.escape(el.id)).length > 1) {
          const labs = Array.from(root.querySelectorAll(sel)); let box = el.parentElement, own = null;
          for (let i = 0; i < 4 && box && !own; i++, box = box.parentElement) { const inside = labs.filter(l => box.contains(l)); if (inside.length === 1) own = inside[0]; else if (inside.length > 1) break; }
          lab = own || labs[Array.from(root.querySelectorAll('#' + CSS.escape(el.id))).indexOf(el)] || null;
        }
        if (lab) {
          const t = labelText(lab), worded = x => /[\p{L}\p{N}]/u.test(x || '');
          // a label[for] that is only the required mark ("*") beside the box's real one (Citadel's "I have checked and
          // verified…" tick box read as "*") — or an empty one before it (each office under "What is your preferred work
          // location?": an empty <label for> first, "Chicago" in a second one)
          if (!worded(t)) { const other = Array.from(root.querySelectorAll(sel)).concat(Array.from(document.querySelectorAll(sel))).map(labelText).find(worded); if (other) return other; }
          if (t) return t;
        }
      } catch (e) { /* ignore */ }
    }
    const wrap = el.closest('label');
    if (wrap) {
      const clone = wrap.cloneNode(true);
      clone.querySelectorAll('input,select,textarea,button').forEach(n => n.remove());
      const t = textOf(clone);
      if (t) return t;
    }
    const tick = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');
    // a tick box or radio followed by its text, with no <label> around either: "<input type=radio> Yes", "<input
    // type=checkbox> I certify that …" (the options used to read "1" / "0" — their values — and were never chosen)
    if (tick) { const t = followingText(el) || matrixOption(el); if (t) return t; }
    // A <label> right before the control in the same box (Ashby education: for="degree" but id="..._history-degree").
    const mine = lab => { const f = lab.getAttribute('for'); return !f || !document.getElementById(f) || document.getElementById(f) === el; };
    let sib = el.previousElementSibling, hops = 0;
    while (sib && hops < 3) {
      if (sib.tagName === 'LABEL' && !sib.querySelector('input,select,textarea') && mine(sib)) { const t = labelText(sib); if (t) return t; }
      sib = sib.previousElementSibling; hops++;
    }
    // …or after it, or anywhere in a wrapper that holds just this one box: a floating label ("<input><label>City
    // </label>"), a Material-style field with its <label> in a span behind the input
    if (!tick) {
      let box = el.parentElement;
      for (let i = 0; i < 3 && box && box !== document.body; i++, box = box.parentElement) {
        if (box.querySelectorAll('input:not([type=hidden]),select,textarea,[role="combobox"]').length > 1) break;
        const lab = Array.from(box.querySelectorAll('label')).find(l => !l.contains(el) && !l.querySelector('input,select,textarea') && mine(l));
        if (lab) { const t = labelText(lab); if (t) return t; }
      }
    }
    if (el.id) {
      const box = el.parentElement && el.parentElement.parentElement;
      const labs = box ? Array.from(box.querySelectorAll('label[for]')) : [];
      const hit = labs.find(l => { const f = l.getAttribute('for'); return f && f.length >= 3 && !document.getElementById(f) && (el.id.endsWith('-' + f) || el.id.endsWith('_' + f) || el.id.endsWith(f)); });
      if (hit && textOf(hit)) return textOf(hit);
    }
    return shadowLabel(el);
  }
  // A <label>'s own words: without the "i" of a tooltip button or the text of a help bubble inside it ("Degree i")
  function labelText(lab) {
    if (!lab.querySelector('button, [role="button"], [role="tooltip"], [class*="tooltip" i]')) return textOf(lab);
    const clone = lab.cloneNode(true);
    clone.querySelectorAll('button, [role="button"], [role="tooltip"], [class*="tooltip" i], input, select, textarea').forEach(n => n.remove());
    return textOf(clone) || textOf(lab);
  }
  // A radio or tick box alone in a table cell (a matrix: one question per row, the choices in the header row): its
  // text is its column's header — "Yes" / "No", "Strongly agree" …
  function matrixOption(el) {
    const td = el.closest('td, th'); if (!td || !td.parentElement || td.parentElement.tagName !== 'TR') return '';
    if (textOf(td)) return '';
    const tr = td.parentElement, cells = Array.from(tr.children), i = cells.indexOf(td), table = tr.closest('table');
    let head = table && table.querySelector(':scope > thead > tr:last-child');
    if (!head && table) head = Array.from(table.querySelectorAll('tr')).find(r => r !== tr && !r.querySelector('input, select, textarea') && r.children.length === cells.length) || null;
    if (!head || head === tr || head.children.length !== cells.length) return '';
    const t = textOf(head.children[i]);
    return t && t.length <= 80 ? t : '';
  }
  // The loose text right after a tick box or radio, up to the next control or block
  function followingText(el) {
    let out = '', n = el.nextSibling, hops = 0;
    while (n && hops++ < 8 && out.length < 300) {
      if (n.nodeType === Node.TEXT_NODE) out += n.textContent;
      else if (n.nodeType === Node.ELEMENT_NODE) {
        if (n.tagName === 'BR') { if (out.trim()) break; n = n.nextSibling; continue; }
        if ((n.matches && n.matches(CONTROL_SEL)) || containsControl(n)) break;
        if (/^(DIV|P|UL|OL|LI|TABLE|TR|TD|FIELDSET|HR|H[1-6]|SECTION|FORM)$/.test(n.tagName)) {
          // (a block right behind the box, holding a few words and nothing else, is its caption: "<input type=radio><div>Yes</div>")
          if (!out.trim() && /^(DIV|P)$/.test(n.tagName)) { const t = textOf(n); if (t && t.length <= 120) out = t; }
          break;
        }
        if (!NON_TEXT.test(n.tagName)) out += ' ' + textOf(n) + ' ';
      }
      n = n.nextSibling;
    }
    return out.replace(/\s+/g, ' ').trim().slice(0, 300);
  }
  // A control inside a web component (SmartRecruiters spl-*, SAP ui5-*, Lit/Stencil): its label may be a part="label"
  // element in the same shadow root, the host's label / aria-label attribute, or a light-DOM <label for="host-id">.
  const NON_TEXT = /^(STYLE|SCRIPT|TEMPLATE|LINK|NOSCRIPT|SLOT|SVG)$/i;
  function shadowLabel(el, depth = 0) {
    const root = el.getRootNode ? el.getRootNode() : null;
    if (!root || !root.host || depth > 3) return '';
    const host = root.host;
    const controls = Array.from(root.querySelectorAll(CONTROL_SEL)).filter(c => !(c.type === 'hidden'));
    if (controls.length <= 1 || controls[0] === el) {                       // the component's own label belongs to this control
      const lab = root.querySelector('[part~="label"], label, [class*="label" i]:not(input):not(select):not(textarea)');
      if (lab && !lab.contains(el) && !NON_TEXT.test(lab.tagName)) { const t = textOf(lab); if (t && t.length <= 240) return t; }
    }
    for (const a of ['label', 'aria-label', 'text', 'placeholder']) { const v = host.getAttribute(a); if (v && v.trim()) return v.trim(); }
    const viaHost = explicitLabel(host) || shadowLabel(host, depth + 1);
    if (viaHost) return viaHost;
    const slotted = textOf(host);                                  // <sl-checkbox>I am willing to relocate</sl-checkbox>: the slotted text
    if (slotted && slotted.length <= 200 && !host.querySelector('[role], option, input, select, textarea, button')) return slotted;
    const machine = host.getAttribute('formcontrolname') || host.getAttribute('name');      // Angular formcontrolname="firstName"
    return machine ? U.humanize(machine) : '';
  }

  const CONTROL_SEL = 'input,select,textarea,button,[role="combobox"],[role="listbox"],[contenteditable]:not([contenteditable="false"])';
  function containsControl(node, except) {
    if (!(node instanceof Element)) return false;
    const ctrls = node.querySelectorAll(CONTROL_SEL);
    for (const c of ctrls) if (c !== except && !(except && except.contains(c))) return true;
    return false;
  }

  // A box that takes typed text or a choice from a list (not a tick box, radio or button)
  const FIELD_CTL = 'input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),select,textarea,[role="combobox"],[contenteditable]:not([contenteditable="false"])';
  // Does this block carry a caption of its own (a <label>, or any text outside its controls)?
  function hasOwnCaption(node) {
    if (node.querySelector('label, legend')) return true;
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let t, n = 0;
    while ((t = w.nextNode()) && n++ < 300) {
      if (t.textContent.trim().length < 2) continue;
      if (t.parentElement && t.parentElement.closest('select, option, textarea, button, script, style, [role="listbox"], [role="option"]')) continue;
      return true;
    }
    return false;
  }
  // Look upward for the nearest short block of text that precedes the control.
  function contextualLabel(el, maxLevels = 6) { return contextualInfo(el, maxLevels).text; }
  // …and whether that text lies beyond another complete field (a box with its own caption): then it is that field's
  // neighbourhood — a section's intro, a caption shared by a group — rather than this box's own label.
  function contextualInfo(el, maxLevels = 6, skip = null) {
    let node = el, crossed = false;
    for (let level = 0; level < maxLevels && node && node !== document.body; level++) {
      // Within the current container, prefer label-ish elements that come before the control.
      let sib = node.previousElementSibling;
      let hops = 0;
      while (sib && hops < 6) {
        if (!NON_TEXT.test(sib.tagName) && !(sib.matches && sib.matches(CONTROL_SEL))) {         // a shadow root's <style> is not a label (nor is the [Month] list before [Day]: its options' text)
          if (!containsControl(sib, el)) { const t = textOf(sib); if (t && t.length <= 240 && !(skip && skip(t))) return { text: t, crossed, level, src: sib }; }
          else if (!crossed && sib.querySelector(FIELD_CTL) && hasOwnCaption(sib)) crossed = true;
        }
        // (a flat list — "<input> Python<br><input> Java<br>…" — is one block: its line breaks and the other options'
        // boxes don't use up the search for the question above it)
        if (!(sib.tagName === 'BR' || (sib.tagName === 'INPUT' && (sib.type === 'radio' || sib.type === 'checkbox')))) hops++;
        sib = sib.previousElementSibling;
      }
      // Text nodes directly inside the parent (or shadow root) before the control.
      const pn = node.parentNode;
      let txt = '', afterTick = false;                               // loose text behind a tick box is that option's own label, not a caption
      for (const child of (pn ? pn.childNodes : [])) {
        if (child === node) break;
        if (child.nodeType === Node.TEXT_NODE) { if (!afterTick) txt += child.textContent + ' '; }
        else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR') afterTick = child.tagName === 'INPUT' && (child.type === 'radio' || child.type === 'checkbox');
      }
      txt = txt.replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 240 && !(skip && skip(txt))) return { text: txt, crossed, level };
      const parent = node.parentElement || (pn && pn.host) || null;           // top of a shadow root: carry on from its host
      if (!parent) break;
      node = parent;
      const legend = node.tagName === 'FIELDSET' ? node.querySelector(':scope > legend') : null;
      if (legend) { const t = textOf(legend); if (t) return { text: t, crossed, level, src: legend }; }
      if (node.getAttribute && (node.getAttribute('role') === 'group' || node.getAttribute('role') === 'radiogroup')) {
        const t = node.getAttribute('aria-label') || byIdRef(node.getAttribute('aria-labelledby'));
        if (t) return { text: t, crossed, level };
      }
    }
    return { text: '', crossed, level: -1 };
  }
  // A caption in the same COLUMN: a row of captions over a row of boxes — a table's header cells, the first row of a
  // grid, "Country | Pronouns" over two boxes. The nearest text before a box there is the row's LAST caption, so every
  // box of the row used to read as that one.
  function columnLabel(el) {
    const isBox = k => k === el || k.contains(el) || (k.matches && k.matches(CONTROL_SEL)) || containsControl(k);
    const cap = k => { if (!k || isBox(k)) return ''; const t = textOf(k); return t && t.length <= 120 ? t : ''; };
    const td = el.closest('td, th');
    if (td && td.parentElement && td.parentElement.tagName === 'TR') {
      const tr = td.parentElement, cells = Array.from(tr.children), i = cells.indexOf(td);
      if (!cap(cells[i - 1]) && cells.filter(isBox).length >= 2) {      // (not a "caption | box" row)
        const table = tr.closest('table');
        let head = table && table.querySelector(':scope > thead > tr:last-child');
        if (!head) { head = tr.previousElementSibling; while (head && Array.from(head.children).some(isBox)) head = head.previousElementSibling; }
        if (head && head !== tr && head.children.length === cells.length && Array.from(head.children).filter(cap).length >= 2) { const t = cap(head.children[i]); if (t) return t; }
      }
      return '';
    }
    let cell = el;
    for (let lvl = 0; lvl < 3 && cell && cell.parentElement && cell.parentElement !== document.body; lvl++, cell = cell.parentElement) {
      const row = cell.parentElement, kids = Array.from(row.children).filter(k => !NON_TEXT.test(k.tagName)), i = kids.indexOf(cell);
      if (i < 0 || kids.length < 2 || kids.length > 24) continue;
      // one flat grid: [caption, caption, box, box] — as many captions right before the run of boxes as there are boxes
      let a = i; while (a > 0 && isBox(kids[a - 1])) a--;
      let b = i; while (b + 1 < kids.length && isBox(kids[b + 1])) b++;
      const boxes = b - a + 1;
      if (boxes >= 2) {
        let c0 = a; while (c0 > 0 && cap(kids[c0 - 1])) c0--;
        if (a - c0 === boxes) return cap(kids[c0 + (i - a)]);
        // two rows: this one is all boxes, the one before it holds one caption per box
        const prev = row.previousElementSibling;
        if (a === 0 && b === kids.length - 1 && prev && prev.children.length === kids.length && Array.from(prev.children).every(k => cap(k))) return cap(prev.children[i]);
      }
    }
    return '';
  }

  function groupLabel(el) {
    // a question's own labelled group (role=radiogroup / group with aria-labelledby, Avature) inside a section's <fieldset>
    // ("Questions", "Voluntary Self-Identification"): the question is the group's label, not the section's legend
    const own = el.closest('[role="group"],[role="radiogroup"]');
    const fs0 = el.closest('fieldset');
    if (own && fs0 && fs0.contains(own) && fs0 !== own) {
      const t = own.getAttribute('aria-label') || byIdRef(own.getAttribute('aria-labelledby'), rootOf(own));
      if (t) return undup(t);
    }
    const fs = fs0;
    if (fs) {
      const lg = fs.querySelector(':scope > legend');
      if (lg) { const t = undup(textOf(lg)); if (t) return t; }
      const al = fs.getAttribute('aria-label') || byIdRef(fs.getAttribute('aria-labelledby'));
      if (al) return al;
    }
    const grp = el.closest('[role="group"],[role="radiogroup"],[role="list"][aria-labelledby]');
    if (grp) {
      const t = grp.getAttribute('aria-label') || byIdRef(grp.getAttribute('aria-labelledby'));
      if (t) return t;
      // Nearest preceding text of the group container.
      const t2 = contextualLabel(grp, 3);
      if (t2) return t2;
    }
    // Walk up from the option's own label wrapper to find the question text.
    const wrap = el.closest('label') || el.parentElement;
    if (wrap && wrap.parentElement) {
      // …unless it's a lone checkbox that already says what it is ("I agree to receive text messages from …"): the
      // text above it then belongs to the previous question (whose "Yes" was ticking an SMS opt-in)
      if (el.type !== 'radio' && !inCheckboxGroup(el) && (explicitLabel(el) || '').split(/\s+/).filter(Boolean).length >= 6) return '';
      // from the option's own box (the largest wrapper holding just this one option) upward: the question may sit
      // right before the first option in the same block ("<p>Will you require sponsorship?</p><input type=radio> Yes …")
      let start = el.closest('label') || el;
      for (let i = 0; i < 3 && start.parentElement && start.parentElement !== document.body; i++) {
        const up = start.parentElement;
        if (up.querySelectorAll('input[type=radio], input[type=checkbox], [role="radio"], [role="checkbox"]').length > 1 || up.querySelector(FIELD_CTL)) break;
        start = up;
      }
      const t = contextualLabel(start, el.type === 'radio' ? 7 : 5);   // Taleo: the question sits in a table row above its radio table
      if (t) return t;
    }
    return '';
  }
  function inCheckboxGroup(el) {
    let g = el.parentElement;
    for (let i = 0; i < 3 && g && g !== document.body; i++, g = g.parentElement) if (g.querySelectorAll('input[type=checkbox], [role="checkbox"]').length >= 2) return true;
    return false;
  }

  // A description the page puts under a question without pointing the box at it (Ashby's "(i.e., BA, BS, MA, MS, PhD)"
  // under "Degree type", "Resume File name: Firstname Lastname – Resume"): the one in the smallest wrapper that holds
  // this box alone
  const HINT_SEL = '[class*="question-description"], [class*="field-description"], [class*="helper-text" i], [class*="helperText"], [class*="help-text" i], [class*="field-hint" i], [class*="hint-text" i]';
  function hintFor(el) {
    const d = el.getAttribute('aria-describedby');
    const t = d ? byIdRef(d, rootOf(el)) : '';
    if (t || (el.tagName === 'INPUT' && /^(radio|checkbox)$/i.test(el.type || ''))) return t.slice(0, 300);
    // [Month ▾] [Year ▾] labelled only "Month" and "Year" (tal.net): the wrapper they share says which date they are
    // ("Please enter your graduation date."), and a model guessed December 2026 without it
    { const root = rootOf(el), part = x => { const l = x.id && root.querySelector ? root.querySelector(`label[for="${CSS.escape(x.id)}"]`) : null; return /^(month|year|day|mm|yyyy|yy|dd)\s*\*?$/i.test(String((l && textOf(l)) || x.getAttribute('aria-label') || '').trim()); };
      if (part(el)) {
        let b = el.parentElement;
        for (let i = 0; i < 3 && b && b !== document.body && b.tagName !== 'FORM'; i++, b = b.parentElement) {
          const ctrls = Array.from(b.querySelectorAll('input:not([type=hidden]), select, textarea'));
          if (ctrls.length > 3 || !ctrls.every(part)) break;
          const c = b.cloneNode(true);
          c.querySelectorAll('select, option, input, textarea, button').forEach(n => n.remove());
          c.querySelectorAll('label').forEach(l => { if (l.htmlFor && ctrls.some(x => x.id === l.htmlFor)) l.remove(); });
          const x = String(c.textContent || '').replace(/\s+/g, ' ').trim();
          if (x) return x.slice(0, 300);
        }
      } }
    let box = el.parentElement;
    for (let i = 0; i < 3 && box && box !== document.body && box.tagName !== 'FORM'; i++, box = box.parentElement) {
      if (box.querySelectorAll('input:not([type=hidden]):not([aria-hidden="true"]), select, textarea, [role="combobox"]:not(input)').length > 1) break;
      const n = box.querySelector(HINT_SEL);
      if (n && !n.contains(el) && !n.querySelector('input, select, textarea, button')) { const x = textOf(n); if (x) return x.slice(0, 300); }
    }
    return '';
  }

  // A description under a radio group's question: the group itself names only its title (a recruits portal's
  // "Programs Overview", whose description ends with the line you answer Yes or No to)
  function groupHint(first) {
    let box = first.closest('[role="radiogroup"], fieldset') || first.parentElement;
    for (let i = 0; box && box !== document.body && i < 4; i++, box = box.parentElement) {
      if (Array.from(box.querySelectorAll('input:not([type=hidden]), select, textarea')).some(x => !(x.type === 'radio' && x.name === first.name))) break;
      const n = Array.from(box.querySelectorAll(`${HINT_SEL}, [class*="description" i]`)).find(x => !x.querySelector('input, select, textarea') && !x.contains(first));
      if (n) { const t = textOf(n); if (t) return t.length > 1200 ? t.slice(-1200) : t; }   // (the question is its last line: keep the end)
    }
    return '';
  }
  // An upload box whose question the form's own rules hide (a transcript box for another region: display:none around its
  // label) is no question on this page — the transcript went into two hidden ones
  function hiddenQuestion(el) {
    for (let n = el.parentElement, i = 0; n && n !== document.body && n.tagName !== 'FORM' && i < 8; n = n.parentElement, i++) {
      let cs = null; try { cs = getComputedStyle(n); } catch (e) { cs = null; }
      if (cs && cs.display === 'none') return !!String(n.textContent || '').trim();
    }
    return false;
  }

  // Nearest section heading above the control (Education / Employment / Voluntary Self-Identification ...).
  const HEADING_SEL = 'h1,h2,h3,h4,h5,h6,legend,[role="heading"],[class*="section-title"],[class*="sectionTitle"],[class*="section-header"],[class*="SectionHeader"],[data-automation-id*="Section"] > div:first-child';
  const UPLOAD_WIDGET = '.filepond--root, .uppy-Dashboard, .dz-preview, .dropzone, [class*="file-item" i], [class*="fileItem"]';
  const FILE_NAME = /\.(pdf|docx?|rtf|txt|odt|pages|png|jpe?g)$/i;
  // The legend of a small fieldset that only groups the parts of one answer — "From" over [Month][Year] — is that
  // answer's caption, not a section: the Education entry around it is (an entry's From / To lists used to be read as
  // being in a section called "From", outside Education, and were left empty)
  function captionLegend(h) {
    if (!h || h.tagName !== 'LEGEND' || !h.parentElement || h.parentElement.tagName !== 'FIELDSET') return false;
    const fs = h.parentElement;
    if (fs.querySelector('input[type=radio], input[type=checkbox], [role="radio"], [role="checkbox"], fieldset, h1, h2, h3, h4, h5, h6')) return false;
    const boxes = fs.querySelectorAll('select, input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=file])');
    return boxes.length >= 2 && boxes.length <= 3 && Array.from(boxes).every(b => b.tagName === 'SELECT' || /^\s*(mm|dd|yy|yyyy|month|day|year)\s*$/i.test(b.getAttribute('placeholder') || b.getAttribute('aria-label') || ''));
  }
  function sectionLabel(el, maxLevels = 10) {
    let node = el;
    for (let level = 0; level < maxLevels && node && node !== document.body; level++) {
      let sib = node.previousElementSibling;
      let hops = 0;
      while (sib && hops < 80) {
        let h = null;
        try { h = sib.matches(HEADING_SEL) ? sib : sib.querySelector(HEADING_SEL); } catch (e) { h = null; }
        if (h && captionLegend(h)) { h = null; if (!sib.matches(HEADING_SEL)) try { h = Array.from(sib.querySelectorAll(HEADING_SEL)).find(x => !captionLegend(x)) || null; } catch (e) { h = null; } }
        if (h && !h.closest(UPLOAD_WIDGET)) { const t = textOf(h); if (t && t.length <= 80 && !FILE_NAME.test(t)) return t; }   // a file listed by an upload widget (FilePond's <legend>) is not a section
        sib = sib.previousElementSibling; hops++;
      }
      node = node.parentElement;
      if (node && node.tagName === 'FIELDSET') { const lg = node.querySelector(':scope > legend'); if (lg && !captionLegend(lg)) { const t = textOf(lg); if (t && t.length <= 80) return t; } }
    }
    return '';
  }

  // What a section says under its heading before its questions ("If you are applying to an internship or do not have
  // professional work experience, please answer 'No'…", "…please share the date you anticipate joining full time"): the
  // text between the nearest heading above the control and the questions after it
  function sectionNote(el, maxLevels = 8) {
    let node = el;
    for (let level = 0; level < maxLevels && node && node !== document.body; level++) {
      let sib = node.previousElementSibling, hops = 0; const bits = [];
      while (sib && hops < 60) {
        let head = null; try { head = sib.matches(HEADING_SEL) ? sib : null; } catch (e) { head = null; }
        if (head) return bits.reverse().join(' ').slice(0, 700);
        if (!sib.matches('[data-applypilot-ui]') && !sib.querySelector('input:not([type=hidden]), select, textarea, [role="combobox"], [role="radio"], [role="checkbox"]')) {
          let inner = null; try { inner = sib.querySelector(HEADING_SEL); } catch (e) { inner = null; }
          const t = textOf(sib);
          if (t && t.length <= 900) bits.push(inner ? t.replace(textOf(inner), '').trim() : t);
          if (inner) return bits.reverse().join(' ').slice(0, 700);
        }
        sib = sib.previousElementSibling; hops++;
      }
      node = node.parentElement;
    }
    return '';
  }

  // Text around a (usually hidden) file input: the drop zone, its instructions and the nearest heading.
  // Dropzone.js parks its file box at the end of <body>: the n-th hidden box belongs to the n-th drop zone on the page.
  function dropzoneOf(el) {
    if (!el.classList || !el.classList.contains('dz-hidden-input')) return null;
    const boxes = Array.from(document.querySelectorAll('input.dz-hidden-input')), zones = Array.from(document.querySelectorAll('.dz-clickable, .dropzone'));
    return zones.length === boxes.length || zones.length === 1 ? zones[Math.min(boxes.indexOf(el), zones.length - 1)] : null;
  }
  // The upload widget a file input belongs to (where its attached files are listed) — never a box that also holds
  // another upload field
  function fileZone(el) {
    const dz = dropzoneOf(el); if (dz) return dz;
    const w = el.closest('.uppy-Dashboard, .filepond--root, .dropzone, [data-automation-id*="attachments" i]');
    if (w) return w;
    let node = el.parentElement, last = null;
    for (let i = 0; i < 4 && node && node !== document.body; i++, node = node.parentElement) {
      if (Array.from(node.querySelectorAll('input[type=file]')).some(x => x !== el)) break;
      last = node;
    }
    return last;
  }
  function fileContext(el) {
    const bits = [];
    const anchor = dropzoneOf(el) || el;
    // stop where another upload field begins: its file name ("…_Resume.pdf") is not this field's label
    const widget = anchor.closest('.uppy-Dashboard, .filepond--root, .dropzone, [class*="dropzone" i], [class*="upload" i]') || anchor.parentElement || anchor;
    const mine = new Set(Array.from(widget.querySelectorAll('input[type=file]')).concat([el]));
    let node = anchor.parentElement;
    for (let i = 0; i < 7 && node && node !== document.body; i++, node = node.parentElement) {
      if (Array.from(node.querySelectorAll('input[type=file]')).some(x => !mine.has(x))) break;
      const t = textOf(node);
      if (t && t.length <= 600) bits.unshift(t);
      if (t.length > 600) break;
    }
    const sec = sectionLabel(el);
    if (sec) bits.unshift(sec);
    const aid = el.getAttribute('data-automation-id') || '';
    return Array.from(new Set(bits)).join(' | ').slice(0, 700) + (aid ? ' ' + U.humanize(aid) : '');
  }

  const GENERIC_LABEL = /^\s*((please )?(enter|type|write|input|add) (your |an? )?(answer|response|text|reply)( here)?|(your |my )?(answer|response|reply)( here)?|(type|enter|write) here|search( here)?|(please )?(select|choose|pick)( (an?|one|your|the))?( (option|item|value|answer|one))?|drop ?down|combobox|text ?box|input)\s*[.…:*]*\s*$/i;
  function labelFor(el, kind) {
    let label = explicitLabel(el);
    if (kind === 'file') {
      const owner = el.closest('[aria-labelledby]');
      const named = owner ? byIdRef(owner.getAttribute('aria-labelledby'), rootOf(el)) : '';
      if (named && (!label || /^\s*(attach|upload|browse|choose file|select file)\s*$/i.test(label))) label = named;
      const around = fileContext(el);
      if (!label || !/resume|résumé|\bcv\b|cover|transcript|letter/i.test(label)) label = [label, around].filter(Boolean).join(' — ');
      return label.replace(/\s+/g, ' ').trim().slice(0, 700);
    }
    const partTitle = /^\s*(month|year|day)\s*$/i.test(el.getAttribute('title') || '') ? el.getAttribute('title') : '';   // Taleo's <select title="Year"> beside the month
    // A form builder's stock label says nothing — "Answer", "Your answer", "Search", "Select an option": the question is
    // the caption or heading around the box
    if (label && GENERIC_LABEL.test(label) && kind !== 'checkbox' && kind !== 'radio') {
      const cx = contextualInfo(el, 6, t => GENERIC_LABEL.test(t));
      const alt = columnLabel(el) || (cx.crossed ? '' : cx.text);
      if (alt) label = alt;
    }
    if (!label && kind !== 'checkbox' && kind !== 'radio') {
      label = partTitle || columnLabel(el);
      if (!label) {
        const cx = contextualInfo(el);
        label = cx.text;
        // Text found only beyond another complete field is not this box's own label. A sentence there (a section's
        // intro, the page's blurb) is dropped for the box's own placeholder, title or name — it used to become the
        // "label" of every unlabelled box after it; a short caption there is kept, with the box's own words added.
        if (cx.text && cx.crossed) {
          const own = (el.getAttribute('placeholder') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
          const machine = U.humanize(el.getAttribute('name') || el.id || '');
          const prose = cx.text.split(/\s+/).length > 8 || /[.!?]\s+\S|[.!?]$/.test(cx.text);
          const part = /^\s*(month|year|day|mm?|yy(yy)?|dd?)\s*$/i.test(own);
          if (prose && (own || machine) && !part) label = own || machine;
          else if (!prose && own && !part && !cx.text.toLowerCase().includes(own.toLowerCase())) label = cx.src && headsSeveral(cx.src) && ownWords(el) ? sharedLabel(cx.text, own, cx.src) : `${cx.text} ${own}`;   // (Breezy's second job: "Title", like the first — not "Work History Title")
        } else if (cx.text && cx.src && headsSeveral(cx.src)) {
          // one caption over several boxes of their own — Breezy's "Education" over School / Field of Study / Degree, "Work
          // History" over Title / Company / Summary, "Social Profiles" over LinkedIn / GitHub: each box is its own words,
          // not the caption (every one of them read "Education" in the Fill list)
          const own = ownWords(el);
          if (own) label = sharedLabel(cx.text, own, cx.src);
        }
      }
    }
    if (/^\s*(month|year|day|mm|yyyy|dd)\s*$/i.test(label)) {             // date-part boxes: add the field's real label
      const ff = el.closest('[data-automation-id^="formField-"]');
      const PART = /^\s*(month|year|day|mm|yyyy|dd)\s*\*?\s*$/i;
      const near = contextualLabel(el, 1);                              // "Expected Graduation Date" right before [Month][Day][Year] (Avature)
      const outer = (ff && ff.querySelector('label') && textOf(ff.querySelector('label'))) || (near && !PART.test(near) ? near : '') || contextualLabel(el.parentElement || el, 4);
      if (outer && !/^\s*(month|year|day)\s*$/i.test(outer)) label = `${outer} ${label}`;
    }
    if (!label) label = el.getAttribute('placeholder') || el.getAttribute('title') || '';
    if (!label) label = U.humanize(el.getAttribute('name') || el.id || el.getAttribute('data-automation-id') || '');
    label = label.replace(/\s*\(?\b\d{1,5}\s*\/\s*\d{2,5}\)?(\s*(characters?|chars?|words?))?\s*$/i, m => (/\d\s*\/\s*\d/.test(m) && label.replace(m, '').trim().length >= 2 ? '' : m));   // "City (0/50)" → "City"
    return undup(label).slice(0, 300);
  }
  // A caption followed by two or more boxes before the next caption heads a group of boxes, not one box.
  function headsSeveral(src) {
    let n = 0;
    for (let s = src.nextElementSibling, i = 0; s && n < 2 && i < 12; s = s.nextElementSibling, i++) {
      if (NON_TEXT.test(s.tagName)) continue;
      const isCtl = s.matches && s.matches(FIELD_CTL);
      if (!isCtl && !containsControl(s) && textOf(s)) break;                // the next caption
      n += isCtl ? 1 : s.querySelectorAll(FIELD_CTL).length;
    }
    return n >= 2;
  }
  // A box's own words — its placeholder or title — when they name the field ("School", "LinkedIn URL"); not an example
  // ("E.g. ACME Inc.", "jane@example.com", "555-0100"), a date part or a stock "Select…"
  function ownWords(el) {
    const own = (el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('aria-placeholder') || '').replace(/\s+/g, ' ').replace(/[\s*:.…]+$/, '').trim();
    if (own.length < 2 || own.length > 40 || own.split(' ').length > 5) return '';
    if (/\d|@|https?:|www\.|\.com\b|^(e\.?\s?g\b|ex\b|example|for example|such as|like\b)/i.test(own) || GENERIC_LABEL.test(own)) return '';
    if (/^\s*(month|year|day|mm?|yy(yy)?|dd?|select|choose|pick|search|type)\b/i.test(own)) return '';
    return own;
  }
  // under a section's heading the box's own words stand alone when they name a field by themselves ("School", "Title");
  // a caption ("Name") keeps them beside it ("Name First")
  const FIELD_WORDS = /^(school|university|college|institution|degree|major|minor|field of study|gpa|title|job title|position|role|company|employer|organi[sz]ation|department|industry|location|city|state|province|country|zip|zip code|postal code|address|e-?mail|phone|summary|description|website|portfolio|linkedin|github)$/i;
  function sharedLabel(caption, own, src) {
    const w = s => s.toLowerCase().match(/[a-z0-9]+/g) || [];
    const cw = w(caption), ow = w(own);
    if (ow.every(x => cw.includes(x))) return caption;                  // "Phone number" over a box that says "Phone"
    if (cw.every(x => ow.includes(x))) return own;                      // "Phone" over a box that says "Phone number"
    const heading = src.matches && src.matches(HEADING_SEL);
    return heading && (ow.length >= 2 || FIELD_WORDS.test(own)) ? own : `${caption} ${own}`;
  }
  // The same words twice in a row — LinkedIn's <span aria-hidden>Question</span><span class="visually-hidden">Question</span>,
  // Jotform's "Phone Number" question + "Phone Number" sub-label — read once.
  function undup(t) { t = String(t || '').replace(/\s+/g, ' ').trim(); const m = t.length <= 600 && t.match(/^(.{2,}?)\s*\1$/); return m ? m[1].trim() : t; }

  // ---------------------------------------------------------------- segmented dates
  // React Aria's DatePicker / DateField (and other accessible date fields) are month, day and year spinbuttons that you
  // type into one at a time; the placeholder text ("mm", "dd", "yyyy") is not a value.
  function segGroupOf(seg) { return seg.closest('[role="group"]') || seg.parentElement; }
  function segmentsOf(group) { return Array.from(group.querySelectorAll('[role="spinbutton"]')).filter(x => x.isContentEditable && isVisible(x)); }
  function segType(x) { const t = `${x.getAttribute('data-type') || ''} ${x.getAttribute('aria-label') || ''}`.toLowerCase(); return /month/.test(t) ? 'month' : /\bday/.test(t) ? 'day' : /year/.test(t) ? 'year' : ''; }
  function segEmpty(x) { return x.getAttribute('data-placeholder') === 'true' || /^empty$/i.test(x.getAttribute('aria-valuetext') || '') || !x.hasAttribute('aria-valuenow'); }
  function segDateValue(group) { const segs = segmentsOf(group); return !segs.length || segs.some(segEmpty) ? '' : segs.map(textOf).join('/'); }
  async function fillSegDate(group, v) {
    const b = dateBits(v); if (!b) return null;
    for (const x of segmentsOf(group)) {
      const t = segType(x); if (!t) continue;
      const want = t === 'month' ? String(b.m).padStart(2, '0') : t === 'day' ? String(b.d).padStart(2, '0') : String(b.y);
      try { x.focus(); } catch (e) { /* ignore */ }
      for (const ch of want) { x.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, bubbles: true, cancelable: true, composed: true })); await sleep(15); }
      await sleep(30);
      if (segEmpty(x)) { try { x.focus(); document.execCommand('insertText', false, want); } catch (e) { /* ignore */ } await sleep(40); }
    }
    try { if (document.activeElement && group.contains(document.activeElement)) document.activeElement.blur(); } catch (e) { /* ignore */ }
    await sleep(80);
    return segDateValue(group) || null;
  }

  // ---------------------------------------------------------------- scanning
  function kindOf(el) {
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return 'textarea';
    if (tag === 'SELECT') return 'select';
    if (tag === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'range', 'color'].includes(t)) return null;
      if (t === 'checkbox' || t === 'radio' || t === 'file' || t === 'email' || t === 'tel' || t === 'url' || t === 'number' || t === 'date' || t === 'month') return t;
      if (el.getAttribute('aria-haspopup') === 'dialog' || inDatePicker(el)) return 'text';     // a date picker's box (Element Plus says role=combobox): a typed date
      if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || el.getAttribute('aria-haspopup') === 'listbox') return 'custom-select';
      return 'text';
    }
    if (tag === 'BUTTON' && (el.getAttribute('aria-haspopup') === 'listbox' || el.getAttribute('role') === 'combobox')) return 'custom-select';
    if (el.getAttribute('role') === 'combobox' && tag !== 'INPUT') return el.querySelector('input:not([type=hidden]), [role="combobox"]') ? null : 'custom-select';   // Vuetify's v-field wraps the real input
    // MUI v4/v5's Select: a <div role="button" aria-haspopup="listbox"> that opens its menu in a portal (its hidden
    // native input sits beside it) — it used to be no field at all, so Degree, the EEO questions… were never filled
    if (el.getAttribute('role') === 'button' && el.getAttribute('aria-haspopup') === 'listbox' && tag !== 'INPUT') return el.querySelector('input:not([type=hidden]):not([aria-hidden="true"]), [role="combobox"]') ? null : 'custom-select';
    if (el.getAttribute('role') === 'listbox' && tag !== 'SELECT' && collapsedListbox(el)) return 'custom-select';
    // Kendo UI's DropDownList: a <span role="listbox"> that owns a popup list (aria-owns) and keeps a hidden <select>
    // inside it — its options are not in it until it opens
    if (el.getAttribute('role') === 'listbox' && tag !== 'SELECT' && (el.getAttribute('aria-owns') || el.getAttribute('aria-controls') || el.getAttribute('aria-haspopup')) && !el.querySelector('[role="option"]') && el.tabIndex >= 0) return 'custom-select';
    if (el.getAttribute('role') === 'checkbox' && tag !== 'INPUT' && !el.querySelector('input[type=checkbox]:not([aria-hidden="true"])')) return 'checkbox';   // (UI5 keeps a hidden mirror input inside)   // (a wrapper around a real one is handled through the real one)
    // a toggle switch (role="switch": MUI, Chakra, Headless UI — "Currently working here") is a tick box; only in a form,
    // never a cookie banner's
    if (el.getAttribute('role') === 'switch' && tag !== 'INPUT' && !el.querySelector('input[type=checkbox]:not([aria-hidden="true"])') && el.closest('form, [role="form"], fieldset') && !el.closest('[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="onetrust" i]')) return 'checkbox';
    if (el.isContentEditable && (el.getAttribute('role') === 'textbox' || /^(true|plaintext-only|)$/.test(el.getAttribute('contenteditable') || 'x'))) return 'contenteditable';   // Trix: contenteditable=
    return null;
  }

  // A dropdown built as a collapsed listbox (Google Forms): its options sit inside it, only the chosen one ("Choose") is
  // shown, and a click opens them in a popup layer. An open popup list (react-select's menu, Workday's prompt) shows all
  // of its options, so it is never mistaken for a field.
  function collapsedListbox(el) {
    if (el.closest('[role="combobox"]') || el.getAttribute('aria-multiselectable') === 'true') return false;
    const opts = el.querySelectorAll('[role="option"]');
    if (opts.length < 2) return false;
    let shown = 0;
    for (const o of opts) if (isVisible(o) && ++shown > 1) return false;
    return true;
  }

  const PLACEHOLDER_OPT = /^([-–—]+\s*)?((please\s+)?(select|choose|pick)(\s+(an?|one|your|the))?(\s+(option|answer|one|value|item))?|none selected|--+|—+|–+)(\s*(\.\.\.|…|[-–—]+))?$/i;   // (BambooHR writes "–Select–" with en dashes)
  function optionsOf(sel) {
    return Array.from(sel.options || []).map(o => ({ value: o.value, text: textOf(o) || o.label || o.value })).filter(o => (o.text && !/^(select|choose|please select|--|—|select one|select an option)/i.test(o.text.trim()) || o.value) && !PLACEHOLDER_OPT.test(o.text.trim()));
  }

  function isPlaceholderOption(o) {
    const t = String(textOf(o) || o.label || o.value || '').trim();
    return PLACEHOLDER_OPT.test(t) || (/^(-1|0|null|none|)$/i.test(String(o.value).trim()) && /^(month|year|day|mm|dd|yy|yyyy|select|choose|none|n\/?a|)$/i.test(t));
  }
  function ensureId(el) {
    if (!el.dataset.apId) el.dataset.apId = U.uid('f');
    return el.dataset.apId;
  }

  function currentValueOf(el, kind) {
    if (el.dataset && el.dataset.apSegdate) return segDateValue(el);
    if (kind === 'checkbox' || kind === 'radio') return isOn(el) ? 'checked' : '';
    if (kind === 'buttons') { const e = state.fields.get(el.dataset.apId); const sel = e && e.buttons ? e.buttons.find(isPressed) : null; return sel ? btnText(sel) : ''; }
    if (kind === 'file') return el.files && el.files.length ? el.files[0].name : '';
    if (kind === 'select') {
      const o = el.options[el.selectedIndex];
      if (o && isPlaceholderOption(o)) return '';                    // LinkedIn's <option value="Select an option">, Taleo's "Month" (value -1)
      if (!el.value) return '';
      const t = o ? String(textOf(o) || o.label || '').trim() : '';
      return t || el.value;                           // (a select2 search adds your choice as its first option: its text, not "id-70")
    }
    if (kind === 'custom-select') {
      if (el.tagName === 'INPUT') {
        const ctl = rsControl(el);
        if (ctl) {                                  // react-select (Greenhouse, Lever, Ashby...), antd: the choice lives in a sibling element
          const vals = chosenTexts(ctl);
          if (vals.length) return vals.join(', ');
        }
        const ep = el.closest('.el-select');                 // Element Plus: the choice replaces the placeholder text / shows as tags
        if (ep) { const t = Array.from(ep.querySelectorAll('.el-select__placeholder:not(.is-transparent), .el-select__tags-text')).map(textOf).filter(Boolean); if (t.length) return Array.from(new Set(t)).join(', '); }
        return el.value;
      }
      if (el.hasAttribute('data-placeholder')) return '';                 // Radix Select showing its placeholder
      // placeholders: Select one / Choose a month / Select... / –Select– / -- Choose -- (a dashed one used to count as your
      // answer, so EEO lists drawn as a toggle button were "kept" unanswered)
      return textOf(el).replace(/^[-–—\s]*(please\s+)?(select|choose|pick)(\s+(one|an?|the|your)\b.*?)?\s*(\.{3}|…)?[-–—\s]*$/i, '');
    }
    if (kind === 'contenteditable') return textOf(el);
    if (el.tagName === 'INPUT' && el.closest && el.closest('[data-automation-id="multiselectInputContainer"],[data-automation-id="multiSelectContainer"]')) {
      const box = el.closest('[data-automation-id^="formField-"]') || el.parentElement;
      return Array.from(box.querySelectorAll('[data-automation-id="selectedItem"]')).map(textOf).filter(Boolean).join(', ');
    }
    return el.value || '';
  }

  // ---------------------------------------------------------------- repeated groups (Work Experience 1, 2, … / Education 1, …)
  const EXP_RE = /^\s*((?:work|employment|professional|job)\s+)?(experience|employment(?: history)?|history|job|position)\s*#?\s*(\d+)\b/i;
  const EDU_RE = /^\s*(education|school)\s*#?\s*(\d+)\b/i;
  function groupHeadingText(node) {
    const lb = node.getAttribute && node.getAttribute('aria-labelledby');
    if (lb) { const t = byIdRef(lb, rootOf(node)); if (t) return t; }
    const al = node.getAttribute && node.getAttribute('aria-label');
    if (al) return al;
    for (const c of node.children || []) {
      if (/^H[1-6]$/.test(c.tagName) || c.getAttribute('role') === 'heading' || c.tagName === 'LEGEND') return textOf(c);
      const h = c.querySelector && c.querySelector(':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6,:scope > [role="heading"]');
      if (h && !c.querySelector('input,select,textarea')) return textOf(h);
    }
    return '';
  }
  // A repeated block that is numbered in its field NAMES rather than in a heading: "Employment History" with
  // employment.0.title · employment.0.company · employment.0.from · employment.0.to (and a Description box that has no
  // name at all), "Add Experience" adding employment.1.… — Citadel's own application form. Such a section has no
  // "Work Experience 1" heading to go by, so none of it was filled.
  const EXP_NAME = /^(?:employments?|experiences?|work|work[_-]?experiences?|work[_-]?history|employment[_-]?history|jobs?|positions?)[\[._-]+(\d+)[\]._-]+\w/i;
  const expNameIndex = x => { const m = String((x.getAttribute && x.getAttribute('name')) || '').match(EXP_NAME); return m ? +m[1] : null; };
  const namedExp = { at: 0, any: false, zero: false };                     // does this page have such fields at all? (asked once per scan, not per field)
  function namedExpPage() {
    if (Date.now() - namedExp.at < 400) return namedExp;
    const idx = deepQueryAll('input[name],select[name],textarea[name]').map(expNameIndex).filter(i => i != null);
    namedExp.at = Date.now(); namedExp.any = idx.length > 0; namedExp.zero = idx.includes(0);
    return namedExp;
  }
  function namedExperienceBlock(el) {
    const pg = namedExpPage(); if (!pg.any) return null;
    const addBtn = n => Array.from(n.querySelectorAll('button,[role="button"]')).some(b => /\badd\b[^.]{0,20}\b(experience|employment|position|job)\b/i.test((b.getAttribute('aria-label') || '') + ' ' + textOf(b)));
    const indexes = n => new Set(Array.from(n.querySelectorAll('input[name],select[name],textarea[name]')).map(expNameIndex).filter(i => i != null));
    let own = expNameIndex(el), node = null, n = el.parentElement;
    for (let i = 0; i < 8 && n && n !== document.body; i++, n = n.parentElement) {
      const idx = indexes(n);
      if (idx.size > 1 || addBtn(n)) break;                               // past the block: other entries, or the section's own "Add" button
      if (idx.size === 1) { if (own == null) own = [...idx][0]; if ([...idx][0] !== own) break; node = n; }
    }
    if (own == null || !node) return own != null ? { index: own + (pg.zero ? 1 : 0), node: el.parentElement } : null;
    return { index: own + (pg.zero ? 1 : 0), node };
  }
  // An experience entry with no number at all: Workable's and SmartRecruiters' "+ Add" form, Breezy's positions, Wellfound's
  // and Eightfold's entry cards, a SuccessFactors table row per job. An entry is the largest box (≤ 12 fields) that holds
  // ONE job-title and ONE company box and little else, under a Work Experience / Employment History heading; its number
  // is its place among the entries beside it. (Only the title was filled there, with your latest job, by the
  // "current title" rule — the company, dates and description stayed empty, and "Add" was pressed again on every fill.)
  const EXP_SECTION_RE = /^\s*(?:my\s+)?(?:(?:work|professional|employment|job|relevant|previous|prior|career)\s+)?(?:experiences?|employment)(?:\s+history)?\s*:?\s*$|^\s*(?:work|employment|job|career)\s+history\s*:?\s*$/i;
  const ENTRY_TITLE = /\b(job\s*)?title\b|\bposition\b|\brole\b/i;
  const ENTRY_COMPANY = /\b(company|employer|organi[sz]ation|firm)\b/i;
  const ENTRY_FIELD = /\b(title|position|role|company|employer|organi[sz]ation|firm|start|end|from|to|date|month|year|current|currently|present|location|city|state|country|description|responsibilit\w*|duties|summary|achievements?|accomplishments?|industry|details|reason|supervisor|manager|salary|type)\b/i;
  const ENTRY_BOX = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=radio]), select, textarea, [role="combobox"]:not(input), [role="switch"], [role="checkbox"]:not(input)';
  const entryCache = new WeakMap();
  function boxWords(x) {
    const machine = [x.getAttribute('name'), x.id, x.getAttribute('data-automation-id'), x.getAttribute('data-ui')].filter(Boolean).map(U.humanize).join(' ');
    return `${explicitLabel(x)} ${x.getAttribute('placeholder') || ''} ${machine}`.replace(/\s+/g, ' ');
  }
  function entryInfo(n) {
    const c = entryCache.get(n); if (c && Date.now() - c.at < 400) return c;
    const all = n.querySelectorAll(ENTRY_BOX);
    // (a box holding dozens of fields is a whole section or form: no need to look at each)
    const boxes = all.length > 40 ? Array.from(all) : Array.from(all).filter(b => b.getAttribute('aria-hidden') !== 'true' && !b.closest('[aria-hidden="true"], [data-applypilot-ui]') && (b.tagName !== 'SELECT' || isVisible(b)));
    const info = { at: Date.now(), boxes: boxes.length, title: 0, company: 0, entryish: 0 };
    if (boxes.length <= 12) for (const b of boxes) {
      const w = boxWords(b);
      // (the title and the company are typed or picked: never a tick box, a date or a description — "Current
      // Position", "Role Description", "Position type" are other questions of the same entry)
      const named = (b.tagName === 'INPUT' && /^(text|search|)$/i.test(b.getAttribute('type') || '')) || b.tagName === 'SELECT' || b.getAttribute('role') === 'combobox';
      if (named && !/\b(type|description|level|reason|summary|responsibilit\w*|phone|e-?mail|address|website|url)\b/i.test(w)) { if (ENTRY_COMPANY.test(w)) info.company++; else if (ENTRY_TITLE.test(w)) info.title++; }
      if (ENTRY_FIELD.test(w)) info.entryish++;
    }
    entryCache.set(n, info);
    return info;
  }
  const isEntry = n => { const i = entryInfo(n); return i.boxes <= 12 && i.title === 1 && i.company === 1; };
  function experienceEntry(el) {
    let node = null;
    for (let n = el.parentElement, i = 0; i < 8 && n && n !== document.body && n.tagName !== 'FORM'; i++, n = n.parentElement) {
      const info = entryInfo(n);
      if (info.boxes > 12 || info.title > 1 || info.company > 1) break;      // past our own entry: the next one, or the whole form
      if (info.title === 1 && info.company === 1) node = n;                  // (and keep climbing: the largest box that is still this one entry)
    }
    if (!node || !node.parentElement) return null;
    const info = entryInfo(node);
    if (info.entryish < Math.ceil(info.boxes * 0.6)) return null;            // a box of personal details that happens to ask for a company
    if (!EXP_SECTION_RE.test(sectionLabel(el) || '')) return null;
    const entries = Array.from(node.parentElement.children).filter(s => s === node || (s.tagName === node.tagName && isEntry(s)));
    return { index: entries.indexOf(node) + 1, node };
  }
  // Greenhouse's job boards: each job is a .employment-form (company-name-N · title-N · start-date-month-N …) under
  // .employment--container, headed by a plain "Employment" paragraph rather than a heading, with one "Add another" for
  // the section. Read as no entry at all, only the first job was filled (by the current-job rules) and "Add another"
  // was never pressed.
  function greenhouseEmployment(el) {
    const form = el.closest && el.closest('.employment-form');
    const box = form && form.parentElement;
    if (!box || !/\bemployment--container\b/.test(typeof box.className === 'string' ? box.className : '')) return null;
    const forms = Array.from(box.children).filter(x => x.classList && x.classList.contains('employment-form'));
    return { index: forms.indexOf(form) + 1, node: form };
  }
  function groupOf(el) {
    const gh = greenhouseEmployment(el);
    if (gh) return { type: 'experience', index: gh.index, node: gh.node };
    const nb = namedExperienceBlock(el);
    if (nb) return { type: 'experience', index: nb.index, node: nb.node };
    // Oleeo / tal.net repeat blocks: each label ends in "Instance N" (checked first: their headings sit in one flat form)
    const lab = explicitLabel(el) || '';
    const inst = lab.match(/\binstance\s+(\d+)\b/i);
    if (inst && /employment|experience|work history/i.test((sectionLabel(el) || '') + ' ' + document.title + ' ' + lab)) return { type: 'experience', index: parseInt(inst[1], 10), node: el.parentElement };
    let n = el.parentElement;
    for (let i = 0; i < 14 && n && n !== document.body; i++, n = n.parentElement) {
      const t = groupHeadingText(n);
      if (!t) continue;
      let m;
      const isExp = (m = t.match(EXP_RE)), isEdu = !isExp && (m = t.match(EDU_RE));
      if (!isExp && !isEdu) continue;
      // A container that holds several numbered headings (flat layout): use the closest heading above the field.
      const allHeads = Array.from(n.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],legend'));
      const heads = allHeads.filter(h => (isExp ? EXP_RE : EDU_RE).test(textOf(h)));
      if (heads.length > 1) {
        // flat layout: the field belongs to the closest heading above it — and only if THAT heading is a numbered block
        let best = null;
        for (const h of allHeads) if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) best = h;
        if (!best || !heads.includes(best)) return null;
        const mm = textOf(best).match(isExp ? EXP_RE : EDU_RE); return { type: isExp ? 'experience' : 'education', index: parseInt(mm[isExp ? 3 : 2], 10), node: n };
      }
      return isExp ? { type: 'experience', index: parseInt(m[3], 10), node: n } : { type: 'education', index: parseInt(m[2], 10), node: n };
    }
    const entry = experienceEntry(el);
    if (entry) return { type: 'experience', index: entry.index, node: entry.node };
    const flat = flatExperience(el);
    return flat ? { type: 'experience', index: flat.index, node: flat.node } : null;
  }
  // A work history laid out flat, one caption per box and no block of its own: "Industry 1 · Employer Name · Employment
  // Type · Industry 2 · Employer Name · Employment Type" under "Employment / Internship Experience" (Ardea, on Ashby).
  // A numbered caption ("Industry 2") starts that job's boxes; with no numbers at all, the second "Employer Name" is the
  // second job's. (Both employer boxes used to get your current employer.)
  const FLAT_EXP_SECTION = /\b(employment|work|internship|professional|job)\b[^.]{0,40}\b(experiences?|history)\b|^\s*(experiences?|employment)\s*$/i;
  const FLAT_NOT = /\b(address|street|line|phone|e-?mail|references?|referees?)\b/i;
  const flatExp = { at: 0, by: new WeakMap(), secs: new Map() };
  function flatIndexes(sec) {
    const map = new Map();
    const boxes = deepQueryAll(ENTRY_BOX).filter(x => !x.closest('[data-applypilot-ui]') && x.getAttribute('aria-hidden') !== 'true' && !x.closest('[aria-hidden="true"]') && (sectionLabel(x) || '') === sec);
    if (boxes.length < 2 || boxes.length > 40) return map;
    const rows = boxes.map(x => { const lab = U.normalizeLabel(explicitLabel(x) || ''), m = lab.match(/^(.*?[a-z])\s*#?\s*(\d{1,2})$/); return { x, lab, base: m ? m[1].trim() : '', n: m ? +m[2] : 0 }; });
    const nums = new Map();                                        // a numbered caption's words → the numbers it comes with
    for (const r of rows) if (r.base && !FLAT_NOT.test(r.base)) { if (!nums.has(r.base)) nums.set(r.base, new Set()); nums.get(r.base).add(r.n); }
    const leaders = [...nums.entries()].filter(([, set]) => set.size >= 2).map(([base]) => base);
    if (leaders.length) {
      let cur = 0; const under = new Map(), assign = [];
      for (const r of rows) {
        if (r.base && leaders.includes(r.base)) { cur = r.n; assign.push([r, cur]); continue; }
        if (cur && r.lab && !r.base && ENTRY_FIELD.test(r.lab)) { assign.push([r, cur]); if (!under.has(r.lab)) under.set(r.lab, new Set()); under.get(r.lab).add(cur); }
      }
      // (the boxes under one number come again under the next — or every box is numbered: "Employer 1 · Title 1 · Employer 2 …")
      if (leaders.length >= 2 || [...under.values()].some(set => set.size >= 2)) { for (const [r, i] of assign) map.set(r.x, i); return map; }
    }
    const counts = new Map(); for (const r of rows) if (r.lab) counts.set(r.lab, (counts.get(r.lab) || 0) + 1);
    if (![...counts.entries()].some(([lab, n]) => n >= 2 && ENTRY_COMPANY.test(lab))) return map;
    const seen = new Map();
    for (const r of rows) { if (!r.lab || (counts.get(r.lab) || 0) < 2 || !ENTRY_FIELD.test(r.lab)) continue; const k = (seen.get(r.lab) || 0) + 1; seen.set(r.lab, k); map.set(r.x, k); }
    return map;
  }
  function flatExperience(el) {
    if (Date.now() - flatExp.at > 400) { flatExp.at = Date.now(); flatExp.by = new WeakMap(); flatExp.secs = new Map(); }
    if (flatExp.by.has(el)) return flatExp.by.get(el);
    const sec = sectionLabel(el) || '';
    let res = null;
    if (FLAT_EXP_SECTION.test(sec)) {
      if (!flatExp.secs.has(sec)) flatExp.secs.set(sec, flatIndexes(sec));
      const i = flatExp.secs.get(sec).get(el);
      if (i) res = { index: i, node: el.parentElement };
    }
    flatExp.by.set(el, res);
    return res;
  }
  function parseMonYear(s) {
    s = String(s || '').trim();
    if (!s || /present|current|now/i.test(s)) return null;
    const m = s.match(/([A-Za-z]+)\.?\s+(\d{4})/); if (m) return { month: U.monthNumber(m[1]), year: +m[2] };
    const y = s.match(/(\d{4})/); return y ? { month: 0, year: +y[1] } : null;
  }
  // One entry of your education history seen as a profile, so the usual School / Degree / Major / dates rules fill it.
  const EDU_KEYS = /^(school|schoolLocation|highSchool|degree|educationLevel|degreeCompleted|major|minor|gpa|gpaScale|gradDate|eduStart|eduStartMonth|eduStartYear|eduEndMonth|eduEndYear|location|city)$/;
  function educationProfile(profile, ed) {
    const my = s => { const d = parseMonYear(s); return d ? { m: d.month ? U.monthName(d.month) : '', y: String(d.year) } : { m: '', y: '' }; };
    const st = my(ed.start), en = my(ed.end);
    const level = ed.level === 'secondary' ? 'High School' : /^doctor/i.test(ed.degree || '') ? 'Doctorate' : /^master/i.test(ed.degree || '') ? "Master's" : /^bachelor/i.test(ed.degree || '') ? "Bachelor's" : /^associate/i.test(ed.degree || '') ? "Associate's" : '';
    return { ...profile, school: ed.school || '', highSchool: ed.level === 'secondary' ? ed.school || '' : '', schoolLocation: ed.location || '', degree: ed.degree || '', educationLevel: level,
      major: ed.major || '', majorOptions: ed.major ? [ed.major] : [], minor: ed.minor || '', gpa: ed.gpa || '', gpaExact: '', gpaScale: ed.gpaScale || profile.gpaScale,
      gradMonth: en.m, gradYear: en.y, startMonth: st.m, startYear: st.y, courses: [], coursework: '' };
  }
  function isCurrent(exp) {
    if (!exp.end || /present|current|now/i.test(exp.end)) return true;
    const d = parseMonYear(exp.end); if (!d) return false;
    const now = new Date(); return d.year > now.getFullYear() || (d.year === now.getFullYear() && (d.month || 12) >= now.getMonth() + 1);
  }
  // Decide what an experience-block field gets from experiences[index-1]. Returns {value, key} | {skip:true} | null.
  function experienceDecision(el, meta, exp) {
    const aid = (el.getAttribute('data-automation-id') || '') + ' ' + (el.getAttribute('name') || '') + ' ' + (el.id || '');
    const L = (U.normalizeLabel(meta.label) + ' ' + U.normalizeLabel(U.humanize(aid))).trim();
    // start/end context from containers (Workday: formField-startDate / formField-endDate; others: "From"/"To")
    let which = '';
    let n = el;
    for (let i = 0; i < 6 && n && !which; i++, n = n.parentElement) {
      const a = ((n.getAttribute && (n.getAttribute('data-automation-id') || '')) + ' ' + (n.id || '')).toLowerCase();
      const lab = n !== el && n.querySelector ? textOf(n.querySelector(':scope > label, :scope > legend, :scope > div > label') || {}) : '';
      if (/start|from|begin/.test(a) || /^(from|start)/i.test(lab)) which = 'start';
      else if (/end|to\b|until/.test(a) || /^(to|end)/i.test(lab)) which = 'end';
    }
    if (!which) { if (/\b(from|start)\b/.test(L)) which = 'start'; else if (/\b(to|end|until)\b/.test(L)) which = 'end'; }
    const isMonth = /\bmonth\b/.test(L), isYear = /\byear\b/.test(L);
    // (a "From" / "To" box that only says it is a date by its mask: "MM/dd/yyyy" — a SuccessFactors background row)
    const isDateish = which && (isMonth || isYear || meta.kind === 'date' || meta.kind === 'month' || /date/.test(L) || /\b(mm|yyyy)\b/i.test(meta.placeholder || ''));
    const current = isCurrent(exp);
    if (meta.kind === 'checkbox' && /current|present|still/.test(L)) return { key: 'exp.current', value: current ? 'yes' : 'no' };
    if (isDateish) {
      if (which === 'end' && current) return { skip: true };
      const d = parseMonYear(which === 'start' ? exp.start : exp.end); if (!d) return null;
      const wd = /^dateSection(Month|Year)-input$/.test(el.getAttribute('data-automation-id') || '');
      if (isMonth && !isYear) return d.month ? { key: `exp.${which}Month`, value: wd ? `${String(d.month).padStart(2, '0')}/${d.year}` : String(d.month).padStart(2, '0') } : null;
      if (isYear && !isMonth && wd && d.month) return { key: `exp.${which}Year`, value: `${String(d.month).padStart(2, '0')}/${d.year}` };
      if (isYear && !isMonth) return { key: `exp.${which}Year`, value: String(d.year) };
      if (meta.kind === 'date') return { key: `exp.${which}`, value: `${d.year}-${String(d.month || 1).padStart(2, '0')}-01` };
      if (meta.kind === 'month') return { key: `exp.${which}`, value: `${d.year}-${String(d.month || 1).padStart(2, '0')}` };
      return { key: `exp.${which}`, value: d.month ? `${String(d.month).padStart(2, '0')}/${d.year}` : String(d.year) };
    }
    const yesNo = meta.kind === 'select' || meta.kind === 'radio' || meta.kind === 'custom-select' || meta.kind === 'buttons';
    if (yesNo && /\b(current|present) employer\b|\bstill (work|employed)\b|\bcurrently (work|employed)\b/.test(L)) return { key: 'exp.isCurrent', value: current ? 'Yes' : 'No' };
    if (/\b(contact|reach out to) (this|your|the) (employer|company|reference)\b|\bmay we contact\b|\bcan we contact\b/.test(L)) return { key: 'exp.contact', value: current ? 'No' : 'Yes' };
    if (/\breason for (leaving|wanting to leave)|\bwhy (did|are) you (leave|leaving)\b/.test(L)) return { key: 'exp.reasonLeaving', value: current ? 'I am not leaving. I hold this role part-time during the semester and am applying for a summer program.' : (/intern|fellow|program|participant|assistant/i.test(exp.title || '') ? `The ${/fellow/i.test(exp.title || '') ? 'fellowship' : /intern/i.test(exp.title || '') ? 'internship' : 'program'} ended${exp.end ? ' in ' + exp.end : ''}.` : `The role ended${exp.end ? ' in ' + exp.end : ''}.`) };
    if (/\b(employment|employer|job|contract|work) type\b|\btype of (employment|role|position)\b/.test(L)) {
      const intern = /\bintern/i.test(exp.title || ''), part = /\b(fellow|assistant|tutor|part[- ]time)\b/i.test(exp.title || '');
      if (yesNo) return { key: 'exp.type', value: intern ? ['Internship', 'Intern'] : part ? ['Part time', 'Part-time', 'Other'] : ['Internship', 'Other'] };
      // typed ("Employment Type" beside "Employer Name", Ardea): what the job's own title says, and nothing when it
      // does not say — never the question bank's "Internship" for a job that was not one
      if (meta.kind !== 'text') return null;
      return intern ? { key: 'exp.type', value: 'Internship' } : part ? { key: 'exp.type', value: 'Part-time' } : { leave: true };
    }
    if (/\bindustry\b|\bother\b/.test(L)) return null;
    if (/\b(job title|title|position|role)\b/.test(L) && !/description|responsib/.test(L)) return { key: 'exp.title', value: exp.title || '' };
    if (/\b(company|employer|organi[sz]ation|firm)\b/.test(L)) return { key: 'exp.company', value: exp.company || '' };
    if (/\b(location|city)\b/.test(L)) return { key: 'exp.location', value: exp.location || '' };
    if (/\b(description|responsibilit\w*|duties|summary|accomplishments?|achievements?|details)\b/.test(L) || (meta.kind === 'textarea' && L.length < 60)) return { key: 'exp.description', value: String(exp.description || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => '• ' + x).join('\n') };
    return null;
  }
  function experienceGroups() {
    const seen = new Map();
    for (const el of deepQueryAll('input,textarea,select')) { const g = groupOf(el); if (g && g.type === 'experience' && !seen.has(g.index)) seen.set(g.index, g.node); }
    return seen;
  }
  // "Add Experience", "Add Another Work Experience", "+ Add Position", "Add employment" — or a bare "+ Add" / "Add" in a
  // Work Experience / Employment History section. (No word boundary after the noun: a button's text is often the same
  // words in several spans run together — "Add ExperienceAdd Experience".)
  const ADD_EXP_RE = /\badd\b(?:\s+(?:another|new|a|an|more|one more))?(?:\s+(?:work|professional|employment|job))?\s+(?:experience|position|employment|employer|work history)/i;
  function findAddExperienceButton() {
    const btns = deepQueryAll('button,[role="button"]');
    const label = b => (b.getAttribute('aria-label') || '') + ' ' + textOf(b);
    // (never one of another section: "Add position" under Positions of Responsibility, "Add" under Education)
    const OTHER_SEC = /education|language|website|certification|skill|reference|volunteer|leadership|responsibilit|extracurricular|activit|project/i;
    // (Greenhouse: the "Add another" of the employment section itself, never Education's beside it)
    const gh = deepQueryAll('.employment--container').find(isVisible);
    if (gh) { const g = Array.from(gh.querySelectorAll('button,[role="button"]')).find(x => !x.closest('.employment-form') && /^\s*\+?\s*add\b/i.test(label(x)) && isVisible(x)); if (g) return g; }
    let b = btns.find(x => ADD_EXP_RE.test(label(x)) && isVisible(x) && !x.closest('[data-applypilot-ui]') && !OTHER_SEC.test(sectionLabel(x)));
    if (b) return b;
    return btns.find(x => /^\s*\+?\s*add( another| more| new)?\s*$/i.test(label(x)) && isVisible(x) && (EXP_SECTION_RE.test(sectionLabel(x)) || /work experience|experience|employment|work history/i.test(sectionLabel(x) + ' ' + textOf(x.parentElement && x.parentElement.parentElement || x))) && !OTHER_SEC.test(sectionLabel(x)));
  }
  // The Work Experience section already shows boxes that are not read as an entry: pressing its Add button adds an
  // empty entry on every fill
  function unreadEntryBefore(btn) {
    const heads = deepQueryAll(HEADING_SEL).filter(h => EXP_SECTION_RE.test(textOf(h)) && (h.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING));
    const h = heads[heads.length - 1]; if (!h) return false;
    return deepQueryAll(ENTRY_BOX).some(x => isVisible(x) && (h.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) && (x.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING) && !x.closest('[data-applypilot-ui]'));
  }
  // Make the number of Work Experience blocks match the profile (adds missing ones, removes parser extras).
  async function syncExperienceBlocks(n) {
    let groups = experienceGroups();
    const hasSection = groups.size > 0 || deepQueryAll('.employment--container').length > 0 || deepQueryAll('h1,h2,h3,h4,h5,h6,[role="heading"],[class*="section-header"],[class*="section-title"]').some(h => EXP_SECTION_RE.test(textOf(h)));
    if (!hasSection || !n) return { added: 0, removed: 0 };
    let added = 0, removed = 0, stuck = false;
    for (let guard = 0; groups.size < n && guard < 12; guard++) {
      const btn = findAddExperienceButton(); if (!btn) break;
      if (!groups.size && unreadEntryBefore(btn)) break;
      if (groups.size && (btn.disabled || btn.getAttribute('aria-disabled') === 'true')) { stuck = true; break; }
      btn.click(); added++;
      for (let i = 0; i < 12; i++) { await sleep(150); if (experienceGroups().size > groups.size) break; }
      const next = experienceGroups(); if (next.size <= groups.size) { stuck = true; break; } groups = next;
    }
    // Workable & co. take one job at a time: the open entry has its own Save, and "+ Add" is gone (or does nothing) until
    // that entry is saved. Prism never presses Save, so it fills your latest job and the card lists the others for you
    // to add by hand (only the latest one used to be filled, with no word about the rest).
    if (groups.size && groups.size < n && (stuck || !findAddExperienceButton())) {
      const SAVE_RE = /^\s*(save|save (entry|experience|position|job|employment|changes)|done|update)\s*$/i;
      const saveIn = node => !!node && Array.from(node.querySelectorAll('button,[role="button"],input[type=button]')).some(b => isVisible(b) && SAVE_RE.test(textOf(b) || b.getAttribute('aria-label') || b.value || ''));
      const open = [...groups.values()].find(saveIn);
      if (open) { state.byHandNode = open; return { added, removed, oneAtATime: groups.size }; }
    }
    const extras = [...groups.keys()].filter(k => k > n).sort((a, b) => b - a);
    for (const k of extras) {
      const node = groups.get(k);
      const del = node && Array.from(node.querySelectorAll('button,[role="button"]')).find(x => /delete|remove/i.test((x.getAttribute('aria-label') || '') + ' ' + textOf(x) + ' ' + (x.getAttribute('data-automation-id') || '')));
      if (del) { del.click(); removed++; await sleep(300); }
    }
    return { added, removed };
  }

  // If a section like "Education" has an Add button but no block yet, add one.
  async function ensureSectionBlock(headingRe, blockRe) {
    const heads = deepQueryAll('h2,h3,h4,h5,[role="heading"]');
    const sec = heads.find(h => headingRe.test(textOf(h)));
    if (!sec || heads.some(h => blockRe.test(textOf(h)))) return false;
    let box = sec.parentElement; for (let i = 0; i < 3 && box && !box.querySelector('button'); i++) box = box.parentElement;
    // (the section's own Add button: after its heading, with no other heading in between — never "Add another
    // preference" further up the page)
    const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;
    const ownSection = b => (sec.compareDocumentPosition(b) & FOLLOWS) && !heads.some(h => h !== sec && !h.contains(b) && (sec.compareDocumentPosition(h) & FOLLOWS) && (h.compareDocumentPosition(b) & FOLLOWS));
    const btn = box && Array.from(box.querySelectorAll('button,[role="button"]')).find(b => /^\s*(\+\s*)?add\b/i.test(textOf(b) || b.getAttribute('aria-label') || '') && ownSection(b));
    if (!btn) return false;
    // an entry is already open (its fields sit between the heading and the Add button — Workable, SmartRecruiters): a
    // second fill must not add another school
    const between = x => (sec.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) && (x.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (Array.from(box.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]), select, textarea, [role="combobox"]')).some(x => isVisible(x) && between(x))) return false;
    btn.click();
    for (let i = 0; i < 12; i++) { await sleep(150); if (deepQueryAll('h2,h3,h4,h5,[role="heading"]').some(h => blockRe.test(textOf(h)))) return true; }
    return false;
  }

  function scan() {
    state.fields.clear();
    const out = [];
    const radioGroups = new Map();
    const segGroups = new Set();
    const nodes = deepQueryAll('input,select,textarea,button[aria-haspopup="listbox"],[role="button"][aria-haspopup="listbox"],[role="combobox"],[role="listbox"],[role="checkbox"],[role="switch"],[contenteditable]:not([contenteditable="false"])');
    for (const el of nodes) {
      if (el.closest('[data-applypilot-ui]')) continue;
      if (el.getAttribute('role') === 'spinbutton' && el.isContentEditable) {     // month / day / year segments: one date field
        const grp = segGroupOf(el);
        if (!grp || segGroups.has(grp) || !isVisible(grp) || !shown(grp)) continue;
        segGroups.add(grp);
        const id = ensureId(grp); grp.dataset.apSegdate = '1';
        const lab = byIdRef(grp.getAttribute('aria-labelledby'), rootOf(grp)) || contextualLabel(grp) || '';
        const meta = { id, kind: 'text', segdate: true, label: lab.replace(/\s+/g, ' ').trim().slice(0, 300), groupLabel: '', name: '', idAttr: grp.id || '', aid: '', placeholder: segmentsOf(grp).map(x => x.getAttribute('data-type') === 'year' ? 'yyyy' : x.getAttribute('data-type') === 'day' ? 'dd' : 'mm').join('/'),
          autocomplete: '', options: [], maxlength: 0, required: grp.getAttribute('aria-required') === 'true', currentValue: segDateValue(grp), accept: '', hint: hintFor(grp), section: sectionLabel(grp), multiple: false };
        state.fields.set(id, { el: grp, meta });
        if (!state.baseline.has(id)) state.baseline.set(id, meta.currentValue);
        out.push(meta);
        continue;
      }
      if (isEnhancedWidget(el)) continue;
      if (el.closest('.iti__flag-container, .iti__country-container, .react-tel-input .flag-dropdown')) continue;   // a phone box's flag list (intl-tel-input, react-phone-input-2): the number is typed with its country code
      if (inLoginForm(el)) continue;                 // never type into a sign-in form (email + password)
      if (inSideForm(el)) continue;                  // job search box, job-alert / newsletter sign-up: not the application
      const kind = kindOf(el);
      if (!kind) continue;
      if (kind === 'file' && (el.hasAttribute('webkitdirectory') || el.hasAttribute('directory'))) continue;
      if ((kind === 'text' || kind === 'textarea') && isOtherBox(el)) continue;   // a folder picker (Uppy's "browse folders") is not where a resume goes
      if (kind !== 'file' && (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"]')) && el.tabIndex < 0 && !(el.tagName === 'SELECT' && enhancedSelectUI(el))) continue;   // react-select's hidden "required" twin, intl-tel search, React Aria's hidden <select> (select2 hides its <select> the same way: that one is the field)
      if (el.tagName === 'BUTTON' && el.parentElement && el.parentElement.querySelector(':scope > input[role="combobox"]') && el.parentElement.querySelectorAll('input,select,textarea,button').length <= 3) continue;   // a combobox's ▾ button beside its input (React Aria ComboBox) is not a second field
      if (!isUsable(el, kind)) continue;
      if (kind === 'file' && hiddenQuestion(el)) continue;
      if (kind === 'radio') {
        const key = (el.form ? 'f' : 'd') + ':' + (el.name || ensureId(el));
        if (!radioGroups.has(key)) radioGroups.set(key, []);
        radioGroups.get(key).push(el);
        continue;
      }
      const id = ensureId(el);
      const meta = {
        id, kind,
        label: labelFor(el, kind),
        groupLabel: kind === 'checkbox' ? groupLabel(el) : '',
        name: el.getAttribute('name') || '',
        idAttr: el.id || el.getAttribute('data-automation-id') || '',
        aid: el.getAttribute('data-automation-id') || (el.closest('[data-automation-id^="formField-"]') || { getAttribute: () => '' }).getAttribute('data-automation-id').replace(/^formField-/, '') || '',
        placeholder: el.getAttribute('placeholder') || '',
        autocomplete: el.getAttribute('autocomplete') || '',
        options: kind === 'select' ? optionsOf(el) : [],
        maxlength: (el.maxLength && el.maxLength > 0) ? el.maxLength : (parseInt(el.getAttribute('data-maxlength') || el.getAttribute('maxlength') || '0', 10) || 0),
        required: !!(el.required || el.getAttribute('aria-required') === 'true' || /\*/.test(explicitLabel(el))),
        currentValue: currentValueOf(el, kind),
        accept: el.getAttribute('accept') || '',
        hint: hintFor(el),
        section: sectionLabel(el),
        sectionNote: sectionNote(el),
        inputmode: el.getAttribute('inputmode') || '',
        multiple: !!el.multiple
      };
      const grp = groupOf(el);
      if (grp) { meta.groupType = grp.type; meta.groupIndex = grp.index; }
      else {                                                            // Greenhouse's second education entry: school--1, degree--1 …
        const gh = String(el.id || el.name || '').match(/^(school|degree|discipline|start-month|start-year|end-month|end-year|gpa)--(\d+)$/);
        if (gh && +gh[2] >= 1) { meta.groupType = 'education'; meta.groupIndex = +gh[2] + 1; }
      }
      if (kind === 'checkbox' && meta.groupLabel && meta.groupLabel !== meta.label) meta.question = meta.groupLabel;
      // a "None of these" box: the other choices beside it, so the question bank can tell whether none of them is yours
      if (kind === 'checkbox' && meta.question && /^\s*(none|i have(n't| not) used any|no experience with any)\b/i.test(meta.label)) {
        const box = el.closest('fieldset, [role="group"], [role="list"], ul, ol') || (el.parentElement && el.parentElement.parentElement);
        if (box) meta.groupOptions = Array.from(box.querySelectorAll('input[type=checkbox], [role="checkbox"]')).filter(c => c !== el).map(c => explicitLabel(c) || c.value || btnText(c)).filter(Boolean).slice(0, 60);
      }
      // a bare "Name" / "Phone" / "City" under "Emergency contact", "References" or "Work experience": the section is
      // part of the question (three different "Name" boxes were one question to the card, and to what Prism remembers)
      if (!meta.groupType && kind !== 'file' && meta.label && meta.section && meta.label.split(/\s+/).length <= 3 && M.foreignSection && M.foreignSection(meta.section, meta.label) && !meta.label.toLowerCase().includes(meta.section.toLowerCase())) meta.label = `${meta.section} — ${meta.label}`;
      state.fields.set(id, { el, meta });
      if (!state.baseline.has(id)) state.baseline.set(id, meta.currentValue);
      out.push(meta);
    }
    for (const [, radios] of radioGroups) {
      const first = radios[0];
      const id = ensureId(first);
      radios.forEach(r => { r.dataset.apGroup = id; });
      const options = radios.map((r, i) => ({ value: r.value, text: explicitLabel(r) || U.humanize(r.value), index: i }));
      // a group named only by a title ("Programs Overview") whose description ends with what you answer Yes or No to ("…I
      // am a sophomore/second-year student with a graduation date of winter 2028/spring 2029"): that line is the question
      let rLabel = groupLabel(first) || contextualLabel(first.closest('label') || first) || U.humanize(first.name), rTitle = '';
      const rHint = hintFor(first) || groupHint(first);
      if (rHint && rLabel && !/\?/.test(rLabel) && rLabel.replace(/\*/g, '').trim().split(/\s+/).length <= 4) {
        const last = rHint.split(/(?<=[.?!])\s+(?=[A-Z])/).map(x => x.trim()).filter(Boolean).pop() || '';
        if (last.length <= 220 && /^(i am|i'm|i have|i will|i can|i confirm|are you|do you|will you|have you|is your|can you|would you)\b/i.test(last)) { rTitle = rLabel; rLabel = last; }
      }
      const meta = {
        id, kind: 'radio',
        label: rLabel, title: rTitle,
        name: first.name || '',
        idAttr: first.id || '',
        placeholder: '', autocomplete: '',
        options,
        maxlength: 0,
        required: radios.some(r => r.required || r.getAttribute('aria-required') === 'true'),
        currentValue: (radios.find(r => r.checked) ? (explicitLabel(radios.find(r => r.checked)) || radios.find(r => r.checked).value) : ''),
        accept: '', hint: rHint, section: sectionLabel(first), sectionNote: sectionNote(first)
      };
      state.fields.set(id, { el: first, meta, radios });
      out.push(meta);
    }
    // Button groups that act as single-choice questions (Ashby Yes/No, role=radiogroup made of divs, toggle buttons).
    for (const g of buttonGroups()) {
      const id = ensureId(g.box);
      const options = g.buttons.map((b, i) => ({ value: String(i), text: btnText(b), index: i }));
      const sel = g.buttons.find(isPressed);
      const meta = { id, kind: 'buttons', label: g.label, name: '', idAttr: g.box.id || '', placeholder: '', autocomplete: '', options, maxlength: 0,
        required: /\*|required/i.test(g.label) || g.box.getAttribute('aria-required') === 'true' || !!g.box.closest('[class*="required" i]'), currentValue: sel ? btnText(sel) : '', accept: '', hint: '', section: sectionLabel(g.box), sectionNote: sectionNote(g.box) };
      state.fields.set(id, { el: g.box, meta, buttons: g.buttons });
      out.push(meta);
    }
    // Keep DOM order for radio groups (approximate by first radio position).
    out.sort((a, b) => {
      const ea = state.fields.get(a.id).el, eb = state.fields.get(b.id).el;
      return (ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });
    return out;
  }

  function isPressed(b) {
    return b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-selected') === 'true' || /^(on|checked|active|selected)$/.test(b.getAttribute('data-state') || '') ||
      String(b.className || '').split(/\s+/).some(c => /^_?(active|selected|checked|isSelected|is-selected|is-active|on)(_|$)/i.test(c));
  }
  // A choice button's text: its own, or — for ARIA radios that are just the circle (Google Forms' div[role=radio], the
  // visible "Yes" is a sibling span) — its aria-label / data-value / the label around it.
  function btnText(b) {
    let own = textOf(b);
    if (own && b.querySelector('[aria-hidden="true"]')) {          // Typeform's key hint: "A 2027" → "2027"
      const c = b.cloneNode(true); c.querySelectorAll('[aria-hidden="true"]').forEach(n => n.remove());
      const t = (c.textContent || '').replace(/\s+/g, ' ').trim(); if (t) own = t;
    }
    if (own) return own;
    const a = (b.getAttribute('aria-label') || b.getAttribute('data-value') || b.getAttribute('data-answer-value') || '').trim();
    if (a) return a.replace(/\s+/g, ' ');
    // Radix / shadcn RadioGroup items are empty buttons named by a <label for> beside them
    const ex = explicitLabel(b); if (ex) return ex;
    return (b.getAttribute('value') || '').trim();
  }
  function phonePicker(el) { return !!(el && el.closest && (el.closest('.iti, .PhoneInput, .react-tel-input') || (el.classList && el.classList.contains('iti__tel-input')))); }
  function intlPhone(v, p) {
    const s = String(v || '').trim(); if (!s || s.startsWith('+')) return s;
    const cc = String((p && p.phoneCountryCode) || '').match(/\+\s*(\d{1,3})/);   // "United States (+1)"
    const dial = cc ? cc[1] : /^(united states|us|usa|u\.s\.a?\.?)$/i.test(String((p && p.country) || '').trim()) ? '1' : '';
    if (!dial) return s;
    const digits = s.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith(dial)) return '+' + digits;          // the country code is already there
    return '+' + dial + ' ' + s;
  }
  // checked? — a native checkbox/radio, or an ARIA one (Radix button[role=checkbox], Google Forms div[role=checkbox])
  function isOn(el) { return el.tagName === 'INPUT' ? !!el.checked : el.getAttribute('aria-checked') === 'true'; }
  function buttonGroups() {
    const boxes = new Set();
    const wrapDepth = new Map();          // box → how deep its choices sit when each is wrapped (ul > li > button)
    const depthIn = (b, box) => { let d = 0; for (let n = b; n && n !== box; n = n.parentElement) d++; return d; };
    const BTN = 'button, [role="radio"], [role="button"]';
    for (const b of deepQueryAll('.ashby-application-form-input-yesno, [role="radiogroup"]')) boxes.add(b);
    for (const b of deepQueryAll(BTN)) {
      if (!/^(yes|no)$/i.test(textOf(b)) || !b.parentElement) continue;
      // the group is the nearest ancestor that also holds the other choice: usually the parent, but pills are often
      // wrapped one by one (Oracle-style ul > li > button, div.pill > button) — climb up to 3 levels for those
      let box = b.parentElement, found = null;
      for (let i = 0; i < 3 && box; i++, box = box.parentElement) {
        if (Array.from(box.querySelectorAll(BTN)).filter(x => x !== b && /^(yes|no)$/i.test(textOf(x))).length) { found = box; break; }
      }
      if (found && found !== b.parentElement) {
        // …but never a container holding two questions' pills (two "Yes" at the same depth)
        const d = depthIn(b, found);
        const yn = Array.from(found.querySelectorAll(BTN)).filter(x => depthIn(x, found) === d && /^(yes|no)$/i.test(textOf(x))).map(x => textOf(x).toLowerCase());
        if (new Set(yn).size === yn.length) { if (!boxes.has(found)) { boxes.add(found); wrapDepth.set(found, d); } }
        else boxes.add(b.parentElement);
      } else boxes.add(b.parentElement);
    }
    // Oracle Recruiting (Candidate Experience, 25B+) draws every list of 10 or fewer values as pills: toggle buttons
    // (aria-pressed) side by side, often one per <li>, labelled by the question — "Mr. / Ms. / Dr.", "How did you hear
    // about this opportunity?", "Gender", the visa status — not only Yes / No. A set of such toggles inside a form is one
    // single-choice question (never a rich-text toolbar, tabs or a site's header).
    const TOGGLE = 'button[aria-pressed], [role="button"][aria-pressed], [role="radio"]:not(input)';
    const toggleBox = new Set();
    for (const b of deepQueryAll(TOGGLE)) {
      if (!b.parentElement || b.closest('[role="radiogroup"], .ashby-application-form-input-yesno, [role="toolbar"], [role="tablist"], [role="menubar"], [role="menu"], nav, header, [class*="toolbar" i], [data-applypilot-ui]')) continue;
      if (!b.closest('form, [role="form"], fieldset, [class*="apply" i], [class*="question" i], [class*="field" i], [class*="form" i], [class*="input" i]')) continue;
      let box = b.parentElement;
      for (let i = 0; i < 3 && box && box !== document.body; i++, box = box.parentElement) {
        const d = depthIn(b, box);
        if (Array.from(box.querySelectorAll(TOGGLE)).filter(x => x !== b && depthIn(x, box) === d).length) {
          if (!boxes.has(box)) { boxes.add(box); if (d > 1) wrapDepth.set(box, d); }
          toggleBox.add(box);
          break;
        }
      }
    }
    const out = [];
    for (const box of boxes) {
      if (box.closest('[data-applypilot-ui]') || !isVisible(box) || !shown(box)) continue;   // (a question you cannot see is never answered)
      // real radios are handled as radio groups (but not Radix's hidden bubble inputs: aria-hidden, tabindex -1)
      if (Array.from(box.querySelectorAll('input[type=radio]')).some(r => !(r.getAttribute('aria-hidden') === 'true' && r.tabIndex < 0))) continue;
      const known = box.matches('[role="radiogroup"], .ashby-application-form-input-yesno');
      const wd = wrapDepth.get(box);
      const buttons = Array.from(box.querySelectorAll(BTN)).filter(b => isVisible(b) && btnText(b) && btnText(b).length <= 80 && (known || b.parentElement === box || (wd && depthIn(b, box) === wd)));
      if (buttons.length < 2 || buttons.length > (toggleBox.has(box) ? 12 : 8)) continue;
      const fieldBox = box.closest('[class*="fieldEntry"], fieldset, [role="group"], [class*="field" i], [class*="question" i]');
      const labEl = fieldBox && fieldBox.querySelector('label, legend, [class*="title" i], [class*="label" i]');
      const sr = box.shadowRoot, srg = sr && sr.querySelector('[role="radiogroup"][aria-labelledby]');   // <sl-radio-group label="…">: the label lives in its shadow root
      const label = (box.getAttribute('aria-label') || box.getAttribute('label') || byIdRef(box.getAttribute('aria-labelledby'), rootOf(box)) || (srg ? byIdRef(srg.getAttribute('aria-labelledby'), sr) : '') || (labEl && !box.contains(labEl) ? textOf(labEl) : '') || contextualLabel(box, 4) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!label) continue;
      out.push({ box, buttons, label });
    }
    return out;
  }

  // ---------------------------------------------------------------- setting values
  // Some sites ship a pattern="" that Chrome's newer regex mode ('v' flag) rejects (Citadel's phone field). Chrome then
  // logs "Pattern attribute value … is not a valid regular expression" against whoever focuses/edits the field — us.
  // Chrome already ignores a pattern it can't compile, so removing it changes nothing about the site's validation —
  // it only stops the error being logged against ApplyPilot every time we type into the field.
  function parkBadPattern(el) {
    const pat = el.getAttribute && el.getAttribute('pattern');
    if (!pat) return () => {};
    try { new RegExp('^(?:' + pat + ')$', 'v'); return () => {}; } catch (e) { /* invalid under 'v' */ }
    el.setAttribute('data-ap-bad-pattern', pat); el.removeAttribute('pattern');
    return () => {};
  }
  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    const restore = parkBadPattern(el);
    try {
      try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      if (desc && desc.set) desc.set.call(el, value); else el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));     // composed like a real keystroke's: web components' hosts hear it
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    } finally { restore(); }
  }

  // A box with a maxlength or a pattern: a phone number loses its separators (then its country code), a postcode its
  // space — "617-555-0147" into a 10-character box used to be cut to "617-555-01"
  function fitFormat(v, el, meta) {
    const max = meta.maxlength || 0;
    let re = null; const pat = el.getAttribute && (el.getAttribute('pattern') || el.getAttribute('data-ap-bad-pattern'));
    if (pat) { try { re = new RegExp('^(?:' + pat + ')$', 'v'); } catch (e) { try { re = new RegExp('^(?:' + pat + ')$'); } catch (e2) { re = null; } } }
    const ok = x => (!max || x.length <= max) && (!re || re.test(x));
    if (ok(v)) return v;
    const t = v.trim(), cands = [];
    if (/^[+(\d][\d\s().+\-]{5,}$/.test(t) && (t.match(/\d/g) || []).length >= 7) {
      const compact = t.replace(/[\s().\-]/g, ''), digits = compact.replace(/\D/g, '');
      cands.push(compact, digits);
      if (/^1\d{10}$/.test(digits)) cands.push(digits.slice(1), `${digits.slice(1, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`);
      const intl = t.match(/^\+(\d{1,3})[\s.\-]*(.+)$/); if (intl) { const nat = intl[2].replace(/\D/g, ''); cands.push(nat, '0' + nat); }
      if (/^\d{10}$/.test(digits)) cands.push(`${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`, `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`);
    }
    if (/^\d{5}-\d{4}$/.test(t)) cands.push(t.slice(0, 5));
    if (/^[A-Za-z0-9]{2,5}[\s-][A-Za-z0-9]{2,4}$/.test(t)) cands.push(t.replace(/[\s-]/g, ''));
    for (const x of cands) if (ok(x)) return x;
    return max && v.length > max ? v.slice(0, max) : v;
  }
  // Did the box keep what we typed? Same phone digits, the same month and year, or the text itself.
  function typedOk(got, want) {
    got = String(got || ''); want = String(want || '');
    const dw = want.replace(/\D/g, ''), dg = got.replace(/\D/g, '');
    if (dw.length >= 10 && dw.length <= 12 && /^[\d\s().+\-]+$/.test(want)) return dg.includes(dw.slice(-10));
    const bw = dateBits(want);
    if (bw) { const bg = dateBits(got); return !!bg && bg.y === bw.y && bg.m === bw.m; }
    return true;
  }
  function dateForms(v) { const b = dateBits(v); if (!b) return []; const p = n => String(n).padStart(2, '0'); return [`${p(b.m)}/${p(b.d)}/${b.y}`, `${p(b.m)}/${b.y}`, `${b.y}-${p(b.m)}-${p(b.d)}`]; }
  // Type into a box one key at a time (trusted input events, like a person typing) — what input masks expect.
  async function typeKeys(el, value) {
    try {
      el.focus(); el.select();
      document.execCommand('delete');
      for (const ch of String(value)) document.execCommand('insertText', false, ch);
      await sleep(30);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur(); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await sleep(60);
    } catch (e) { /* ignore */ }
  }

  // Typing a search into a dropdown's own box: no change/blur afterwards — Mantine and others close the list and throw
  // the text away on blur, so the options never showed.
  function typeQuery(el, value) {
    const desc = Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    if (desc && desc.set) desc.set.call(el, value); else el.value = value;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: String(value) }));
  }

  function setContentEditable(el, value) {
    el.focus();
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges(); sel.addRange(range);
      const ok = document.execCommand('insertText', false, value);
      if (!ok) throw new Error('execCommand failed');
    } catch (e) {
      el.textContent = value;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  }

  const flashed = new WeakSet();                                       // elements we highlighted (their style changes are ours, not the page's)
  function flash(el) {
    try {
      const target = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') ? (el.closest('label') || el.parentElement || el) : el;
      flashed.add(target);
      const prev = target.style.boxShadow;
      target.style.transition = 'box-shadow .3s';
      target.style.boxShadow = '0 0 0 3px rgba(79,70,229,.45)';
      setTimeout(() => { target.style.boxShadow = prev; }, 2200);
    } catch (e) { /* ignore */ }
  }

  function b64ToFile(file) {
    const bin = atob(file.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], file.name || 'resume.pdf', { type: file.type || 'application/pdf' });
  }

  // calendar popups: their day cells are role="option" too, but never a dropdown's choices (an open react-datepicker
  // calendar had its day "5" clicked while a month list was being filled — the graduation date became the 5th)
  const CALENDAR = '.react-datepicker, .flatpickr-calendar, .ui-datepicker, .daterangepicker, .rdp, .el-picker-panel, .ant-picker-dropdown, [class*="datepicker" i], [class*="date-picker" i], [class*="DayPicker"], [class*="calendar" i]';
  // An option inside a 0×0 listbox kept only for screen readers (Ant Design) duplicates a real, visible one.
  function inHiddenList(o) { const lb = o.closest && o.closest('[role="listbox"]'); if (!lb || lb === o) return false; const r = lb.getBoundingClientRect(); return r.width < 2 || r.height < 2; }
  // An option drawn inside a web component (UI5's <ui5-option>Bachelor's</ui5-option> → <li role=option><slot>): its
  // text is the slotted light-DOM text, which innerText doesn't see.
  function slotText(o) {
    const sl = o.querySelector && o.querySelector('slot:not([name])'); if (!sl || !sl.assignedNodes) return '';
    return sl.assignedNodes({ flatten: true }).map(n => n.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
  }
  const optText = o => textOf(o) || slotText(o);
  function visibleOptions(scope) {
    const sel = '[role="option"], li[role="option"], [data-automation-id="promptOption"], [data-automation-id="promptLeafNode"], .select__option, [class*="option"]:not(select):not(option)';
    const all = (scope ? Array.from(scope.querySelectorAll(sel)) : deepQueryAll(sel)).filter(o => isVisible(o) && optText(o) && !o.closest('[data-applypilot-ui]') && !o.closest(CALENDAR) && !inHiddenList(o) &&
      !o.closest('.ashby-application-form-input-yesno, [role="radiogroup"]') && !(o.tagName === 'BUTTON' && !o.closest('[role="listbox"], [role="menu"], [class*="menu" i], [class*="dropdown" i], [class*="popover" i], [class*="results" i]')) &&
      !(!o.matches('[role="option"]') && o.querySelector('input, select, textarea')));   // a form's "field__options" box of checkboxes (Avature) is no dropdown option
    const inner = all.filter(o => !all.some(x => x !== o && o.contains(x) && optText(x) === optText(o)));
    return inner.map(o => ({ el: o, value: o.getAttribute('data-value') || o.getAttribute('value') || '', text: optText(o) }));
  }
  // Click the element that owns the handler (Workday: promptLeafNode wraps promptOption inside an inert menuItem).
  function clickOption(o) {
    const el = o.el || o;
    const target = (el.closest && el.closest('[data-automation-id="promptLeafNode"]')) || (el.querySelector && el.querySelector('[data-automation-id="promptLeafNode"]')) || el;
    try { target.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    target.click();
  }
  // Skill-name matching: "Excel" -> "Microsoft Excel", "Tableau" -> "Tableau (Software)", never "Excel-DNA".
  // Skill-name matching tolerant of wording differences:
  // "Excel"→"Microsoft Excel", "Power BI"→"Microsoft Power Business Intelligence (PBI)", "SQL"→"Structured Query Language (SQL)",
  // "Data Analytics"→"Data Analysis", "MS Excel"→"Microsoft Excel"; never "Excel"→"Excel-DNA".
  const SKILL_SYNONYMS = { ms: 'microsoft', powerbi: 'power bi', js: 'javascript', ts: 'typescript', ml: 'machine learning', ai: 'artificial intelligence', nlp: 'natural language processing', 'g suite': 'google workspace', gsheets: 'google sheets', vba: 'visual basic for applications', 'c sharp': 'c#', cpp: 'c++', postgres: 'postgresql', 'ms office': 'microsoft office', excel: 'excel' };
  function skillTokens(x) {
    x = String(x).toLowerCase().replace(/&/g, ' and ').replace(/[/,]/g, ' ');
    for (const [a, b] of Object.entries(SKILL_SYNONYMS)) x = x.replace(new RegExp('(^|\\s)' + a.replace(/[+#]/g, '\\$&') + '(?=\\s|$)', 'g'), '$1' + b);
    const STOP = new Set(['and', 'of', 'the', 'for', 'in', 'with', 'software', 'programming', 'language', 'tool', 'tools', 'skills', 'microsoft', 'google']);
    const stem = t => t.replace(/(ytics|ysis|yses|ical|ics|ing|ers|er|es|s)$/, '').replace(/ll$/, 'l');
    return x.split(/[^a-z0-9#+.]+/).map(t => t.replace(/\.$/, '')).filter(t => t && !STOP.has(t)).map(t => (t.length > 4 ? stem(t) : t));
  }
  function charSim(a, b) {                       // 1 - normalized edit distance
    if (a === b) return 1; const m = a.length, n = b.length; if (!m || !n) return 0;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return 1 - prev[n] / Math.max(m, n);
  }
  function pickSkill(opts, want) {
    const w = String(want).toLowerCase().replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
    const squash = x => x.replace(/[^a-z0-9#+]/g, '');
    const initials = w.split(' ').map(x => (x.length <= 3 ? x : x[0])).join('');
    const wt = skillTokens(w);
    let best = null, bestScore = 0;
    const sym = x => x.replace(/[^#+]/g, '');
    for (const o of opts) {
      const t = o.text.toLowerCase().trim();
      const paren = ((t.match(/\(([^)]+)\)/) || [])[1] || '').trim();
      const base = t.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
      if (sym(base) !== sym(w) && base.replace(/[^a-z0-9]/g, '') === w.replace(/[^a-z0-9]/g, '')) continue;   // C, C# and C++ are three languages
      const ot = skillTokens(base);
      let sc = 0;
      if (t === w || base === w) sc = 1;
      else if (paren && (paren === w || squash(paren) === squash(w) || (w.includes(' ') && squash(paren) === squash(initials)))) sc = 0.95;
      else if (squash(base) === squash(w) || (wt.length && ot.length && wt.join(' ') === ot.join(' '))) sc = 0.94;
      else if (wt.length && wt.every(x => ot.includes(x))) sc = Math.max(0.76, 0.9 - 0.04 * (ot.length - wt.length));   // all of my words appear
      else if (wt.length >= 2 && ot.length >= 2 && ot.every(x => wt.includes(x))) sc = 0.78;                          // option is a shorter form of mine
      else sc = U.similarity(base, w) * 0.75;
      if (/-/.test(base) && !/-/.test(w) && sc < 0.94 && sc > 0.5) sc -= 0.2;                                        // "Excel-DNA" is a different product
      sc += charSim(base, w) * 0.02;                                                                                 // tie-break: closest spelling
      if (sc > bestScore) { bestScore = sc; best = o; }
    }
    return bestScore >= 0.74 ? best : null;
  }

  // react-select / combobox helpers. Greenhouse's new job boards only open the menu on a mouseup over the control.
  // Ant Design's Select (rc-select) works the same way: its choice is drawn beside the search box, not in it.
  // (react-select with a classNamePrefix of the site's own — "rs__control", "dropdown__control" — is the same control: its
  // choice used to be unreadable there, so every fill "re-entered" it as if the site had changed it)
  const CTL_SEL = '.select__control,[class*="select__control"],[class*="-control"][class*="css"],.ant-select-selector,[class*="__control"]:has(> [class*="__value-container"])';
  const CHOSEN_SEL = '.select__single-value,.select__multi-value__label,[class*="singleValue"],[class*="multiValue"] [class*="label" i],[class*="__single-value"],[class*="__multi-value__label"],' +
    '.ant-select-selection-item-content,.ant-select-selection-item:not(:has(.ant-select-selection-item-content))';
  function rsControl(el) {
    return el.closest && el.closest(CTL_SEL);
  }
  function chosenTexts(ctl) { return ctl ? Array.from(ctl.querySelectorAll(CHOSEN_SEL)).map(textOf).filter(Boolean) : []; }
  function openCombo(el) {
    const ctl = rsControl(el) || el;
    for (const t of ['mousedown', 'mouseup']) ctl.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0 }));
    ctl.click();
  }
  const NOTICE_RE = /^(loading|searching|no options|no results|no matches|type to search|start typing|nothing found|no \w+ found)/i;
  function realOptions() { return visibleOptions().filter(o => !NOTICE_RE.test(o.text.trim())); }
  // Options of THIS control's own menu (react-select keeps a multi-select menu open after a pick; reading the whole
  // page would then return another question's options — that is how "Veteran: Yes" happened).
  const OPT_SEL = '.select__option, [role="option"], .ant-select-item-option';
  function comboScope(el) {
    const ctl = el.getAttribute && (el.getAttribute('aria-controls') || el.getAttribute('aria-owns'));
    let lb = ctl ? document.getElementById(ctl) : null;
    // Ant Design keeps a 0×0 listbox (two options, for screen readers) beside its real, visible list: use the box that
    // holds both, or no option would ever count as visible
    if (lb && !isVisible(lb)) {
      for (let n = lb.parentElement, i = 0; n && n !== document.body && i < 3; n = n.parentElement, i++) {
        if (isVisible(n) && Array.from(n.querySelectorAll(OPT_SEL)).some(isVisible)) { lb = n; break; }
      }
    }
    if (lb) return lb;
    return el.closest && (el.closest('.select__container') || el.closest('.select-shell') || (rsControl(el) && rsControl(el).parentElement)) || null;
  }
  // a combobox with a list of its own somewhere: the list it controls, react-select's control, a listbox or menu beside it
  function hasOwnList(el) {
    const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
    if (id && ((rootOf(el).getElementById && rootOf(el).getElementById(id)) || document.getElementById(id))) return true;
    if (rsControl(el) || el.closest('.select__container, .select-shell')) return true;
    const box = el.parentElement && el.parentElement.parentElement;
    return !!(box && box !== document.body && box.querySelector('[role="listbox"], [role="option"], [class*="menu" i], [class*="dropdown" i], [class*="results" i], [class*="suggest" i]'));
  }
  function scopedOptions(el) {
    const sc = comboScope(el);
    if (!sc) return realOptions();
    const list = Array.from(sc.querySelectorAll(OPT_SEL)).filter(o => isVisible(o) && textOf(o) && !NOTICE_RE.test(textOf(o).trim()) && !inHiddenList(o));
    return list.map(o => ({ el: o, value: o.getAttribute('data-value') || '', text: textOf(o) }));
  }
  function closeOtherMenus(except) {
    for (const inp of deepQueryAll('input[aria-expanded="true"]')) {
      if (inp === except) continue;
      inp.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' }));
      try { inp.blur(); } catch (e) { /* ignore */ }
    }
  }
  function listLoading() { return deepQueryAll('[class*="menu-notice"],[class*="loading" i]').some(n => isVisible(n) && /loading|searching/i.test(textOf(n))); }
  // The list's own "No options" / "No results found" notice (react-select's menu-notice, or a list that only says so).
  const NONE_RE = /no (options|results|matches|items)|nothing found|no \w+ found|not found/i;
  function noneShown(el) {
    return deepQueryAll('[class*="menu-notice"],[class*="no-options"],[class*="noOptions"],[role="listbox"] [class*="notice"]').some(n => isVisible(n) && NONE_RE.test(textOf(n))) ||
      (() => { const sc = el && comboScope(el); return !!(sc && sc !== el && isVisible(sc) && !scopedOptions(el).length && NONE_RE.test(textOf(sc))); })();
  }
  function menuSaysEmpty(el) { return noneShown(el) || deepQueryAll('[class*="menu-notice"]').some(n => isVisible(n) && /type to search|start typing|begin typing|type at least|enter \d+ or more/i.test(textOf(n))); }
  // (`none`: a test that the search has answered "nothing" — once it holds for a moment the wait ends there. A search
  // that finds nothing used to wait the whole 3.5 s for options that never came, per query: Wellfound's location took 6 s.)
  async function waitOptions(ms, el, none, stopOnLoading, hold = 250) {
    let opts = [], noneSince = 0;
    const read = () => (el && comboScope(el) ? scopedOptions(el) : realOptions());
    for (let t = 0; t < ms; t += 50) {
      await sleep(t ? 50 : 25);                                        // a menu usually renders in the next frame: look right away
      opts = read();
      const loading = listLoading();
      if (opts.length && !loading) { await sleep(40); return read(); }
      if (loading && stopOnLoading) return [];
      if (none && !opts.length && !loading && none()) { if (!noneSince) noneSince = Date.now(); else if (Date.now() - noneSince >= hold) return []; }
      else noneSince = 0;
    }
    return opts;
  }
  // Exact text first; for multi-part values ("Cambridge, Massachusetts, United States") the option covering most parts.
  const expandPlace = t => String(t).replace(/\b([A-Z]{2})\b/g, (m, st) => (U.US_STATES && U.US_STATES[st]) || m).replace(/\b(USA|U\.S\.A\.|US|U\.S\.)\b/g, 'United States').replace(/\bUK\b/g, 'United Kingdom');
  function bestComboOption(opts, want) {
    const sem = semanticPick(opts, want);
    if (sem !== undefined) return sem;
    const norm = x => String(x).toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
    const w = norm(want);
    const exact = opts.find(o => norm(o.text) === w);
    if (exact) return exact;
    if (/,/.test(want)) {
      const parts = want.split(',').map(norm).filter(Boolean);
      let best = null, bs = 0;
      for (const o of opts) {
        const t = norm(expandPlace(o.text));
        const got = parts.filter(pt => (' ' + t + ' ').includes(' ' + pt + ' ')).length;
        const sc = got / parts.length - 0.01 * Math.abs(t.split(' ').length - w.split(' ').length);
        if (sc > bs) { bs = sc; best = o; }
      }
      if (best && bs >= 0.6) return best;
    }
    return U.pickOption(opts, want, { minScore: 0.6 });
  }
  async function fillComboInput(el, value) {
    const decline = value === '__DECLINE__';
    const want = String(value);
    const sq = decline ? null : semanticQueries(value);
    const queries = decline ? [''] : Array.from(new Set([...(sq && sq.length ? sq : [want, want.split(/[,(]/)[0].trim()]), ''])).filter(q => q !== undefined);
    const close = () => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); };
    const deadline = Date.now() + 9000;                       // never spend more than ~9s on one dropdown
    let staticOpts = null;
    for (const q of queries) {
      if (Date.now() > deadline) break;
      try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      closeOtherMenus(el);
      el.focus();
      openCombo(el);
      await sleep(120);
      // a menu still closed after that (react-select toggles: one the step before had opened closes on this mousedown):
      // open it before typing — Greenhouse's School, typed into while closed, never searched ("No options" for
      // "Harvard University", "Harvard College" and "Harvard" alike, on two forms)
      for (let k = 0; k < 2 && q && el.getAttribute('aria-expanded') === 'false'; k++) {
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }));
        await sleep(80);
        if (el.getAttribute('aria-expanded') === 'false') { openCombo(el); await sleep(120); }
      }
      const sig = list => list.map(o => o.text).join('\u0001');
      const current = () => comboScope(el) ? scopedOptions(el) : realOptions();
      const pre = q ? current() : [];
      const preSig = q ? sig(pre) : '';
      // A list searched on the site's server (Greenhouse's School: the first 100 of thousands until you type) first filters
      // the page it already has — "No options" for "Harvard University" — and only ~300 ms later shows "Loading…" and the
      // answer. That early "No options" ended the search (held 250 ms): every school after the first page was "not in this
      // list". On such a list a "no options" has to hold 900 ms before it is believed.
      const serverList = !!q && (semanticKind() === 'school' || pre.length >= 40 || (el.__apPage || 0) >= 40);
      // a "No options" already showing before the query was typed (react-select's empty menu) may still be the old answer
      // a moment after typing: only a fresh one — or one that follows a "Loading…" — is this query's answer
      const noneBefore = !!q && noneShown(el);
      let busySeen = false;
      const answeredNone = () => { if (listLoading()) { busySeen = true; return false; } return (!noneBefore || busySeen) && noneShown(el); };
      const closedAtTyping = !!q && el.getAttribute('aria-expanded') === 'false';
      if (q) typeQuery(el, q);                       // typed like keystrokes — no blur: react-select empties its search on blur
      if (el.getAttribute('aria-expanded') === 'false') {
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown' }));
        openCombo(el);
      }
      // typed while it was closed (it opened on "No options" and never searched): type it again now that it is open, so a
      // list that searches the site's server runs the search
      if (closedAtTyping && el.getAttribute('aria-expanded') === 'true') { await sleep(100); typeQuery(el, ''); await sleep(30); typeQuery(el, q); }
      // (the whole list, untyped: a menu that opens on "No options" / "Type to search" has nothing to offer either)
      const emptyMenu = () => menuSaysEmpty(el);
      // A box marked role=combobox with no list anywhere (Citadel's employer box) that still shows none after 1.5 s: it is
      // a text box — the full wait, and the shorter queries after it, are only for a box with a list (or a "Loading…")
      const listless = !hasOwnList(el);
      let opts = await waitOptions(q && q.length > 2 ? (listless ? 1500 : 3500) : 1500, el, q ? answeredNone : emptyMenu, false, serverList ? 900 : 250);
      const stirred = () => listLoading() || el.getAttribute('aria-expanded') === 'true' || hasOwnList(el);
      if (!opts.length && q && q.length > 2 && listless && stirred()) opts = await waitOptions(1500, el, answeredNone);
      if (!opts.length && listless && !stirred()) { close(); if (q) typeQuery(el, ''); break; }
      // Async search lists (Greenhouse School, Location) keep showing the unfiltered first page for a while after
      // typing, with no "Loading" notice. Don't judge that stale page: wait until the list reflects the query
      // (contains its first word, changed from the pre-typing list, or says "no options"), up to ~3.5s. (An empty list
      // that is neither loading nor open has answered already: it used to wait those 3.5 s too, after the first 3.5.)
      if (q && q.length > 2 && (opts.length || listLoading() || (el.getAttribute('aria-expanded') === 'true' && !noneShown(el)))) {
        // the query's most distinctive word: "pennsylvania" for "University of Pennsylvania" (every school page has "university")
        const words = q.toLowerCase().split(/[\s,]+/).filter(w => w.length > 2 && !GENERIC_WORDS.has(w));
        const qn = (words.sort((a, b) => b.length - a.length)[0]) || q.toLowerCase().split(/\s+/)[0];
        // ("Cambridge, MA, USA" answers "Cambridge, Massachusetts…": compared with the state spelled out, or the wait ran out)
        const reflects = list => list.some(o => o.text.toLowerCase().includes(qn) || expandPlace(o.text).toLowerCase().includes(qn)) || (preSig && list.length && sig(list) !== preSig);
        // (also a list that only says “No results found”, in an item that isn't an option)
        const noneNotice = () => noneShown(el);
        for (const t1 = Date.now() + 3500; Date.now() < t1 && !reflects(opts) && !noneNotice();) { await sleep(150); opts = current(); }
        if (!reflects(opts) && !noneNotice()) opts = await waitOptions(600, el);
      }
      if (!q) staticOpts = opts;
      if (!opts.length) { close(); if (q) typeQuery(el, ''); continue; }
      let pick = decline ? U.pickDecline(opts) : bestComboOption(opts, want);
      if (!pick && !decline && q && semanticKind() === 'school') pick = createOption(opts, firstScalar(value));
      // a company search that offers "Not listed? Click here to enter" (Discover Citadel's "Current or Most Recent
      // Employer"): your employer, as typed — the box used to be left for you
      if (!pick && !decline && q && q === want && !semanticKind()) {
        const nl = opts.find(o => NOT_LISTED_RE.test(String(o.text || '')));
        if (nl) {
          clickOption(nl); await sleep(200);
          const box = document.activeElement && document.activeElement !== el && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !String(document.activeElement.value || '').trim() ? document.activeElement : null;
          if (box) { setNativeValue(box, want); box.dispatchEvent(new Event('blur', { bubbles: true })); }
          const v = String((box || el).value || '').trim();
          close(); try { el.blur(); } catch (e) { /* ignore */ }
          if (v && U.similarity(v, want) >= 0.8) return `${want} (entered manually)`;
        }
      }
      if (!pick && !decline && q && !semanticKind() && opts.length === 1 && U.similarity(opts[0].text, want) >= 0.45) pick = opts[0];
      if (!pick) { close(); if (q) typeQuery(el, ''); await sleep(80); continue; }
      clickOption(pick);
      await sleep(150);
      close(); try { el.blur(); } catch (e) { /* ignore */ }   // a multi-select keeps its menu open: shut it so the next question can't read it
      const now = currentValueOf(el, 'custom-select');
      const ctl = rsControl(el);
      const chosen = chosenTexts(ctl);
      const shown = chosen.length ? chosen.join(', ') : (now && now !== q ? now : '');
      if (shown) {                                        // a real selection (the typed text alone is not one)
        // the list re-rendered between reading and clicking (react keys options by index): make sure what the
        // control now shows is what we meant, not whatever landed in that slot
        if (!decline && U.similarity(shown, pick.text) < 0.5 && !shown.toLowerCase().includes(pick.text.toLowerCase().slice(0, 12))) { await clearReactSelect(el); continue; }
        return shown;
      }
      if (!ctl) return pick.text;
    }
    return false;
  }
  const ROUND_RE = /\bround(ed|ing)?\b[^.?]{0,30}\b(closest|nearest)\b|\b(closest|nearest)\b[^.?]{0,30}\bround(ed|ing)?\b/i;   // "Rounded to the closest decimal" · "the option closest to your rounded GPA" (Point72)
  const NOT_LISTED_RE = /^\s*(?:not listed|can'?t find|cannot find|couldn'?t find|don'?t see|didn'?t find|no match(?:es)?)\b.{0,40}\b(?:click|enter|add|type|use)\b|^\s*(?:enter|add|type)\s+(?:it\s+)?manually\b/i;
  const GENERIC_WORDS = new Set(['university', 'college', 'school', 'institute', 'the', 'and', 'for', 'state', 'technology', 'community', 'city', 'county', 'united', 'states', 'usa', 'inc', 'llc', 'ltd', 'corp', 'corporation', 'company', 'group', 'co']);
  // Remember a dropdown's full option list so later candidates don't reopen it.
  function comboOptionsCache(el) { return el.__apOpts || null; }

  async function fillCustomSelectOnce(el, value) {
    const isInput = el.tagName === 'INPUT';
    if (isInput && (rsControl(el) || el.getAttribute('role') === 'combobox')) return fillComboInput(el, value);
    const before = visibleOptions().length;
    try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    el.focus();
    let opts = [];
    // the list this control opened (aria-controls / aria-owns), so another open popup's items are never picked
    const ownList = () => { const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns'); if (!id) return null; const r = rootOf(el); const n = (r.getElementById ? r.getElementById(id) : null) || document.getElementById(id); return n && isVisible(n) ? n : null; };
    const waitOpts = async n => { for (let i = 0; i < n; i++) { await sleep(50); const own = ownList(); const mine = own ? visibleOptions(own) : []; opts = mine.length ? mine : visibleOptions(); if (opts.length && (mine.length || opts.length !== before)) return true; } return false; };
    let opened = false;
    if (isInput) {
      // a searchable list filters by what you type: "Cambridge, Massachusetts, United States" finds nothing, "Cambridge" does
      const full = value === '__DECLINE__' ? 'Decline' : String(value);
      const sq = value === '__DECLINE__' ? null : semanticQueries(value);
      for (const q of Array.from(new Set(sq && sq.length ? sq : [full, full.split(/[,(]/)[0].trim()])).filter(Boolean)) {
        typeQuery(el, q);
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
        opened = await waitOpts(24);           // up to ~1.2s
        if (opts.length) break;
      }
    } else if (el.getAttribute('role') === 'button') {
      // MUI v4/v5's Select (a div role="button") opens on mousedown only: start there instead of waiting 1.2 s on a click
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      opened = await waitOpts(16);
      if (!opened) { el.click(); opened = await waitOpts(16); }
    } else {
      el.click();
      opened = await waitOpts(24);
    }
    if (!opened && !isInput) {
      // MUI's Select opens on mousedown, not click; some lists only open from the keyboard
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      opened = await waitOpts(16);
      if (!opened) { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 })); opened = await waitOpts(16); }
    }
    if (!opts.length) { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })); return false; }
    const sem = semanticPick(opts, value);
    let pick = sem !== undefined ? sem : value === '__DECLINE__' ? U.pickDecline(opts) : (/,/.test(String(value)) ? bestComboOption(opts, String(value)) : U.pickOption(opts, value, { minScore: 0.6 }));
    if (!pick && sem !== undefined) pick = opts.find(o => OTHER_OPT_RE.test(o.text || '')) || null;
    if (!pick && isInput && sem === undefined) pick = opts[0] && U.similarity(opts[0].text, String(value)) >= 0.4 ? opts[0] : null;
    if (!pick) { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })); document.body.click(); if (isInput) setNativeValue(el, ''); return false; }
    clickOption(pick);
    await sleep(80);
    return pick.text;
  }

  // Tag-style multiselects (Workday "Type to Add Skills", Greenhouse/Lever tag inputs): type → Enter → pick → repeat.
  function isTagInput(el, meta) {
    if (!(el.tagName === 'INPUT')) return false;
    let n = el;
    for (let i = 0; i < 6 && n; i++, n = n.parentElement) {
      const a = ((n.getAttribute && n.getAttribute('data-automation-id')) || '') + ' ' + (n.className && String(n.className) || '');
      if (/multiselect|multi-select|tag-?input|skills?|selectinputcontainer|pill/i.test(a)) return true;
    }
    return /type to add|search|add skill/i.test((meta.placeholder || '') + ' ' + (meta.label || ''));
  }
  function isPromptInput(el) {
    return el.tagName === 'INPUT' && !!el.closest('[data-automation-id="multiselectInputContainer"],[data-automation-id="multiSelectContainer"],[data-uxi-widget-type="multiselect"]');
  }
  function promptSelected(el) {
    const box = el.closest('[data-automation-id^="formField-"]') || el.closest('[data-automation-id="multiSelectContainer"]') || el.parentElement;
    return Array.from(box.querySelectorAll('[data-automation-id="selectedItem"]')).map(textOf).filter(Boolean);
  }
  // Single-choice search picker: type → Enter → click best option (descending into category menus).
  async function fillPrompt(el, candidates) {
    const key = (type, k, code) => el.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: k, code: k, keyCode: code, which: code }));
    const sq = semanticQueries(candidates);
    const list = sq && sq.length ? sq : (Array.isArray(candidates) ? candidates : [candidates]).filter(v => v != null && v !== '' && !/^__/.test(String(v))).slice(0, 5);
    for (const v of list) {
      const before = promptSelected(el).length;
      el.focus(); typeQuery(el, String(v)); el.focus();
      key('keydown', 'Enter', 13); key('keyup', 'Enter', 13);
      for (let depth = 0; depth < 3; depth++) {
        let opts = [];
        for (let i = 0; i < 12; i++) { await sleep(150); opts = visibleOptions(); if (opts.length || (i >= 1 && noItemsShown(el))) break; }   // (the site's "No Items." answers at once: it used to wait 1.8 s)
        const sem = semanticPick(opts, candidates);
        const pick = sem !== undefined ? sem : (U.pickOption(opts, v, { minScore: 0.6 }) || (opts.length === 1 && U.similarity(opts[0].text, String(v)) >= 0.3 && U.negated(opts[0].text) === U.negated(v) ? opts[0] : null));
        if (!pick) break;
        clickOption(pick);
        await sleep(350);
        if (promptSelected(el).length > before) return promptSelected(el).join(', ');
      }
      key('keydown', 'Escape', 27); typeQuery(el, ''); await sleep(150);
    }
    return '';
  }

  // Learning from your edits to the skills list: remember what WE added (want → site label) for this tab; when you
  // move to the next step or submit, any of those you removed go to "Skills to leave off" and any you added yourself
  // go into your skills list, so the next application matches what you actually sent.
  function skillMemo() { try { return JSON.parse(sessionStorage.getItem('ap-skills') || '{}'); } catch (e) { return {}; } }
  function rememberSkill(want, got) {
    try { const m = skillMemo(); m.added = (m.added || []).filter(x => x.got !== got).concat([{ want, got }]); sessionStorage.setItem('ap-skills', JSON.stringify(m)); } catch (e) { /* ignore */ }
  }
  function skillsInput() {
    return deepQueryAll('input').find(i => isVisible(i) && isTagInput(i, { label: '', placeholder: i.placeholder || '' }) && /skill/i.test(((i.closest('[data-automation-id^="formField"]') || i.parentElement || {}).textContent || '') + ' ' + (i.getAttribute('aria-label') || '') + ' ' + (i.id || '')));
  }
  function skillsBox() {
    const inp = skillsInput();
    if (!inp) return null;
    let box = inp; for (let i = 0; i < 5 && box.parentElement; i++) box = box.parentElement;
    return box;
  }
  const SKILL_PILL = '[data-automation-id="selectedItem"],[data-automation-id*="pill" i],[class*="pill" i],[class*="tag" i],[class*="chip" i]';
  // the skills list itself — the search box and its pills, nothing else of the page (where a click counts as "you
  // edited your skills")
  function skillsArea() {
    const inp = skillsInput(), box = skillsBox();
    if (!inp || !box) return null;
    let node = inp.parentElement;
    for (let i = 0; i < 4 && node && node !== box && node !== document.body; i++, node = node.parentElement) if (node.querySelector(SKILL_PILL)) return node;
    return inp.parentElement;
  }
  function currentSkillPills() {
    const box = skillsBox();
    return box ? deepQueryAll('[data-automation-id="selectedItem"],[data-automation-id*="pill" i],[class*="pill" i],[class*="tag" i],[class*="chip" i]', box).map(x => textOf(x).trim()).filter(Boolean) : null;
  }
  function learnSkillEdits() {
    const m = skillMemo(); if (!m.added || !m.added.length) return;
    const pills = currentSkillPills(); if (!pills) return;               // skills field not on this step
    // only your own edits: you clicked or typed in the skills list after Prism filled it (a site re-drawing the list
    // with fewer pills must never put skills on your "leave off" list)
    const area = skillsArea();
    if (!area || !touches.some(({ el, ts }) => ts >= (state.skillsAt || 0) && (area === el || area.contains(el)))) return;
    const low = new Set(pills.map(x => x.toLowerCase()));
    const removed = m.added.filter(a => !low.has(String(a.got).toLowerCase()));
    const ours = new Set(m.added.map(a => String(a.got).toLowerCase()));
    const extra = pills.filter(x => !ours.has(x.toLowerCase()) && x.length <= 60);
    try { sessionStorage.removeItem('ap-skills'); } catch (e) { /* ignore */ }
    if (!removed.length && !extra.length) return;
    try { chrome.runtime.sendMessage({ type: 'skills.learn', removed: removed.map(a => a.want), removedLabels: removed.map(a => a.got), added: extra }, () => void chrome.runtime.lastError); } catch (e) { /* ignore */ }
  }
  document.addEventListener('click', e => {
    if (!aliveRt() || !e.isTrusted) return;                     // an orphaned copy after an update: the new copy learns · a script's click (Prism pressing Apply) is not you moving on
    const b = e.target && e.target.closest && e.target.closest('button,[role="button"],input[type="submit"]');
    if (!b) return;
    const t = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
    if (/^(save and continue|save & continue|continue|next|review|submit( application)?|submit|apply|send application)$/i.test(t)) { learnSkillEdits(); learnStepEdits(); }
  }, true);

  // A resume is already attached on this step (Workday "Successfully Uploaded!", a listed .pdf/.docx next to the input):
  // continuous fill must not upload it a second time.
  // An upload box that only feeds the site's resume parser ("Autofill from resume · Upload your resume here to autofill
  // key application fields"), told by its own words: the text of the largest box around it that holds no other upload
  const AUTOFILL_BOX_RE = /\bauto-?fill (from|with) (your |a )?(resume|cv|résumé)\b|\bto auto-?fill\b|\bauto-?fill (key |your |the )?(application|fields|form)\b|\bparse (your |my )?(resume|cv)\b|\bimport (from )?(your |my )?(resume|cv)\b/i;
  function autofillBox(el, meta) {
    if (!el) return false;
    if (el.closest('[class*="autofill-pane" i], [class*="autofillPane"], [class*="autofill-input" i]')) return true;
    let n = el;
    for (let i = 0; i < 5 && n.parentElement && n.parentElement !== document.body && n.parentElement.querySelectorAll('input[type=file]').length === 1; i++) n = n.parentElement;
    return AUTOFILL_BOX_RE.test(textOf(n)) && !/^(resume|cv|résumé)\b/i.test(String((meta && meta.label) || '').trim());
  }
  function resumeAlreadyOnPage(input) {
    if (deepQueryAll('[data-automation-id="file-upload-item"],[data-automation-id*="fileName"]').some(isVisible)) return true;
    let box = input; for (let i = 0; i < 5 && box && box.parentElement; i++) box = box.parentElement;
    return /\.(pdf|docx?|rtf|txt)\b/i.test(textOf(box) || '');
  }

  function pillTexts(el) {
    let box = el; for (let i = 0; i < 5 && box.parentElement; i++) box = box.parentElement;
    return deepQueryAll('[data-automation-id="selectedItem"],[data-automation-id*="pill" i],[class*="pill" i],[class*="tag" i],[class*="chip" i]', box).map(x => textOf(x).toLowerCase()).filter(Boolean);
  }
  // Skills the site's list doesn't have (searched once on this application): not searched again on the next fill
  const NO_ITEMS_RE = /^(no items|no results( found)?|no matches( found)?|nothing found|no options)\.?$/i;
  function skillMisses() { try { const m = JSON.parse(sessionStorage.getItem('ap-skills-miss') || 'null'); return m && m.at === location.pathname ? new Set(m.list) : new Set(); } catch (e) { return new Set(); } }
  function rememberSkillMiss(v) { try { const s = skillMisses(); s.add(String(v).toLowerCase()); sessionStorage.setItem('ap-skills-miss', JSON.stringify({ at: location.pathname, list: [...s].slice(-80) })); } catch (e) { /* ignore */ } }
  function noItemsShown(el) {
    let box = el; for (let i = 0; i < 6 && box.parentElement; i++) box = box.parentElement;
    const near = Array.from(box.querySelectorAll('div, span, li, p')).concat(deepQueryAll('[role="listbox"] div, [role="listbox"] span, [role="listbox"] li'));
    return near.some(n => n.childElementCount === 0 && NO_ITEMS_RE.test(textOf(n).trim()) && isVisible(n));
  }
  async function fillTagInput(el, values, skip) {
    const skipSet = new Set((skip || []).map(x => String(x).toLowerCase().trim()).filter(Boolean));
    const misses = skillMisses();
    const have = new Set(pillTexts(el));
    // already done on this application (Fill again, the next step re-filling): the list stays as you left it
    let doneAt = ''; try { doneAt = (JSON.parse(sessionStorage.getItem('ap-skills-done') || 'null') || {}).at || ''; } catch (e) { /* ignore */ }
    if (doneAt === location.pathname && have.size) { const r = []; r.done = true; r.have = have.size; return r; }
    const added = [];
    const key = (type, k, code) => el.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: k, code: k, keyCode: code, which: code }));
    const expanded = [];
    for (const v of values) { const parts = String(v).split('/').map(x => x.trim()).filter(Boolean); if (parts.length > 1 && parts.every(x => x.length <= 20 && !/\s{2,}/.test(x))) expanded.push(...parts); else expanded.push(v); }
    // your top skills first (the profile's order), at most 20 searches and ~30 s: each one is a round trip to the site,
    // and a descriptive phrase ("Cost-basis and mark-to-market P&L") is never in a skills list
    let searched = 0; const budget = Date.now() + 30000;
    for (const raw of expanded.slice(0, 40)) {
      if (searched >= 20 || Date.now() > budget) break;
      const v = String(raw).trim(); if (!v || v.length > 30 || v.split(/\s+/).length > 4) continue;
      if (skipSet.has(v.toLowerCase())) continue;                       // you removed this one before: leave it off
      if (misses.has(v.toLowerCase())) continue;                        // this site has no such skill (looked for it on the last fill)
      if ([...have].some(h => h === v.toLowerCase() || h.startsWith(v.toLowerCase() + ' '))) continue;
      // make sure the previous result list has closed before searching again
      for (let i = 0; i < 6 && visibleOptions().length; i++) await sleep(120);
      searched++;
      const sigOf = list => list.map(o => o.text).join('\u0001'), preSig = sigOf(visibleOptions());
      el.focus(); typeQuery(el, v); el.focus();
      key('keydown', 'Enter', 13); key('keypress', 'Enter', 13); key('keyup', 'Enter', 13);
      const words = v.toLowerCase().split(/\s+/).filter(x => x.length > 1);
      const related = o => { const t = o.text.toLowerCase(); return words.some(x => t.includes(x)) || !!pickSkill([o], v); };
      let opts = [], pick = null, none = false, lastSig = '', sameFor = 0;
      for (let i = 0; i < 36 && !pick; i++) {          // up to ~3.6s for a server-side search
        await sleep(100);
        opts = visibleOptions();
        if (opts.length && opts.some(related)) pick = pickSkill(opts, v);
        if (!pick && i >= 18 && opts.length && !opts.some(related)) break;   // results are in and nothing relevant
        // (…already once a fresh list — not the one showing before the search — has stood still for 0.4 s: each search
        // used to wait 1.8 s on results that had nothing for it)
        const sg = sigOf(opts); sameFor = sg && sg === lastSig ? sameFor + 1 : 0; lastSig = sg;
        if (!pick && opts.length && sg !== preSig && sameFor >= 4 && !opts.some(related)) break;
        if (!pick && !opts.length && i >= 2 && noItemsShown(el)) { none = true; break; }   // the site says "No Items."
      }
      if (!pick && (none || opts.length)) rememberSkillMiss(v);
      if (pick) {
        const n0 = pillTexts(el).length;
        clickOption(pick);
        for (let i = 0; i < 8 && pillTexts(el).length <= n0; i++) await sleep(50);   // the pill appears (≤ 400 ms)
        added.push(pick.text); have.add(pick.text.toLowerCase());
        rememberSkill(v, pick.text);
      }
      key('keydown', 'Escape', 27);
      typeQuery(el, ''); await sleep(60);                               // (the next search first waits for this list to close)
    }
    try { sessionStorage.setItem('ap-skills-done', JSON.stringify({ at: location.pathname, ts: Date.now() })); } catch (e) { /* ignore */ }
    return added;
  }

  // Typeaheads that don't know your school/employer offer a "Not listed? Click here to enter" escape hatch that reveals
  // a plain text box. Use it, and type your value there.
  // A text box that is an autocomplete (role="combobox", aria-autocomplete="list") but offers nothing for what you type
  // — a "Company" box with a suggestion list that stays closed. If it keeps your own words after you leave it, they are
  // the answer; a real choice list (it empties the box again) is left alone.
  async function typeFreely(el, value) {
    const v = firstScalar(value); if (v == null || /^__/.test(String(v)) || Array.isArray(value) && value.includes('__DECLINE__')) return '';
    if (el.tagName !== 'INPUT' || !/^(text|search|)$/i.test(el.getAttribute('type') || '') || el.readOnly || el.disabled) return '';
    if (rsControl(el) || !/^(list|both)$/i.test(el.getAttribute('aria-autocomplete') || '')) return '';
    el.focus(); setNativeValue(el, String(v)); await sleep(380);
    if (visibleOptions().length) { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); setNativeValue(el, ''); return ''; }   // it does suggest: a choice to make, not free text
    el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true })); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await sleep(260);
    return String(el.value || '').trim() === String(v).trim() ? String(v) : '';
  }
  async function enterManually(el, value) {
    const v = firstScalar(value); if (v == null || /^__/.test(String(v))) return '';
    const scope = el.closest('[class*="field" i],[class*="question" i],.form-group,fieldset,li') || (el.parentElement && el.parentElement.parentElement) || el.parentElement;
    const before = new Set(Array.from(scope.querySelectorAll('input[type=text],input:not([type]),textarea')).filter(isVisible));
    const link = Array.from(scope.querySelectorAll('a,button,[role="button"],[role="option"],span,div')).find(x => x.children.length <= 1 && /not listed|click here to enter|enter (it )?manually|can'?t find|add (it )?manually|type it in/i.test(textOf(x)) && isVisible(x));
    if (!link) return '';
    link.click(); await sleep(450);
    const fresh = Array.from(scope.querySelectorAll('input[type=text],input:not([type]),textarea')).filter(x => isVisible(x) && !before.has(x) && x !== el)[0];
    if (!fresh) return '';
    fresh.focus(); setNativeValue(fresh, String(v)); fresh.dispatchEvent(new Event('blur', { bubbles: true }));
    return String(v) + ' (entered manually)';
  }

  // Open a react-select once without typing and read its whole list (static lists: Yes/No, degree, EEO, months).
  async function readComboList(el) {
    closeOtherMenus(el);
    try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    el.focus(); openCombo(el); await sleep(40);
    if (el.getAttribute('aria-expanded') === 'false') { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown' })); openCombo(el); }
    // a menu that opens on "No options" / "Type to search", or a box that stays closed (aria-expanded="false" — Phenom's
    // and Workable's school search, which lists nothing until you type — or no list anywhere): no need to wait the full
    // 1.2 s for options before typing
    // (…and a list that opens on "Loading…" is searched on the site's server: typing finds your answer there, its first
    // page rarely holds it — reading that page first cost ~1 s per box on Greenhouse's School and Location)
    // (never for react-select or Ant Design: their menu opens a moment after the click, closed until then)
    const closedSearch = () => !rsControl(el) && !el.closest('.select__container, .select-shell') && (el.getAttribute('aria-expanded') === 'false' || (!hasOwnList(el) && el.getAttribute('aria-expanded') !== 'true'));
    return waitOptions(1200, el, () => menuSaysEmpty(el) || (!listLoading() && closedSearch()), true);
  }
  // Multi-choice dropdowns (Ant Design mode="multiple", react-select isMulti, Mantine MultiSelect, MUI Autocomplete
  // multiple): every option that is one of your answers, not just the first ("Python, Java, C++" → three picks).
  function isMultiCombo(el) {
    if (!el.closest) return false;
    if (el.closest('.ant-select-multiple, [class*="value-container--is-multi"], [class*="ValueContainer--is-multi"], .mantine-MultiSelect-root, [class*="mantine-MultiSelect"], .el-select__wrapper.is-multiple, .el-select--multiple, .v-select--multiple, .v-autocomplete--multiple, .mat-mdc-select-multiple, .mat-select-multiple')) return true;
    const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
    const lb = id && document.getElementById(id);
    return !!(lb && (lb.getAttribute('aria-multiselectable') === 'true' || lb.closest('.is-multiple')));
  }
  function multiChosen(el) {
    const mat = el.closest && el.closest('.mat-mdc-select, .mat-select');   // Angular Material shows the picks as one "Python, Java" line
    if (mat) { const t = textOf(mat.querySelector('.mat-mdc-select-value-text, .mat-select-value-text')); return t ? t.split(/,\s*/).filter(Boolean) : []; }
    const box = rsControl(el) || el.closest('.ant-select, .mantine-MultiSelect-root, [class*="mantine-MultiSelect-wrapper"], .el-select, .v-field') || el.parentElement;
    const own = chosenTexts(rsControl(el));
    if (own.length) return own;
    const pills = Array.from(box.querySelectorAll('.mantine-MultiSelect-pill, [class*="Pill-label"], .el-select__tags-text, .el-tag__content, .v-chip__content, .v-select__selection-text, .MuiChip-label')).filter(x => !x.parentElement.closest('.mantine-MultiSelect-pill, .el-tag, .v-chip, .MuiChip-root') || !x.matches('.mantine-MultiSelect-pill'));
    return Array.from(new Set(pills.map(textOf).filter(Boolean)));
  }
  async function fillMultiCombo(el, wants) {
    const norm = x => String(x).toLowerCase().replace(/\s+/g, ' ').trim();
    const chosenNow = () => new Set(multiChosen(el).map(norm));
    const isChosen = o => o.el.matches('[aria-selected="true"], .ant-select-item-option-selected, .is-selected, [data-checked="true"], [data-combobox-selected]') || chosenNow().has(norm(o.text));
    const matchOf = (o, w) => norm(o.text) === norm(w) || !!pickSkill([o], w);
    const listOpen = () => (comboScope(el) ? scopedOptions(el) : []).length > 0;
    const open = async () => { if (listOpen()) return; closeOtherMenus(el); el.focus(); openCombo(el); await sleep(150); if (!listOpen()) { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown' })); await sleep(150); } };
    const editable = el.tagName === 'INPUT' && !el.readOnly;
    await open();
    let opts = await waitOptions(800, el);
    const sc = comboScope(el);
    const holder = sc && Array.from(sc.querySelectorAll('*')).concat([sc]).find(n => n.scrollHeight > n.clientHeight + 4 && /auto|scroll|hidden/.test(getComputedStyle(n).overflowY));
    const complete = !holder || opts.length >= 40;
    // 1) the options on screen that are answers
    for (const o of opts.slice(0, 80)) {
      if (!wants.some(w => matchOf(o, w)) || isChosen(o)) continue;
      await open();
      const cur = scopedOptions(el).find(x => norm(x.text) === norm(o.text)) || o;
      clickOption(cur); await sleep(160);
    }
    // 2) answers not on screen in a longer, searchable list: search each (a few at most)
    if (!complete && editable) {
      for (const w of wants.filter(w => !chosenNow().has(norm(w))).slice(0, 6)) {
        await open(); typeQuery(el, String(w));
        const found = await waitOptions(1500, el);
        const pick = found.find(o => norm(o.text) === norm(w)) || pickSkill(found, w);
        if (pick && !isChosen(pick)) { clickOption(pick); await sleep(160); }
        if (el.value) { typeQuery(el, ''); await sleep(60); }
      }
    }
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' }));
    try { el.blur(); } catch (e) { /* ignore */ }
    await sleep(120);
    const now = multiChosen(el);
    return now.length ? now.join(', ') : '';
  }
  async function fillCustomSelect(el, value) {
    let cands = (Array.isArray(value) ? value : [value]).filter(v => v != null && v !== '').slice(0, 4);
    if (el.tagName === 'INPUT' && (rsControl(el) || el.getAttribute('role') === 'combobox')) {
      const all = await readComboList(el);
      try { el.__apPage = all.length; } catch (e) { /* ignore */ }   // (a long untyped page: a list searched on the server)
      // the whole list is in hand (a static one, not a page of a search): what do the rules say now that they can see it?
      if (state.redecide && all.length >= 2 && all.length <= 400 && !semanticKind() && !all.some(o => /type to search|start typing/i.test(o.text))) {
        const v2 = state.redecide(all);
        if (v2 === null || v2 === '') { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); try { el.blur(); } catch (e) { /* ignore */ } return false; }   // none of these is yours
        if (v2 !== undefined) { const l2 = (Array.isArray(v2) ? v2 : [v2]).filter(v => v != null && v !== ''); cands = l2.concat(cands.filter(c => !l2.some(x => String(x) === String(c)))).slice(0, 6); }
      }
      if (all.length >= 2) {
        const real = cands.filter(c => !/^__/.test(String(c)));
        let pick = cands.includes('__DECLINE__') && !real.length ? U.pickDecline(all) : null;
        const sem = real.length ? semanticPick(all, real) : undefined;
        // (an exact choice for any of your answers before a look-alike for the first: "Economics" for "Economics and
        // Computer Science", not "Computer Science and Mathematics" / "Computer Science")
        const strong = () => { for (const c of real) { const o = U.pickOption(all, c, { minScore: 0.9 }); if (o) return o; } return null; };
        if (!pick && real.length) pick = sem !== undefined ? sem : (strong() || real.map(c => bestComboOption(all, String(c))).find(Boolean) || U.pickOptionAny(all, real));
        // a GPA over ranges ("< 3.0 · 3.0 - 3.4 · 3.5 - 3.9", Five Rings): the range yours is in. A react-select's choices are
        // only known once it is open, so the range could not be chosen before (3.86 matched none of them: left for you)
        if (real.length && /^(gpa|gpa_bucket)$/.test(state.fillKey || '') && /^\d+(\.\d+)?$/.test(String(firstScalar(real)).trim()) && !(pick && String(pick.text || '').trim() === String(firstScalar(real)).trim())) { const fm = state.fillMeta || {}, b = U.gpaBucket(all, firstScalar(real), { round: ROUND_RE.test(`${fm.label || ''} ${fm.hint || ''}`) }); if (b) pick = b; }
        if (!pick && cands.includes('__DECLINE__')) pick = U.pickDecline(all);
        const close = () => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); try { el.blur(); } catch (e) { /* ignore */ } };
        if (pick) { clickOption(pick); await sleep(80); close(); return pick.text; }
        close();
        // full short list shown and nothing fits: don't burn time typing. A long list (Greenhouse's School shows the
        // first 100 of thousands alphabetically) is only a page of a searchable list — type to search it. (A school is
        // still typed: a list that takes new entries offers "Create …" for it.) Nothing fits at all: its "Other".
        const shortList = all.length >= 3 && all.length < 40 && !all.some(o => /type to search|start typing/i.test(o.text));
        const other = sem !== undefined && all.find(o => OTHER_OPT_RE.test(o.text || ''));
        const pickOther = async () => { el.focus(); openCombo(el); await waitOptions(800, el); const o2 = scopedOptions(el).find(o => o.text === other.text) || other; clickOption(o2); await sleep(80); close(); return `${o2.text} (${firstScalar(real)} is not in this list)`; };
        if (shortList && semanticKind() === 'school') { const got = await fillComboInput(el, real[0]); if (got) return got; }
        if (shortList) return other ? pickOther() : false;
      } else {
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' }));
      }
      for (const c of (semanticKind() ? [cands.filter(c => !/^__/.test(String(c)))] : cands.slice(0, 2))) { const got = await fillComboInput(el, c); if (got) return got; }   // async search lists (School, Location)
      return false;
    }
    for (const c of cands) {
      const got = await fillCustomSelectOnce(el, c);
      if (got) return got;
    }
    return false;
  }

  function firstScalar(value) {
    if (Array.isArray(value)) return value.find(v => v != null && v !== '' && !/^__/.test(String(v))) ?? value[0];
    return value;
  }

  // Workday-style date sections (Month/Day/Year spinbuttons inside dateInputWrapper): paste the whole date so
  // Workday's own parser stores it (setting .value only changes what is displayed).
  async function fillDateSection(el, value) {
    const wrap = el.closest('[data-automation-id="dateInputWrapper"]') || el.parentElement;
    const part = sel => wrap.querySelector(`[data-automation-id="${sel}"]`);
    const m = part('dateSectionMonth-input'), d = part('dateSectionDay-input'), y = part('dateSectionYear-input');
    const aid = el.getAttribute('data-automation-id') || '';
    let v = String(value).trim(), mm = '', dd = '', yyyy = '';
    let r;
    if ((r = v.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) { yyyy = r[1]; mm = r[2]; dd = r[3] || ''; }
    else if ((r = v.match(/^(\d{1,2})\/(?:(\d{1,2})\/)?(\d{4})$/))) { mm = r[1]; dd = r[2] || ''; yyyy = r[3]; }
    else if (/^\d{4}$/.test(v)) { if (aid.includes('Year')) yyyy = v; else return false; }
    else if (/^\d{1,2}$/.test(v)) { if (aid.includes('Month')) mm = v; else if (aid.includes('Day')) dd = v; else return false; }
    else return false;
    mm = mm || (m && m.value) || ''; yyyy = yyyy || (y && y.value) || ''; dd = dd || (d && d.value) || '01';
    const parts = []; if (m) parts.push(String(mm).padStart(2, '0')); if (d) parts.push(String(dd).padStart(2, '0')); if (y) parts.push(yyyy);
    if (parts.some(x => !x || x === '00')) return false;                // wait until both month and year are known
    const text = parts.join('/');
    const first = m || d || y;
    first.focus();
    const dt = new DataTransfer(); dt.setData('text/plain', text); dt.setData('text', text);
    first.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    await sleep(250);
    const shown = [m, d, y].filter(Boolean).map(x => x.value.padStart(x === y ? 4 : 2, '0')).join('/');
    if (shown !== text) {                                                // fallback: set each part
      if (m) setNativeValue(m, String(mm).padStart(2, '0')); if (d) setNativeValue(d, String(dd).padStart(2, '0')); if (y) setNativeValue(y, yyyy);
    }
    first.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    try { first.blur(); } catch (e) { /* ignore */ }                     // a real blur makes Workday commit the date
    await sleep(80);
    return text;
  }

  // Wait for an upload widget to show the file (≤ 3 s); if it never does, drop the file on the zone next to the hidden
  // input (some ATSs only listen for a drop there) and wait again. → what the card shows for that row.
  async function confirmUpload(el, f, shown) {
    for (let i = 0; i < 30 && !shown(); i++) await sleep(100);
    if (!shown()) {
      const ZONE = '[data-automation-id*="drop" i],[class*="dropzone" i],[class*="drop-zone" i],[class*="file-drop" i],[class*="upload-area" i]';
      let zone = el.closest(ZONE), node = el.parentElement;
      for (let i = 0; !zone && node && i < 4; i++, node = node.parentElement) zone = node.querySelector(ZONE);
      if (zone) {
        const dt2 = new DataTransfer(); dt2.items.add(f);
        for (const type of ['dragenter', 'dragover', 'drop']) zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt2 }));
        for (let i = 0; i < 30 && !shown(); i++) await sleep(100);
      }
    }
    return f.name + (shown() ? '' : ' (check the page)');
  }

  function traceOn() { try { return sessionStorage.getItem('ap-trace') === '1'; } catch (e) { return false; } }
  function trace(what, t0) { if (traceOn()) console.log(`APTRACE ${Date.now() - t0}ms ${what}`); }
  // How many boxes a "check the ones that apply" question allows: "Select 1-3" → 3, "choose up to two" → 2, "pick three"
  // → 3; none stated → 0 (no limit).
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  function pickLimit(q) {
    const t = String(q || '').toLowerCase(), n = w => NUMW[w] || parseInt(w, 10) || 0;
    let m = t.match(/\b(?:select|choose|pick|check|tick|mark|indicate)\s+(?:between\s+)?(\d|one|two|three|four|five)\s*(?:-|–|—|to|and)\s*(\d|two|three|four|five|six)\b/);
    if (m) return n(m[2]);
    m = t.match(/\b(?:up to|at most|no more than|a maximum of|maximum of|max(?:imum)?:?)\s*(\d|one|two|three|four|five|six)\b/);
    if (m) return n(m[1]);
    m = t.match(/\b(?:select|choose|pick)\s+(?:your\s+)?(?:top\s+)?(\d|two|three|four|five)\b(?!\s*(?:or more|\+))/);
    return m ? n(m[1]) : 0;
  }
  async function applyValue(entry, value, profile) {
    const t0 = Date.now();
    try { return await applyValueTimed(entry, value, profile); }
    finally { markApplied(entry && entry.meta && entry.meta.id); trace(`${(entry && entry.meta && (entry.meta.label || entry.meta.name)) || '?'} [${entry && entry.meta && entry.meta.kind}]`, t0); }
  }
  async function applyValueTimed(entry, value, profile) {
    state.applyingEl = entry && entry.el;
    const was = [state.fillKey, state.fillProfile, state.fillStudying];
    state.fillKey = (entry && entry.meta && entry.meta.fillKey) || ''; state.fillProfile = profile || state.lastProfile || {};
    state.fillStudying = entry && entry.meta ? entry.meta.fillStudying : undefined;
    try { return await applyValueInner(entry, value, profile); }
    finally { state.applyingEl = null; [state.fillKey, state.fillProfile, state.fillStudying] = was; }
  }
  // School and Degree are matched by meaning, not by looking alike: "Harvard Business School" is another school and "BS"
  // another degree, while "Harvard Univ.", "Harvard College", "A.B.", "BA/BS" or "4 Year Degree" are yours (lib/util.js).
  const SCHOOL_KEYS = new Set(['school', 'highSchool']);
  const DEGREE_KEYS = new Set(['degree', 'degree_level']);
  function studyingNow(p) { return state.fillStudying != null ? !!state.fillStudying : (!(p && p.gradYear) || Number(p.gradYear) >= new Date().getFullYear()); }
  function schoolAliasesFor(want, p) { return p && U.schoolNorm(want) === U.schoolNorm(p.school) ? p.schoolAliases : null; }
  function semanticKind(key = state.fillKey) { return SCHOOL_KEYS.has(key) ? 'school' : DEGREE_KEYS.has(key) ? 'degree' : ''; }
  function semanticPick(opts, want) {                 // the matching option, null (none of them is yours) — or undefined: no opinion
    const kind = semanticKind();
    if (!kind || want == null || want === '__DECLINE__') return undefined;
    const p = state.fillProfile || state.lastProfile || {};
    if (kind === 'school') { const w = firstScalar(want); return w == null || /^__/.test(String(w)) ? undefined : U.matchSchool(opts, w, schoolAliasesFor(w, p)); }
    // (your profile's degree last: a plain "Bachelor's Degree" remembered from another site still means your BA, not a BS)
    const list = [].concat(want).filter(v => v != null && v !== '');
    if (p.degree && state.fillStudying == null && !list.some(v => String(v) === String(p.degree))) list.push(p.degree);
    return U.matchDegree(opts, list, { studying: studyingNow(p) });
  }
  function semanticQueries(want) {                    // what to type into a search box for it, best first
    const kind = semanticKind(), p = state.fillProfile || state.lastProfile || {};
    if (kind === 'school') { const w = firstScalar(want); return w == null || /^__/.test(String(w)) ? null : U.schoolQueries(w, schoolAliasesFor(w, p)); }
    if (kind === 'degree') return U.degreeQueries(want);
    return null;
  }
  // Why a School / Degree list was left for you (shown under the question on the card)
  function semanticMiss(key, value, p) {
    const kind = semanticKind(key), v = firstScalar(value);
    if (!kind || v == null || /^__/.test(String(v))) return '';
    if (kind === 'school') return `${v} isn't in this list under any name Prism knows — pick it, or add the name this site uses under Settings → Profile → Other names for your university.`;
    return `Your degree (${(p && p.degree) || v}) isn't in this list — choose the right option yourself.`;
  }
  // "Create “Harvard University”" in a list that takes new entries (react-select Creatable): your exact school
  function createOption(opts, want) {
    const n = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return opts.find(o => { const m = String(o.text || '').match(/^(?:create|add|use|enter)\b\s*:?\s*["“'‘]?(.+?)["”'’]?\s*$/i); return m && n(m[1]) === n(want); }) || null;
  }
  // None of the list is your school (or degree) but it has "Other": choose it and write yours in its "please specify" box
  const OTHER_OPT_RE = /^\s*(other\b|not listed|my (school|university|college|degree) is not listed|none of the (above|these|listed))/i;
  const IF_YES_RE = /^\s*(?:optional\s*[:\-–—]\s*)?(?:if\s+["'“‘]?(?:so|yes)\b|if\s+you\s+(?:answered|selected|said|chose|checked)\s+["'“]?yes\b|if\s+you\s+(?:have|had|currently have)\s+(?:any\s+)?(?:upcoming|prior|previous|other|existing|outstanding|competing)\b)/i;   // a follow-up that only applies to a Yes above
  const IF_NO_RE = /^\s*(?:optional\s*[:\-–—]\s*)?(?:if\s+["'“‘]?(?:no|not)\b|if\s+you\s+(?:answered|selected|said|chose|checked)\s+["'“]?no\b)/i;   // …and one that only applies to a No ("If no, please provide additional context", Airbnb)
  const OTHER_SPEC_RE = /^\s*(if\s+["'“‘]?(other|not\s+listed|you\s+(selected|chose|picked|answered)\b.*\bother)\b.*|other\b.{0,25}\b(please\s+)?(specify|describe|explain|enter|list|name)\b.*|please\s+specify.*|specify(\s+other)?|other|other\s+(school|university|college|institution|degree|major)(\s+name)?|(school|university|college|institution|degree|major)\s*\(?other\)?|(school|university|college|institution)\s+not\s+(listed|found).*)\s*:?\s*$/i;
  function otherSpecifyBox(el) {
    const after = x => !!(el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (let box = el.parentElement, i = 0; box && box !== document.body && i < 4; box = box.parentElement, i++) {
      const inputs = Array.from(box.querySelectorAll('input[type=text], input:not([type]), textarea')).filter(x => x !== el && isVisible(x) && after(x));
      const hit = inputs.find(x => OTHER_SPEC_RE.test(labelFor(x, 'text') || x.getAttribute('aria-label') || x.placeholder || '') || /other/i.test(`${x.name || ''} ${x.id || ''}`));
      if (hit) return hit;
      if (inputs.length) break;                       // the next field is something else: no box of its own
    }
    return null;
  }
  // select2 whose list comes from the server (an empty <select>): open it, type into its search box, wait for the
  // results and pick yours — select2 then adds that option to the <select> and selects it.
  async function fillSelect2Search(sel, ui, value) {
    const want = firstScalar(value);
    if (want == null || /^__/.test(String(want))) return '';
    const sq = semanticQueries(value);
    const queries = Array.from(new Set((sq && sq.length ? sq : [String(want), String(want).split(/[,(]/)[0].trim()]).filter(Boolean)));
    const opener = ui.querySelector('.select2-selection, .select2-choice') || ui;
    const openList = () => document.querySelector('.select2-container--open .select2-results__options, .select2-drop-active .select2-results');
    const results = () => Array.from(document.querySelectorAll('.select2-container--open .select2-results__option, .select2-drop-active .select2-result-selectable'))
      .filter(o => isVisible(o) && !o.matches('.select2-results__message, .loading-results, .select2-results__option--group, [aria-disabled="true"]') && !NOTICE_RE.test(textOf(o)) && !/^(please enter|searching|no results|loading)/i.test(textOf(o)))
      .map(o => ({ el: o, text: textOf(o), value: '' }));
    const close = () => { const box = document.querySelector('.select2-container--open .select2-search__field, .select2-drop-active .select2-input') || sel; box.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })); };
    const deadline = Date.now() + 12000;
    for (const q of queries) {
      if (Date.now() > deadline) break;
      try { ui.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      if (!openList()) { opener.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); await sleep(60); }
      if (!openList()) { try { opener.focus(); } catch (e) { /* ignore */ } opener.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40 })); await sleep(60); }
      const search = document.querySelector('.select2-container--open .select2-search__field, .select2-drop-active .select2-input');
      if (!search) { close(); return ''; }
      typeQuery(search, q);
      search.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: q.slice(-1) }));
      let opts = [], busySeen = false;
      for (let t = 0; t < 4500; t += 100) {                                // the site's search round trip
        await sleep(100);
        opts = results();
        const busy = Array.from(document.querySelectorAll('.select2-container--open .loading-results, .select2-container--open .select2-results__message, .select2-drop-active .select2-searching')).some(n => isVisible(n) && /search|loading/i.test(textOf(n)));
        if (busy) busySeen = true;
        if (opts.length && !busy) break;
        // ("No results found" right after "Searching…" is this query's answer; before any search it may be the last one's)
        if (!busy && t >= (busySeen ? 200 : 1500) && Array.from(document.querySelectorAll('.select2-container--open .select2-results__message, .select2-drop-active .select2-no-results')).some(n => isVisible(n) && /no results|not found/i.test(textOf(n)))) break;
      }
      const sem = semanticPick(opts, value);
      const pick = sem !== undefined ? sem : (bestComboOption(opts, String(want)) || null);
      if (!pick) { typeQuery(search, ''); continue; }
      for (const t of ['mouseover', 'mousedown', 'mouseup']) pick.el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0 }));   // select2 picks on mouseup
      await sleep(120);
      if (openList()) { pick.el.click(); await sleep(100); }
      const now = sel.options[sel.selectedIndex];
      if (sel.value && now) { if (openList()) close(); return now.text; }
    }
    if (openList()) close();
    return '';
  }
  async function otherSelect(el, opts, value) {
    const v = firstScalar(value);
    const other = opts.find(o => OTHER_OPT_RE.test(o.text || ''));
    if (!other || v == null || /^__/.test(String(v))) return null;
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    if (d && d.set) d.set.call(el, other.value); else el.value = other.value;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    flash(enhancedSelectUI(el) || el);
    let box = null;
    for (let i = 0; i < 6 && !box; i++) { await sleep(i ? 100 : 30); box = otherSpecifyBox(el); }   // the box often appears once "Other" is chosen
    if (box) { if (!state.touched.has(box)) state.touched.set(box, box.value); setNativeValue(box, String(v)); flash(box); return { ok: true, display: `Other: ${v}` }; }
    return { ok: true, display: `Other (${v} is not in this list)` };
  }
  async function applyValueInner(entry, value, profile) {
    const { el, meta, radios } = entry;
    const kind = meta.kind;
    if (value == null || value === '') return { ok: false };
    if (!state.originals.has(meta.id)) {
      state.originals.set(meta.id, currentValueOf(el, kind));
      if (kind === 'radio' && entry.radios) state.radioOrig.set(meta.id, entry.radios.findIndex(r => r.checked));
      state.fillOrder.push(meta.id);
    }

    if (value === '__COVER_LETTER_TEXT__' || value === '__COVER_LETTER_FILE__') {
      const C = globalThis.APCover, D = globalThis.APDocx;
      if (!C) return { ok: false };
      const r = C.forMode(profile, state.mode, getContext());
      if (!r) return { ok: false };                                   // no letter of yours yet: left for you
      if (value === '__COVER_LETTER_TEXT__') value = r.body;
      else if (D) { const bytes = D.build(r.full); value = '__FILE__'; profile = { ...profile, _coverFile: { name: `${(r.vars.name || 'Cover_Letter').replace(/\s+/g, '_')}_Cover_Letter.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', base64: D.toBase64(bytes) } }; }
      else return { ok: false };
    }
    if (kind === 'file') {
      let file = null;
      if (value === '__RESUME_FILE__') file = profile.resumeFile;
      else if (value === '__TRANSCRIPT_FILE__') file = profile.transcriptFile;
      else if (value === '__FILE__') file = profile._coverFile;
      if (!file || !file.base64) return { ok: false };
      // a form that says how the file should be named ("Resume File name: Firstname Lastname – Resume", Ardea) gets it
      // under that name — the file itself is the one you saved
      if (file.name) { const asked = U.requestedFileName(`${meta.label || ''} ${meta.hint || ''}`, profile, file.name); if (asked && asked !== file.name) file = { ...file, name: asked }; }
      // already in this upload box's list: Dropzone, FilePond and Uppy leave a fresh, empty file input after each upload,
      // and attaching to it again added the same cover letter three times (and more on every Fill again)
      const zone = fileZone(el), base = String(file.name || '').replace(/\.[^.]+$/, '');
      if (zone && file.name && (textOf(zone).includes(file.name) || (base.length > 6 && textOf(zone).includes(base)))) return { ok: true, kept: true, display: `${file.name} (already attached)` };
      const acc = String(el.getAttribute('accept') || '').trim();
      if (acc && file.name) {                                            // a field that only takes PDF gets no .docx (and the reverse)
        const nm = file.name.toLowerCase(), ty = String(file.type || '').toLowerCase();
        const ok = acc.split(',').map(a => a.trim().toLowerCase()).filter(Boolean).some(a => (a.startsWith('.') ? nm.endsWith(a) : a.endsWith('/*') ? ty.startsWith(a.slice(0, -1)) : ty === a));
        if (!ok) return { ok: false, error: `this upload only takes ${acc.replace(/application\//g, '').replace(/,\s*/g, ', ')} — your saved file is ${file.name}` };
      }
      try {
        const f = b64ToFile(file);
        const dt = new DataTransfer();
        dt.items.add(f);
        el.files = dt.files;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        const shown = () => { const t = document.body.innerText; return t.includes(f.name) || t.includes(f.name.replace(/\.[^.]+$/, '')) || /successfully uploaded/i.test(t); };
        // a plain file box you can see shows the chosen file itself: nothing to wait for (it used to wait 3 s per box)
        const native = isVisible(el) && Number(getComputedStyle(el).opacity) > 0.1 && el.getBoundingClientRect().width >= 40 && el.files && el.files.length === 1 && el.files[0].name === f.name;
        if (native) { flash(el.parentElement || el); return { ok: true, display: f.name }; }
        // A custom upload widget lists the file once it is uploaded. During a fill that check runs alongside the other
        // fields and is settled at the end of the pass (it used to hold the whole fill up to 3 s per upload box — 6 s
        // with the drop fallback — e.g. a cover letter on Greenhouse).
        if (state.deferUploads && !shown()) {
          flash(el.parentElement || el);
          return { ok: true, display: f.name, pending: confirmUpload(el, f, shown) };
        }
        const display = await confirmUpload(el, f, shown);
        flash(el.parentElement || el);
        return { ok: true, display };
      } catch (e) { return { ok: false, error: String(e) }; }
    }
    if (kind === 'select') {
      // a list that arrives after the page — a country list fetched late, the states once the country is chosen ("Loading…"):
      // wait a moment for its options (Country and State were left empty)
      const ui0 = enhancedSelectUI(el);
      if (realOptionCount(el) < 1 && !(ui0 && /select2/.test(String(ui0.className || '')))) {
        try { el.dispatchEvent(new FocusEvent('focus')); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); } catch (e) { /* ignore */ }
        for (let i = 0; i < 27 && realOptionCount(el) < 1; i++) await sleep(150);
      }
      const opts = optionsOf(el);
      // a list that takes several (<select multiple>) and an answer that is several: every one of them ("which offices will
      // you need work authorization for": all the offices you chose — only the first was picked)
      if (el.multiple && meta.multiAll && Array.isArray(value) && value.length > 1) {
        const picks = []; for (const v of value) { const p = U.pickOption(opts, v); if (p && !picks.some(x => x.value === p.value)) picks.push(p); }
        if (picks.length) {
          for (const o of Array.from(el.options)) if (picks.some(p => p.value === o.value)) o.selected = true;
          el.dispatchEvent(new Event('input', { bubbles: true, composed: true })); el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          flash(enhancedSelectUI(el) || el);
          return { ok: true, display: picks.map(p => p.text).join(', ') };
        }
      }
      const sem = semanticPick(opts, value);
      const pick = sem !== undefined ? sem : value === '__DECLINE__' ? U.pickDecline(opts) : (Array.isArray(value) ? (value.includes('__DECLINE__') ? (U.pickOptionAny(opts, value.filter(v => v !== '__DECLINE__')) || U.pickDecline(opts)) : U.pickOptionAny(opts, value)) : U.pickOption(opts, value));
      if (!pick && value !== '__DECLINE__') {                        // select2 searching a server: type into its own search box
        const ui = enhancedSelectUI(el);
        if (ui && /select2/.test(String(ui.className || ''))) { const got = await fillSelect2Search(el, ui, value); if (got) { flash(ui); return { ok: true, display: got }; } }
      }
      if (!pick && sem !== undefined) { const r = await otherSelect(el, opts, value); if (r) return r; }
      if (!pick) return { ok: false };
      const proto = HTMLSelectElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, pick.value); else el.value = pick.value;
      // two options can share a value ("Canada +1" and "United States of America +1" are both "1" on tal.net): setting the
      // value picks the first of them, so choose the one meant by its place in the list (it showed Canada)
      { const all = Array.from(el.options || []), cur = all[el.selectedIndex];
        if (cur && textOf(cur) !== pick.text) { const k = all.findIndex(o => o.value === pick.value && (textOf(o) || o.label || o.value) === pick.text); if (k >= 0) el.selectedIndex = k; } }
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      flash(enhancedSelectUI(el) || el);
      return { ok: true, display: pick.text };
    }
    if (kind === 'radio') {
      const opts = meta.options;
      const sem = semanticPick(opts, value);
      const pick = sem !== undefined ? sem : value === '__DECLINE__' ? U.pickDecline(opts) : (Array.isArray(value) ? (value.includes('__DECLINE__') ? (U.pickOptionAny(opts, value.filter(v => v !== '__DECLINE__')) || U.pickDecline(opts)) : U.pickOptionAny(opts, value)) : U.pickOption(opts, value));
      if (!pick) return otherChoice(opts, radios, el, value);
      const viaR = otherFirst(pick, value);                          // "Other" came first because none of the choices is yours
      if (viaR) { const r2 = await otherChoice(opts, radios, el, viaR); if (r2 && r2.ok) return r2; }
      const r = radios[pick.index];
      if (!r.checked) { r.click(); if (!r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } }
      flash(r);
      return { ok: true, display: pick.text };
    }
    if (kind === 'buttons') {
      const opts = meta.options;
      const sem = semanticPick(opts, value);
      const pick = sem !== undefined ? sem : value === '__DECLINE__' ? U.pickDecline(opts) : (Array.isArray(value) ? U.pickOptionAny(opts, value.filter(v => v !== '__DECLINE__')) : U.pickOption(opts, value));
      if (!pick) return otherChoice(opts, entry.buttons, el, value);
      const viaB = otherFirst(pick, value);
      if (viaB) { const r2 = await otherChoice(opts, entry.buttons, el, viaB); if (r2 && r2.ok) return r2; }
      const b = entry.buttons[pick.index];
      try { b.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); b.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); b.click();
      flash(b);
      return { ok: true, display: pick.text };
    }
    if (kind === 'checkbox') {
      const vals = (Array.isArray(value) ? value : [value]).filter(v => v != null && v !== '').map(String);
      const yn = U.plainYesNo(vals[0]);                         // "I am not a protected veteran" is an answer to find, not a Yes
      let want;
      if (yn === 'yes' || yn === 'no') {
        want = yn === 'yes';
        // one box of a group that says "Yes" / "No" / "I do not wish to answer": the answer is the group's, so only the
        // box that says it is ticked (a Yes used to tick all of them)
        if (meta.question || meta.groupLabel) {
          const own = String(meta.label || '').trim(), bare = /^(yes|no|y|n|true|false)$/i.test(own) || (/^(yes|no)\b/i.test(own) && own.split(/\s+/).length <= 8);
          if (bare) want = U.plainYesNo(own) === yn;
          else if (/\b(wish|want|prefer|choose|decline)\b[^.]{0,14}\bto (answer|say|disclose|respond|specify|identify|self[- ]identify)\b|\bprefer not\b|^decline\b|\b(do not|don't) know\b|\bnot sure\b|^n\/a$|^not applicable$/i.test(own)) want = false;
        }
        // an option of a "select all that apply" list that stays unticked isn't news: don't list it as filled
        if (!want && !isOn(el) && (meta.question || meta.groupLabel)) return { ok: true, display: 'left unchecked', quiet: true };
      } else if (meta.question || meta.groupLabel) {          // one option of a "check all that apply" group: tick it if it is one of the answers
        const norm = x => String(x || '').replace(/\(.*?\)/g, '').trim().toLowerCase();
        const lab = norm(meta.label);
        // (the CC-305 form's third box says "I do not want to answer")
        const hit = (l, v) => v === '__DECLINE__' ? /decline|not (to )?(disclose|answer|say|wish)|prefer not|rather not|choose not|(do not|don'?t) (wish|want) to (answer|disclose|say|self[- ]identify|identify|respond)/i.test(l) : (norm(l) === v.toLowerCase() || (U.similarity(norm(l), v) >= 0.86 && U.negated(l) === U.negated(v)));
        if (meta.multiAll) want = vals.some(v => hit(meta.label, v));
        else {                                                  // single best answer for the whole group: "LinkedIn", not "LinkedIn" + "Other"
          const box = el.closest('fieldset, [role="group"], [role="list"], ul, ol') || el.parentElement.parentElement;
          const labels = Array.from(box.querySelectorAll('input[type=checkbox], [role="checkbox"]')).map(c => explicitLabel(c) || c.value || btnText(c));
          // your answers in order, each against the whole group: the box that says it, else the one a list of the same
          // choices would take ("LinkedIn" is "LinkedIn Job Posting") — only then the next answer ("Other" was ticked on
          // Five Rings' list, which had a LinkedIn box worded another way)
          const opts = labels.filter(Boolean).map(t => ({ text: String(t), value: String(t) }));
          let target = null;
          for (const v of vals) {
            const said = labels.find(l => hit(l, v));
            if (said != null) { target = l => hit(l, v); break; }
            if (v === '__DECLINE__') continue;
            const o = U.pickOption(opts, v, { minScore: 0.9 });
            if (o) { target = l => norm(l) === norm(o.text); break; }
          }
          want = !!target && target(meta.label);
        }
        if (!want) return { ok: true, display: 'left unchecked', quiet: true };
      } else want = false;
      // "Select 1-3 from below", "choose up to two": never more ticks in the group than the question allows (all five
      // offices of a "Select 1-3" list used to be ticked). The first ones in the list win.
      if (want && !isOn(el) && (meta.question || meta.groupLabel)) {
        const lim = pickLimit(`${meta.question || ''} ${meta.groupLabel || ''}`);
        if (lim) {
          const box = el.closest('fieldset, [role="group"], [role="list"], ul, ol') || (el.parentElement && el.parentElement.parentElement);
          const on = box ? Array.from(box.querySelectorAll('input[type=checkbox], [role="checkbox"]')).filter(isOn).length : 0;
          if (on >= lim) return { ok: true, display: `left unchecked (the question allows ${lim})`, quiet: true };
        }
      }
      if (isOn(el) === want) return { ok: true, kept: true, display: want ? 'checked' : 'unchecked' };   // already as it should be
      if (isOn(el) !== want) {
        if (el.tagName === 'INPUT') { el.click(); if (el.checked !== want) { el.checked = want; el.dispatchEvent(new Event('change', { bubbles: true })); } }
        else {                                                  // ARIA checkbox: the page's own click handler flips it
          el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); el.click();
          for (let i = 0; i < 6 && isOn(el) !== want; i++) await sleep(40);   // React re-renders aria-checked a tick later
        }
        if (isOn(el) !== want) return { ok: false };
      }
      flash(el);
      return { ok: true, display: want ? 'checked' : 'unchecked' };
    }
    if (kind === 'custom-select') {
      let multi = isMultiCombo(el);
      if (!multi && meta.listValue) { closeOtherMenus(el); el.focus(); openCombo(el); await sleep(220); multi = isMultiCombo(el); if (!multi) el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' })); }   // a list answer: open it to see whether it takes several
      if (multi) {
        // a list answer ("Python, Java, C++" or the languages you speak) picks every match; other answers pick one
        const list = Array.isArray(value) ? (meta.multiAll ? value : [firstScalar(value)]) : (meta.listValue ? String(value).split(/\s*[,;]\s*/) : [String(value)]);
        const got = await fillMultiCombo(el, list.filter(v => v != null && v !== '' && !/^__/.test(String(v))));
        if (got) { flash(el); return { ok: true, display: got }; }
      }
      let got = await fillCustomSelect(el, value);
      if (!got) got = await enterManually(el, value);       // "Not listed? Click here to enter" (Citadel employer / school)
      if (!got) got = await typeFreely(el, value);          // an autocomplete box that suggests nothing and takes your own words
      if (!got) return { ok: false };
      flash(el);
      return { ok: true, display: got };
    }
    if (kind === 'contenteditable') {
      const sv = firstScalar(value);
      if (sv == null || /^__/.test(String(sv))) return { ok: false };
      setContentEditable(el, String(sv));
      flash(el);
      return { ok: true, display: String(sv) };
    }
    // text-like
    const scalar = firstScalar(value);
    if (scalar == null || /^__/.test(String(scalar))) return { ok: false };
    if (meta.segdate) { const got = await fillSegDate(el, scalar); if (!got) return { ok: false }; flash(el); return { ok: true, display: got }; }
    if (/^dateSection(Month|Day|Year)-input$/.test(el.getAttribute('data-automation-id') || '')) {
      const got = await fillDateSection(el, scalar);
      if (got) { flash(el.parentElement || el); return { ok: true, display: got }; }
      setNativeValue(el, String(scalar)); return { ok: true, display: String(scalar) };
    }
    let v = String(scalar);
    if (kind === 'number') v = v.replace(/[^\d.\-]/g, '');
    if (kind === 'text' && inDatePicker(el) && dateBits(v)) {
      const got = await typeDate(el, v, meta);
      if (!got) return { ok: false };
      flash(el); return { ok: true, display: got };
    }
    if (kind === 'text' || kind === 'tel') v = fitDateMask(v, el, meta);
    v = fitFormat(v, el, meta);
    if (kind === 'text' && looksAutocomplete(el, meta)) {             // Lever "Current location", Google Places, typeahead city fields
      const hinted = !!semanticKind() || meta.fillKey === 'major';
      const got = await fillAutocomplete(el, v, value, hinted);
      if (got) { flash(el); return { ok: true, display: got }; }
      if (hinted) {                                                    // no suggestion fits: type it, and check the box keeps it
        setNativeValue(el, v); el.dispatchEvent(new Event('change', { bubbles: true }));
        try { el.blur(); } catch (e) { /* ignore */ }
        el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        await sleep(400);
        if (!String(el.value || '').trim()) return { ok: false, error: 'this box only takes a choice from its suggestions' };
        flash(el); return { ok: true, display: el.value };
      }
    }
    setNativeValue(el, v);
    if (v && el.tagName === 'INPUT' && String(el.value || '').trim() && !typedOk(el.value, v)) {
      // a masked box (Inputmask "+1 (999) 999-9999", a date mask) mangled it: "+1 (6__) ___-____". Type it key by key,
      // and a date in the box's own digits order
      const tries = dateBits(v) ? Array.from(new Set([v, ...dateForms(v)])) : [v];
      for (const t of tries) { await typeKeys(el, t); if (typedOk(el.value, v)) break; }
      if (!typedOk(el.value, v)) return { ok: false };
      flash(el); return { ok: true, display: el.value };
    }
    if (v && el.tagName === 'INPUT' && !String(el.value || '').trim()) {
      // the page threw it away (a masked or sectioned field: MUI X dates, input masks): try it as a paste, then as typed
      // text — and if it still won't take it, say so instead of reporting it filled
      await sleep(30);
      if (!String(el.value || '').trim()) await pasteInto(el, v);
      if (!String(el.value || '').trim()) { try { el.focus(); el.select(); document.execCommand('insertText', false, v); } catch (e) { /* ignore */ } await sleep(30); }
      if (!String(el.value || '').trim()) return { ok: false };
    }
    closeCalendars();
    flash(el);
    return { ok: true, display: v };
  }
  // None of the listed choices is your answer, but there is an "Other:" choice with its own box (Google Forms, Jotform,
  // Qualtrics): choose Other and write the answer there — "How did you hear about us?" → Other: LinkedIn.
  const OTHER_RE = /^\s*other\b[\s:(\-–—]*(please specify|specify)?\)?\s*:?\s*$/i;
  function otherBox(choice, group) {
    const near = choice.closest('li, label, [class*="option" i], [class*="choice" i], [class*="item" i]') || choice.parentElement;
    const inNear = near && near.querySelector('input[type=text], input:not([type]), textarea');
    if (inNear) return inNear;
    const all = Array.from((group || document).querySelectorAll('input[type=text], input:not([type]), textarea')).filter(isVisible);
    return all.length === 1 ? all[0] : null;
  }
  // The rules answered "Other, then my real answer" (none of the listed sources is yours — "How did you hear about us?"):
  // when that Other choice has its own box (Google Forms), the real answer is what goes in it. (Without a box, "Other"
  // is simply chosen and an "If Other, how?" question under it gets the answer.)
  function otherFirst(pick, value) {
    if (!pick || !Array.isArray(value) || value.length < 2 || !OTHER_RE.test(String(pick.text || '')) || !/^\s*other\b/i.test(String(value[0] || ''))) return null;
    const rest = value.slice(1).filter(v => v != null && v !== '' && !/^\s*other\b/i.test(String(v)));
    return rest.length ? rest : null;
  }
  async function otherChoice(opts, choices, groupEl, value) {
    const v = firstScalar(value);
    if (v == null || /^__/.test(String(v)) || ['yes', 'no'].includes(U.yesNo(String(v))) || String(v).length > 80 || !choices) return { ok: false };
    const oi = opts.findIndex(o => OTHER_RE.test(o.text || ''));
    if (oi < 0) return { ok: false };
    const choice = choices[opts[oi].index != null ? opts[oi].index : oi];
    const group = (groupEl && groupEl.closest && groupEl.closest('[role="radiogroup"], fieldset, [role="group"]')) || (choice && choice.closest('[role="radiogroup"], fieldset, [role="group"]'));
    const box = choice && otherBox(choice, group);
    if (!box) return { ok: false };
    try { choice.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    if (choice.tagName === 'INPUT') { if (!choice.checked) choice.click(); } else { choice.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); choice.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); choice.click(); }
    await sleep(80);
    if (!state.touched.has(box)) state.touched.set(box, box.value);     // for Undo
    setNativeValue(box, String(v));
    flash(box);
    return { ok: true, display: `Other: ${v}` };
  }
  // the "Other:" choice's own text box is part of that question, not a question of its own
  function isOtherBox(el) {
    if (!(el.tagName === 'INPUT' && /^(text|)$/i.test(el.getAttribute('type') || '')) && el.tagName !== 'TEXTAREA') return false;
    const group = el.closest('[role="radiogroup"], fieldset, [role="group"]');
    if (!group || !group.querySelector('input[type=radio], [role="radio"], input[type=checkbox], [role="checkbox"]')) return false;
    const lab = (el.getAttribute('aria-label') || explicitLabel(el) || el.getAttribute('placeholder') || '').trim();
    return /^(other( response| \(please specify\)| please specify)?|please specify|if other,? .*|specify)$/i.test(lab) || !lab;
  }

  function closeCalendars() {
    const open = Array.from(document.querySelectorAll('.react-datepicker-popper, .react-datepicker__tab-loop, .flatpickr-calendar.open, #ui-datepicker-div, .daterangepicker, .ant-picker-dropdown:not(.ant-picker-dropdown-hidden), .el-picker__popper')).some(isVisible);
    if (open) try { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); } catch (e) { /* ignore */ }
  }
  async function pasteInto(el, v) {
    try {
      el.focus(); try { el.select(); } catch (e) { /* ignore */ }
      const dt = new DataTransfer(); dt.setData('text/plain', v);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      await sleep(60);
    } catch (e) { /* ignore */ }
  }
  // A date typed into a text box that shows its format ("MM/DD/YYYY", "MM/YYYY", "YYYY-MM-DD"): "May 2029" → "05/01/2029".
  // (A date picker rejects anything else: MUI X kept the box empty while the fill reported it filled.)
  function fitDateMask(v, el, meta) {
    const hay = [meta.placeholder, el.getAttribute && el.getAttribute('placeholder'), meta.hint, meta.label].map(x => String(x || '')).join(' ');
    const mask = hay.match(/\b(mm?|dd?|yyyy|yy)([\/.\-])(mm?|dd?|yyyy|yy)(?:\2(mm?|dd?|yyyy|yy))?\b/i);
    if (!mask) return v;
    const t = String(v).trim(); let y, m, d = 1, r;
    if ((r = t.match(/^([A-Za-z]+)\.?,?\s+(\d{4})$/))) { m = U.monthNumber(r[1]); y = +r[2]; }
    else if ((r = t.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) { y = +r[1]; m = +r[2]; d = +(r[3] || 1); }
    else if ((r = t.match(/^(\d{1,2})\/(\d{4})$/))) { m = +r[1]; y = +r[2]; }
    else if ((r = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { m = +r[1]; d = +r[2]; y = +r[3]; }
    else return v;
    if (!m || !y || m > 12) return v;
    const parts = [mask[1], mask[3], mask[4]].filter(Boolean);
    return parts.map(p => /^m/i.test(p) ? String(m).padStart(p.length, '0') : /^d/i.test(p) ? String(d).padStart(p.length, '0') : p.length === 4 ? String(y) : String(y).slice(-2)).join(mask[2]);
  }

  // Date pickers that take typed text but throw away anything not in their own format when the box loses focus (Ant
  // Design "YYYY-MM-DD" / "YYYY-MM", Element Plus, Vuetify…). Type it, press Enter, leave the box; if the box is empty
  // again, try the next common format. (They all reported "filled" while the page kept nothing.)
  const DATE_PICKER = '.ant-picker, .el-date-editor, .v-date-input, .react-datepicker__input-container, .MuiPickersInputBase-root, .MuiPickersTextField-root, [class*="datepicker" i], [class*="date-picker" i], [class*="DatePicker" i], [class*="DateInput" i], .flatpickr-input';
  function dateBits(v) {
    const t = String(v).trim(); let r, y, m, d = 1;
    if ((r = t.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/))) { m = U.monthNumber(r[1]); d = +r[2]; y = +r[3]; }
    else if ((r = t.match(/^([A-Za-z]+)\.?,?\s+(\d{4})$/))) { m = U.monthNumber(r[1]); y = +r[2]; }
    else if ((r = t.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) { y = +r[1]; m = +r[2]; d = +(r[3] || 1); }
    else if ((r = t.match(/^(\d{1,2})\/(\d{4})$/))) { m = +r[1]; y = +r[2]; }
    else if ((r = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { m = +r[1]; d = +r[2]; y = +r[3]; }
    else return null;
    return m && y && m <= 12 && d <= 31 ? { y, m, d } : null;
  }
  function inDatePicker(el) {
    for (let n = el, i = 0; n && i < 4; i++) {
      if (n.closest && n.closest(DATE_PICKER)) return true;
      const host = n.getRootNode && n.getRootNode().host;
      if (!host) return false;
      if (/date/i.test(host.tagName)) return true;               // <ui5-date-picker>, <sl-date…>, <x-date-input>
      n = host;
    }
    return false;
  }
  function markedInvalid(el) {
    if (el.getAttribute('aria-invalid') === 'true') return true;
    for (let n = el, i = 0; n && i < 3; i++) { const h = n.getRootNode && n.getRootNode().host; if (!h) break; if (/error|negative/i.test(h.getAttribute('value-state') || '') || h.hasAttribute('data-invalid')) return true; n = h; }
    return false;
  }
  async function typeDate(el, v, meta) {
    const b = dateBits(v); if (!b) return null;
    const p2 = n => String(n).padStart(2, '0');
    const ph = String(el.getAttribute('placeholder') || meta.placeholder || '');
    const monthOnly = /\bmonth\b/i.test(ph) && !/\b(day|date)\b/i.test(ph);     // Ant Design's month picker: "Select month"
    const mon = U.monthName(b.m) || '';
    const tries = [];
    const masked = fitDateMask(v, el, meta); if (masked !== v) tries.push(masked);
    if (el.closest('.ant-picker')) tries.push(monthOnly ? `${b.y}-${p2(b.m)}` : `${b.y}-${p2(b.m)}-${p2(b.d)}`);
    if (monthOnly) tries.push(`${b.y}-${p2(b.m)}`, `${p2(b.m)}/${b.y}`, `${mon} ${b.y}`);
    tries.push(`${p2(b.m)}/${p2(b.d)}/${b.y}`, `${b.y}-${p2(b.m)}-${p2(b.d)}`, `${mon} ${b.d}, ${b.y}`, `${p2(b.m)}/${b.y}`, `${b.y}-${p2(b.m)}`);
    for (const t of Array.from(new Set(tries)).slice(0, 6)) {
      el.focus(); setNativeValue(el, t);
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13, which: 13 }));
      await sleep(80);
      try { el.blur(); } catch (e) { /* ignore */ }
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await sleep(160);
      closeCalendars();
      if (String(el.value || '').trim() && !markedInvalid(el)) return el.value;
    }
    return null;
  }

  // The box around a control (its field wrapper) — never the control itself: Avature's <input class="field__input"> and
  // BEM "text-field" inputs match [class*="field"] too, and a suggestion list was then looked for inside the input
  function fieldBoxOf(el, sel) { return el.parentElement ? el.parentElement.closest(sel) : null; }
  // Text inputs that only accept a value picked from their own suggestion list.
  const SUGGEST_SEL = '.dropdown-results > *, .pac-container .pac-item, [role="listbox"] [role="option"], [class*="suggestion" i] li, li[class*="suggestion" i], [class*="autocomplete" i] li, [class*="typeahead" i] li, [class*="results" i] > [class*="result" i]';
  // A school / degree / major box that suggests as you type (iCIMS, Phenom, jQuery UI, typeahead.js): many keep only a
  // suggestion you picked and empty themselves on leaving otherwise
  function typeaheadHints(el) {
    if (el.getAttribute('list')) return false;                         // a <datalist> takes typed text as it is
    const own = `${el.className || ''} ${el.id || ''} ${el.name || ''} ${el.getAttribute('data-qa') || ''} ${el.getAttribute('data-testid') || ''}`;
    if (/autocomplete|typeahead|auto-?suggest|suggest|lookup|tt-input|awesomplete|search-?select/i.test(own)) return true;
    if (el.closest('[class*="typeahead" i], [class*="autocomplete" i], [class*="suggest" i]')) return true;
    if (/start typing|type to search|begin typing|search for|type (your|the|a) (school|university|college|degree|major)|^search/i.test(el.getAttribute('placeholder') || '')) return true;
    const box = fieldBoxOf(el, '.application-field, .field, [class*="field" i], .form-group') || el.parentElement;
    return !!(box && box !== document.body && box.querySelector('[class*="suggest" i], [class*="typeahead" i], ul[class*="results" i], div[class*="results" i], [role="listbox"]'));
  }
  function looksAutocomplete(el, meta) {
    if ((SCHOOL_KEYS.has(meta.fillKey) || DEGREE_KEYS.has(meta.fillKey) || meta.fillKey === 'major') && typeaheadHints(el)) return true;
    if (!/locat|city|town|address|residence|where.*(live|based)/i.test(`${meta.label} ${meta.name} ${meta.idAttr} ${meta.placeholder}`)) return false;
    const cls = `${el.className || ''} ${el.getAttribute('data-qa') || ''}`;
    if (/location-input|autocomplete|typeahead|pac-target|places|suggest/i.test(cls)) return true;
    const box = fieldBoxOf(el, '.application-field, .field, [class*="field" i]') || el.parentElement;
    return !!(box && box.querySelector('.dropdown-results, .dropdown-container, [class*="suggestion" i], [class*="autocomplete" i], [role="listbox"]'));
  }
  // menus some widgets append to <body> instead of next to the box (jQuery UI, typeahead.js, jQuery-Autocomplete)
  const BODY_SUGGEST_SEL = '.ui-autocomplete .ui-menu-item, .tt-menu .tt-suggestion, .autocomplete-suggestions .autocomplete-suggestion, .typeahead.dropdown-menu li, .easy-autocomplete-container li';
  async function fillAutocomplete(el, text, value, hinted) {
    const box = (fieldBoxOf(el, '.application-field, .field, [class*="field" i]') || el.parentElement.parentElement || document.body);
    const want = String(text);
    const sq = semanticQueries(value != null ? value : text);
    const queries = sq && sq.length ? sq : Array.from(new Set([want, want.split(',')[0].trim()])).filter(Boolean);
    let sawWidget = false;
    for (const [qi, q] of queries.entries()) {
      if (qi > 0 && !sawWidget && !hinted) break;                      // the box never offered suggestions: the city alone won't either
      el.focus();
      typeQuery(el, '');
      // a list that says "No results" before this query is typed may still say so a moment after: only a fresh notice —
      // or one that follows a "Searching…" — answers this query
      const notice = () => Array.from(box.querySelectorAll('[class*="no-results" i], [class*="noResults"], [class*="no-match" i], [class*="empty" i], [class*="notice" i], [role="listbox"] > *, [role="status"]')).concat(deepQueryAll('.ui-autocomplete .ui-menu-item, .tt-menu .tt-empty, .autocomplete-suggestions .autocomplete-no-suggestion'))
        .some(n => isVisible(n) && NONE_RE.test(textOf(n)) && textOf(n).length < 120);
      const noneBefore = notice();
      typeQuery(el, q);
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: q.slice(-1) }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: q.slice(-1) }));
      let opts = [], noneSince = 0, busySeen = false;
      // a suggestion list, a "Searching…" notice or an open combobox means the site is answering — wait for it (3.5 s);
      // nothing at all after 1.2 s: it's a plain text box after all; the site's own "No results" ends the wait at once
      const active = () => el.getAttribute('aria-expanded') === 'true' || Array.from(box.querySelectorAll('.dropdown-results, [role="listbox"], [class*="suggestion" i], [class*="autocomplete" i] ul, [class*="typeahead" i] ul')).some(isVisible) || deepQueryAll('.pac-container, .ui-autocomplete, .tt-menu, .autocomplete-suggestions').some(isVisible);
      for (let t = 0; t < 3500; t += 100) {
        await sleep(100);
        const local = Array.from(box.querySelectorAll(SUGGEST_SEL)).concat(deepQueryAll('.pac-container .pac-item'), deepQueryAll(BODY_SUGGEST_SEL));
        opts = local.filter(o => isVisible(o) && textOf(o) && !NOTICE_RE.test(textOf(o))).map(o => ({ el: o, text: textOf(o), value: '' }));
        if (!opts.length) opts = realOptions();
        if (opts.length) break;
        if (active()) sawWidget = true;
        else if (t >= 1200 && !sawWidget) break;
        if (listLoading() || Array.from(box.querySelectorAll('[class*="loading" i], [class*="spinner" i], [aria-busy="true"]')).some(isVisible)) { busySeen = true; noneSince = 0; continue; }
        if ((!noneBefore || busySeen) && notice()) { sawWidget = true; if (!noneSince) noneSince = Date.now(); else if (Date.now() - noneSince >= 250) break; }
        else noneSince = 0;
      }
      if (opts.length) sawWidget = true;
      if (!opts.length) continue;
      // suggestions often abbreviate ("Cambridge, MA, USA"): compare with states/countries spelled out
      const expand = t => String(t).replace(/\b([A-Z]{2})\b/g, (m, st) => (U.US_STATES && U.US_STATES[st]) || m).replace(/\b(USA|U\.S\.A\.|US|U\.S\.)\b/g, 'United States').replace(/\bUK\b/g, 'United Kingdom');
      const exp = opts.map(o => ({ ...o, text: expand(o.text), orig: o }));
      const sem = semanticPick(opts, value != null ? value : want);
      const hit = sem !== undefined ? null : bestComboOption(exp, want);
      const city = U.normalizeLabel(want.split(',')[0]);
      const pick = sem !== undefined ? sem : ((hit && hit.orig) || (opts.length && U.similarity(exp[0].text, want) >= 0.35 ? opts[0] : null) || (opts.length === 1 && U.normalizeLabel(opts[0].text).startsWith(city) ? opts[0] : null));
      if (!pick) continue;
      const tgt = pick.el;
      tgt.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      tgt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      tgt.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      tgt.click();
      await sleep(250);
      return el.value || pick.text;
    }
    return '';
  }

  // ---------------------------------------------------------------- learning
  function entryFromControl(el) {
    const kind = kindOf(el);
    if (!kind) return null;
    const gid = el.dataset.apGroup;
    if (kind === 'radio' && gid && state.fields.has(gid)) return state.fields.get(gid);
    const id = el.dataset.apId;
    if (id && state.fields.has(id)) return state.fields.get(id);
    // Not scanned yet (e.g., appeared later): build on the fly.
    const fid = ensureId(el);
    const meta = { id: fid, kind, label: labelFor(el, kind), name: el.name || '', idAttr: el.id || '', placeholder: el.placeholder || '', autocomplete: el.getAttribute('autocomplete') || '', options: kind === 'select' ? optionsOf(el) : [], maxlength: 0, accept: '', hint: '' };
    if (kind === 'radio') meta.label = groupLabel(el) || meta.label;
    if (kind === 'checkbox') meta.groupLabel = groupLabel(el);
    const entry = { el, meta };
    state.fields.set(fid, entry);
    return entry;
  }

  // Fields you touched yourself — a real click, tap or key press in the control, its label or its list. Only those are
  // learned as your answers: a site's resume parser or script that changes a field after Prism filled it is not you
  // (Greenhouse's parser setting School to "Aalto University" a few seconds after the fill was learned as your school,
  // and every later application then tried "Aalto University" first).
  // The events a field fires prove nothing: a script's el.click() on a radio fires a TRUSTED change event (so Prism's own
  // fill of a Yes/No question, a mask library reformatting a phone number and a site resetting a box were all learned as
  // "your answer" — 56 of them over the test forms without anyone touching a field). A trusted pointer or key event is
  // only ever yours.
  const touches = [];                                            // { el, ts }, oldest first
  let lastTouchAt = 0;
  const noteTouch = ev => {
    if (!ev.isTrusted) return;
    const t = (ev.composedPath && ev.composedPath()[0]) || ev.target;   // (inside a web component) …and its host
    if (!(t instanceof Element) || t.closest('[data-applypilot-ui]') || (ev.target instanceof Element && ev.target.closest('[data-applypilot-ui]'))) return;
    lastTouchAt = Date.now();
    for (const x of new Set([t, ev.target])) {
      if (!(x instanceof Element)) continue;
      const last = touches[touches.length - 1];
      if (last && last.el === x) last.ts = lastTouchAt; else touches.push({ el: x, ts: lastTouchAt });
    }
    if (touches.length > 400) touches.splice(0, 200);
  };
  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'keydown']) document.addEventListener(type, noteTouch, true);
  // when Prism last wrote to a field (a fill, an inserted essay, Undo): a touch before that says nothing about the value
  const appliedAt = new Map();
  const markApplied = id => { if (id != null) appliedAt.set(id, Date.now()); };
  // the wrapper that holds only this control (a styled radio's or checkbox's own row)
  function ownBox(ctrl) {
    let box = null, node = ctrl.parentElement;
    for (let i = 0; i < 3 && node && node !== document.body; i++, node = node.parentElement) {
      if (node.querySelectorAll('input:not([type=hidden]), select, textarea, [role="radio"], [role="checkbox"], [role="combobox"]').length > 1) break;
      box = node;
    }
    return box;
  }
  // the widget around a control: the largest ancestor (≤ 5 up) that holds no other field Prism scanned
  function widgetBox(el) {
    let box = null, node = el.parentElement;
    for (let i = 0; i < 5 && node && node !== document.body; i++, node = node.parentElement) {
      if (node.querySelectorAll('[data-ap-id]').length > 1 || node.querySelectorAll('input:not([type=hidden]), select, textarea').length > 3) break;
      box = node;
    }
    return box;
  }
  // Did you touch this field (the control, its label, its list, its own row) since Prism last wrote to it?
  function touchedByYou(entry) {
    if (!entry || !entry.el || !touches.length) return false;
    const { el } = entry;
    const since = appliedAt.get(entry.meta && entry.meta.id) || 0;
    const lbId = el.getAttribute && (el.getAttribute('aria-controls') || el.getAttribute('aria-owns'));
    const lb = lbId ? document.getElementById(lbId) : null;
    const parts = [el, ...(entry.radios || []), ...(entry.buttons || []), ...Array.from(el.labels || []), lb, widgetBox(el)].filter(Boolean);
    for (const r of entry.radios || []) { parts.push(...Array.from(r.labels || [])); const b = ownBox(r); if (b) parts.push(b); }
    let last = 0;
    for (const { el: t, ts } of touches) if (ts >= since && ts > last && (parts.some(x => x === t || x.contains(t)) || (t.contains && t.contains(el) && t.querySelectorAll('[data-ap-id]').length <= 1))) last = ts;
    return last;                                                  // when you last touched it (0: not since Prism wrote to it)
  }
  const youAreHere = () => Date.now() - lastTouchAt < 2500;      // a key or the mouse went down a moment ago
  // A change that is yours: you touched this field since Prism wrote to it, and you are at it right now — a key or the
  // mouse went down a moment ago, or this field is the last thing you touched (a list you opened and took your time over)
  const yourChange = entry => { const t = touchedByYou(entry); return !!t && (youAreHere() || t >= lastTouchAt); };

  function recordLearned(entry, el, opts = {}) {
    const { meta } = entry;
    if (!meta.label || M.isSensitive(meta)) return;
    if (meta.kind === 'file') return;
    let value = '', optionText = '';
    if (meta.kind === 'select') { optionText = el.selectedIndex > 0 || (el.selectedIndex === 0 && el.value) ? textOf(el.options[el.selectedIndex]) : ''; value = el.value; }
    else if (meta.kind === 'radio') { const rs = entry.radios || [el]; const r = rs.find(x => x.checked) || (el.checked ? el : null); if (r) { optionText = explicitLabel(r) || r.value; value = r.value; } }
    else if (meta.kind === 'checkbox') { value = isOn(el) ? 'yes' : 'no'; }
    else if (meta.kind === 'custom-select') { value = currentValueOf(el, 'custom-select'); }
    else if (meta.kind === 'buttons') { value = el.__apPicked || currentValueOf(el, 'buttons') || ''; optionText = value; }
    else if (meta.kind === 'contenteditable') { value = textOf(el); }
    else { value = el.value; }
    value = String(value || '').trim();
    if ((optionText || value).length > 300) {                  // long answers are essays: they go to the Brain, not the short-answer list
      const filledE = state.filledBy.get(meta.id);
      if (filledE != null && String(filledE).trim() === value) return;   // our own fill (autofill from memory, or an essay inserted from the popup)
      if (value.length > 300 && (meta.kind === 'textarea' || meta.kind === 'contenteditable' || meta.kind === 'text') && M.isEssayField(meta)) {
        const c = getContext();
        try { if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) chrome.runtime.sendMessage({ type: 'brain.remember', item: { type: 'essay', company: c.company, title: c.jobTitle, url: location.href, question: meta.question || meta.groupLabel || meta.label, text: value, mode: state.mode, source: 'you' } }, () => void chrome.runtime.lastError); } catch (err) { /* ignore */ }
      }
      return;
    }
    const filled = state.filledBy.get(meta.id);
    const how = state.filledKey.get(meta.id) || null;
    // You emptied a box we had filled: remember to leave it blank next time.
    const blank = !value && !optionText;
    if (blank && !(filled && how && (opts.snapshot || opts.trusted))) return;   // only a box YOU emptied (not our Undo / a site reset)
    if (!blank && filled != null && (filled === value || filled === optionText || valuesMatch(filled, optionText || value, meta))) return;   // our own fill, not yours
    const normLabel = U.normalizeLabel(meta.label);
    if (!normLabel) return;
    const e = { id: U.uid('l'), by: 'you', label: meta.label, normLabel, question: meta.question || meta.groupLabel || '', kind: meta.kind, value, optionText, blank,
      corrects: filled != null && how ? how.key || how.source || '' : '',          // the rule/default you overrode
      wasValue: filled != null ? String(filled).slice(0, 120) : '',
      options: (meta.options || []).slice(0, 25).map(o => o.text),
      ats: atsName(), url: location.href, host: location.hostname, mode: state.mode, ts: Date.now() };
    state.learned.set(normLabel, e);
    try { if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) chrome.runtime.sendMessage({ type: 'learn.save', entry: e }, () => void chrome.runtime.lastError); } catch (err) { /* ignore */ }
  }
  // When you move on (Save and Continue / Next / Submit), compare every field with what we filled: anything you changed —
  // including in custom dropdowns that never fire a change event — is learned as your answer for that question.
  function learnStepEdits() {
    if (!state.fields.size) return;
    for (const [id, entry] of state.fields) {
      try {
        const { el, meta } = entry;
        if (!el || !el.isConnected || meta.kind === 'file' || meta.groupType) continue;
        if (!touchedByYou(entry)) continue;                         // changed by the site (a resume parser), not by you
        if (!state.filledBy.has(id)) {
          // a question we couldn't answer that you answered yourself
          if (meta.kind === 'checkbox') continue;
          const cur = currentValueOf(el, meta.kind);
          const base = state.baseline.has(id) ? state.baseline.get(id) : meta.currentValue;
          if (cur && cur !== base) recordLearned(entry, el, { snapshot: true });
          continue;
        }
        recordLearned(entry, el, { snapshot: true });
      } catch (e) { /* ignore */ }
    }
  }
  function atsName() {
    const h = location.hostname + location.pathname;
    return /myworkday|workday/.test(h) ? 'workday' : /greenhouse/.test(h) ? 'greenhouse' : /lever\.co/.test(h) ? 'lever' : /ashbyhq/.test(h) ? 'ashby' : /smartrecruiters/.test(h) ? 'smartrecruiters' : /icims/.test(h) ? 'icims' : /tal\.net/.test(h) ? 'oleeo' : /taleo|oraclecloud/.test(h) ? 'oracle' : /successfactors/.test(h) ? 'successfactors' : /phenom|jobs\./.test(h) ? 'other' : 'other';
  }

  function startListening() {
    if (state.listening) return;
    state.listening = true;
    const handler = ev => {
      const el = ev.target;
      if (!(el instanceof Element) || !aliveRt()) return;
      if (el.closest('[data-applypilot-ui]')) return;
      if (state.applyingEl && (state.applyingEl === el || (state.applyingEl.contains && state.applyingEl.contains(el)) || (el.name && state.applyingEl.name === el.name && el.type === 'radio'))) return;   // our own fill (its change events are "trusted" when a click() caused them): not your answer
      if (state.undoing) return;                                 // our Undo putting your old values back
      const entry = entryFromControl(el);
      // yours only when you are at the keyboard or mouse right now and have touched this very field since Prism wrote to it
      if (entry && yourChange(entry)) recordLearned(entry, el, { trusted: true });
    };
    document.addEventListener('change', handler, true);
    document.addEventListener('click', ev => {                 // answers given by clicking Yes/No-style buttons
      if (!ev.isTrusted || !aliveRt()) return;
      const lab = ev.target && ev.target.closest && ev.target.closest('label');
      const b = (ev.target && ev.target.closest && ev.target.closest('button, [role="radio"], [role="button"]')) || (lab && lab.querySelector('[role="radio"]'));   // Google Forms: you click the choice's text
      if (!b) return;
      for (const [, entry] of state.fields) {
        if (entry.meta.kind === 'buttons' && entry.buttons && entry.buttons.includes(b)) { entry.el.__apPicked = btnText(b); recordLearned(entry, entry.el); break; }
      }
    }, true);
    let t = null;
    document.addEventListener('input', ev => {
      const el = ev.target;
      if (!(el instanceof Element) || !(el.isContentEditable || el.getAttribute('role') === 'combobox')) return;
      // our own typing is decided now, not 900 ms later (by then Prism is on another field, and what a site's parser left
      // in this one was read as your answer)
      if (state.applyingEl && (state.applyingEl === el || (state.applyingEl.contains && state.applyingEl.contains(el)))) return;
      if (!youAreHere()) return;                                 // text arriving with no key pressed: a script's, not yours
      clearTimeout(t); t = setTimeout(() => handler(ev), 900);
    }, true);
  }

  // ---------------------------------------------------------------- context
  // Boards named "US Internships Public Careers Site" etc. hide the employer: read it from the description instead.
  const GENERIC_EMPLOYER = /\b(careers?|jobs|internships?|early careers?|university|campus|public|site|recruiting|talent|board)\b/i;
  // A career site's name → the employer: "Northwind Bank Careers", "Careers at Northwind Bank", "Acme Jobs" (so letters
  // don't open "Dear Northwind Bank Careers Hiring Team"). '' when nothing but generic words is left.
  const CAREERS_SUFFIX = /\s*(?:[-–—|:·]\s*)?\b(?:careers?(?:\s+(?:site|portal|page|home|center|centre|hub))?|jobs?(?:\s+(?:site|portal|board|page))?|job\s+(?:opportunities|openings|details|search)|recruit(?:ing|ment)|talent(?:\s+(?:community|network|acquisition))?)\s*$/i;
  function employerName(s) {
    const t = String(s || '').replace(/^\s*(?:careers?|jobs)\s+(?:at|@|with)\s+/i, '').replace(CAREERS_SUFFIX, '').trim();
    return t && !GENERIC_EMPLOYER.test(t) ? t : '';
  }
  // The employer's name the way a letter says it: "Stripe, Inc." → "Stripe", "Goldman Sachs & Co. LLC" → "Goldman Sachs",
  // "NVIDIA Corporation" → "NVIDIA", "Careers at Northwind Bank" → "Northwind Bank" ("The Walt Disney Company" stays).
  const LEGAL_SUFFIX = /,?\s+(?:inc\.?|incorporated|llc|l\.l\.c\.?|ltd\.?|limited|plc|corp\.?|corporation|l\.p\.?|lp|llp|gmbh|ag|s\.a\.?|n\.a\.?|co\.|&\s*co\.?|and\s+co\.?)$/i;
  function cleanCompany(s) {
    let t = String(s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:careers?|jobs)\s+(?:at|@|with)\s+/i, '');
    const e = t.replace(CAREERS_SUFFIX, '').trim(); if (e) t = e;
    for (let i = 0; i < 3; i++) { const x = t.replace(LEGAL_SUFFIX, '').trim(); if (!x || x === t || /^the\s+\S+$/i.test(x)) break; t = x; }
    return t.replace(/[\s,;:|·–—-]+$/, '').trim();
  }
  // job boards, ATS names and page furniture are never the employer
  const NOT_EMPLOYER = /^(greenhouse|lever|workday|ashby|smartrecruiters|icims|workable|jobvite|taleo|oracle( cloud)?|successfactors|eightfold|avature|phenom|linkedin|indeed|handshake|simplify|bamboohr|rippling|breezy|recruitee|teamtailor|personio|pinpoint|dover|wellfound|glassdoor|ziprecruiter|careers?|jobs?|home|logo|company logo|career site|apply|apply now|job board|job details|job description|we|us|our|you|your|the|this|that|they|our team|the team|the company|the firm|the role|the job|the position|this role|this position|the opportunity|equal opportunity|eoe|team|summer|internship|interns?|program|benefits|compensation|application|applicants?|candidates?|students?|overview|description|responsibilities|qualifications)$/i;
  const notEmployer = n => NOT_EMPLOYER.test(n) || /^(this|our|your|their|my|his|her|its)\b/i.test(n) || /^the\s+(role|job|position|team|program|programme|internship|opportunity|company|firm|candidate|department|group|business|division|desk|office|bank|fund|world|future|work)$/i.test(n);
  const JOB_BOARD_HOST = /(^|\.)(linkedin\.com|indeed\.com|glassdoor\.com|joinhandshake\.com|handshake\.com|ziprecruiter\.com|wellfound\.com|simplify\.jobs|google\.com|monster\.com|dice\.com|builtin\w*\.com|ycombinator\.com|workatastartup\.com)$/i;
  const SHARED_ATS_HOST = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|jobvite\.com|rippling\.com)$/i;
  // The employer's slug in an ATS address: job-boards.greenhouse.io/stripe, jobs.lever.co/palantir, jobs.ashbyhq.com/openai,
  // nvidia.wd5.myworkdayjobs.com, careers-acme.icims.com …
  function atsSlug() {
    const h = location.hostname.toLowerCase(), p = location.pathname.split('/').filter(Boolean); let m;
    if (/(^|\.)greenhouse\.io$/.test(h)) return new URLSearchParams(location.search).get('for') || (p[0] && p[0] !== 'embed' ? p[0] : '');
    if (/(^|\.)(lever\.co|workable\.com|smartrecruiters\.com)$/.test(h) || /^(jobs\.ashbyhq\.com|jobs\.jobvite\.com|ats\.rippling\.com)$/.test(h)) return p[0] && !/^(j|jobs|apply|embed)$/i.test(p[0]) ? decodeURIComponent(p[0]) : '';
    if ((m = h.match(/^([a-z0-9-]+)\.(?:wd\d+\.)?myworkdayjobs\.com$/))) return m[1];
    if (/(^|\.)myworkdaysite\.com$/.test(h) && p[0] === 'recruiting' && p[1]) return p[1];
    if ((m = h.match(/^([a-z0-9-]+)\.(?:breezy\.hr|recruitee\.com|teamtailor\.com|bamboohr\.com|pinpointhq\.com|avature\.net|eightfold\.ai|taleo\.net|icims\.com|applytojob\.com|jobs\.personio\.(?:de|com)|ashbyhq\.com)$/))) return m[1].replace(/^(?:us|uk|global|external|campus)?-?(?:careers?|jobs?)-|-(?:careers?|jobs?)$/g, '');
    return '';
  }
  const slugKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const capWords = s => String(s || '').replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  // a Workday career site's own name, which often is the employer's ("NVIDIAExternalCareerSite", "Evercore_Careers", "WellsFargoJobs")
  function workdaySite() {
    if (!/(^|\.)(myworkdayjobs|myworkdaysite)\.com$/i.test(location.hostname)) return '';
    const p = location.pathname.split('/').filter(Boolean).filter(x => !/^[a-z]{2}-[A-Z]{2}$/.test(x));
    const site = p[0] === 'recruiting' ? p[2] : p[0];
    return String(site || '').replace(/[_-]+/g, '').replace(/(?:external|internal|global|us|usa)?(?:careers?|careersite|jobs?|site|portal|opportunities|search)+$/i, '').replace(/^(?:external|careers?)/i, '');
  }
  // the slug written the way the page writes the name: "openai" → "OpenAI", "janestreet" → "Jane Street", "LinkedIn3" → "LinkedIn"
  function casedFromPage(slug, description) {
    const keys = [...new Set([].concat(slug).flatMap(x => [slugKey(x), slugKey(x).replace(/\d+$/, '')]))].filter(k => k.length >= 3);
    if (!keys.length) return '';
    const meta = n => { const m = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`); return (m && m.content) || ''; };
    const heads = Array.from(document.querySelectorAll('h1,h2,header img[alt],img[class*="logo" i][alt]')).slice(0, 8).map(e => e.getAttribute('alt') || textOf(e));
    const text = [document.title, meta('og:title'), meta('og:site_name'), ...heads, String(description || '').slice(0, 20000)].join('\n');
    for (const k of keys) {
      const re = new RegExp('(?<![A-Za-z0-9])' + k.split('').map(ch => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join("[ .&'’-]?") + '(?![A-Za-z0-9])', 'gi');
      const seen = new Map();
      for (const m of text.matchAll(re)) { const v = m[0].trim(); seen.set(v, (seen.get(v) || 0) + 1); }
      if (!seen.size) continue;
      const best = [...seen.entries()].sort((a, b) => (/[A-Z]/.test(b[0]) - /[A-Z]/.test(a[0])) || b[1] - a[1])[0][0];
      const n = cleanCompany(/[A-Z]/.test(best) ? best : capWords(U.humanize(best)));
      if (n && !notEmployer(n)) return n;
    }
    return '';
  }
  // The ATS says it plainly: Greenhouse "Job Application for <role> at Stripe", Lever "Stripe - <role>"; on any ATS the
  // part of the page title that is the board's own slug ("Ramp" on jobs.ashbyhq.com/ramp), else the slug as the page writes it.
  function atsCompany(description) {
    const h = location.hostname.toLowerCase(), slug = atsSlug();
    const t = document.title.replace(/^\(\d+\+?\)\s*/, '').trim(); let m;
    if (slug) {
      const sk = slugKey(slug), sk2 = sk.replace(/\d+$/, '');
      const parts = t.split(/\s+[-|–—·@]\s+|\s+at\s+|\s+@\s+/i).map(x => cleanCompany(x)).filter(Boolean);
      const hit = parts.find(x => { const k = slugKey(x); return k.length >= 3 && [sk, sk2].some(s => s.length >= 3 && (k === s || (s.length >= 4 && k.startsWith(s)) || (k.length >= Math.max(4, s.length * 0.7) && s.startsWith(k)))); });
      if (hit && !notEmployer(hit)) return hit;
    }
    if (/(^|\.)greenhouse\.io$/.test(h) && (m = t.match(/^.*\s+at\s+(.+?)\s*$/i)) && !notEmployer(cleanCompany(m[1]))) return cleanCompany(m[1]);
    if (/(^|\.)lever\.co$/.test(h) && (m = t.match(/^(.+?)\s+[-–—]\s+.+$/)) && !notEmployer(cleanCompany(m[1]))) return cleanCompany(m[1]);
    const slugs = [slug, workdaySite()].filter(Boolean);
    return slugs.length ? casedFromPage(slugs, description) : '';
  }
  // the posting's own data: JSON-LD JobPosting.hiringOrganization (Greenhouse, Lever, Workday and most career sites publish
  // it for search engines), then microdata
  // A posting's legal entity often adds a country or region: "CrowdStrike UK Limited", "Jane Street Europe", "Acme
  // (India) Private Limited". When the site's own address names the brand (crowdstrike.wd5.myworkdayjobs.com), the
  // employer is the brand: "CrowdStrike". Only then: "Air Canada" and "Bank of America" are names, not a brand and a place.
  const REGION_TAIL = /^(?:uk|u\.k\.|gb|great britain|britain|england|scotland|us|u\.s\.|usa|u\.s\.a\.|america|americas|north america|latin america|emea|apac|asia|asia pacific|europe|european|eu|international|global|worldwide|ireland|india|canada|germany|deutschland|france|netherlands|singapore|australia|japan|hong kong|switzerland|israel|poland|romania|spain|italy|brazil|mexico|china|korea|sweden|denmark|norway|finland|belgium|austria|portugal|czech republic|hungary|ukraine|philippines|malaysia|indonesia|vietnam|thailand|taiwan|africa|south africa|nigeria|kenya|ghana|egypt|uae|dubai|saudi arabia|qatar|new zealand|luxembourg)(?: private| pvt\.?)?$/i;
  function brandOf(name) {
    const n = String(name || '').trim();
    const keys = [atsSlug(), workdaySite()].map(x => slugKey(x).replace(/\d+$/, '')).filter(k => k.length >= 4);
    if (!n || !keys.length) return n;
    const words = n.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const head = words.slice(0, i).join(' ').replace(/[,\s]+$/, ''), tail = words.slice(i).join(' ').replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();
      if (keys.includes(slugKey(head)) && REGION_TAIL.test(tail)) return head;
    }
    return n;
  }
  function structuredCompany() {
    try {
      for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
        let d; try { d = JSON.parse(sc.textContent); } catch (e) { continue; }
        const list = Array.isArray(d) ? d : (d && d['@graph']) || [d];
        for (const x of list) {
          if (!x || !/JobPosting/i.test(String(x['@type'] || ''))) continue;
          const o = Array.isArray(x.hiringOrganization) ? x.hiringOrganization[0] : x.hiringOrganization;
          const n = brandOf(cleanCompany(o && (typeof o === 'string' ? o : o.name || o.legalName)));
          if (n && !notEmployer(n) && !GENERIC_EMPLOYER.test(n)) return n;
        }
      }
      const md = document.querySelector('[itemprop="hiringOrganization"] [itemprop="name"], [itemprop="hiringOrganization"][content]');
      const mv = cleanCompany(md && (md.getAttribute('content') || textOf(md)));
      if (mv && !notEmployer(mv)) return mv;
    } catch (e) { /* ignore */ }
    return '';
  }
  // the career site's own name (og:site_name "Northwind Bank Careers" → "Northwind Bank"), never an ATS's or a board's
  function siteNameCompany() {
    const m = document.querySelector('meta[property="og:site_name"], meta[name="application-name"]');
    const v = String((m && m.content) || '').trim();
    if (!v || /greenhouse|lever|workday|ashby|smartrecruiters|icims|workable|jobvite|taleo|linkedin|indeed|handshake|glassdoor|google/i.test(v)) return '';
    const n = cleanCompany(GENERIC_EMPLOYER.test(v) ? employerName(v) : v);
    return n && !notEmployer(n) && !GENERIC_EMPLOYER.test(n) ? n : '';
  }
  // the employer's logo in the page header: alt="Stripe logo", alt="Northwind Bank"
  function logoCompany() {
    const imgs = Array.from(document.querySelectorAll('header img[alt], [class*="logo" i] img[alt], img[class*="logo" i][alt], img[id*="logo" i][alt], [data-automation-id*="logo" i] img[alt], a[class*="logo" i][aria-label]')).slice(0, 8);
    for (const im of imgs) {
      if (im.closest('[data-applypilot-ui]') || !isVisible(im)) continue;
      const a = String(im.getAttribute('alt') || im.getAttribute('aria-label') || '').replace(/\s*(?:company\s+)?logo\s*$/i, '').replace(/^logo\s*(?:of\s*)?/i, '').replace(/\s*[-–|]?\s*(?:home(?: ?page)?|go to (?:the )?home(?: ?page)?|careers? (?:home|site|page))\s*$/i, '').trim();
      const n = cleanCompany(GENERIC_EMPLOYER.test(a) ? employerName(a) : a);
      if (n && n.length <= 60 && n.split(/\s+/).length <= 6 && /[A-Za-z]/.test(n) && !notEmployer(n) && !/powered by|greenhouse|workday|lever|ashby|icims|smartrecruiters/i.test(n)) return n;
    }
    return '';
  }
  // how a posting names its employer: "About Stripe", "At Stripe, we…", "Stripe is an equal opportunity employer",
  // "Stripe is a leading…", "Join Stripe", "Life at Stripe" — the name said most often wins
  function descriptionCompany(description) {
    const t = String(description || '').slice(0, 15000);
    if (!t) return '';
    const NAME = "((?:[A-Z][\\w&.'’-]*|[A-Z]{2,})(?:[ \\t]+(?:[A-Z][\\w&.'’-]*|of|&|and|de))*)";
    const pats = [
      new RegExp('(?:^|\\n)\\s*About\\s+' + NAME + '\\s*(?:\\n|:)', 'g'),
      new RegExp('\\bAt\\s+' + NAME + ',?\\s+(?:we|our|you|it)\\b', 'g'),
      new RegExp(NAME + '\\s+is\\s+(?:proud to be\\s+)?an?\\s+(?:equal|affirmative)', 'g'),
      new RegExp(NAME + '\\s+(?:is|are)\\s+(?:a|an|the)\\s+(?:leading|global|premier|world|top|independent|fast|growing|financial|technology|investment|diversified|multinational|privately|publicly|quantitative|proprietary|boutique|research)', 'g'),
      new RegExp('\\b(?:Join|Why|Life at|Working at|Careers at|Interns at)\\s+' + NAME + '\\s*[?!.,]', 'g')
    ];
    const seen = new Map();
    for (const re of pats) for (const m of t.matchAll(re)) {
      const words = m[1].split(/\s+/); if (words.length > 5) continue;
      const c = cleanCompany(m[1].replace(/\s+(of|and|&|de)$/i, ''));
      if (c && c.length >= 2 && !notEmployer(c) && !GENERIC_EMPLOYER.test(c)) seen.set(c, (seen.get(c) || 0) + 1);
    }
    if (seen.size) return [...seen.entries()].sort((a, b) => b[1] - a[1])[0][0];
    // weakest: "… interning at Kestrel Robotics", "join Sony Interactive Entertainment", "with Contoso" near the top
    const weak = new Map();
    // (only after words about the job — "Autofill with Resume", "Continue with Google" are buttons, not employers)
    for (const m of t.slice(0, 3000).matchAll(/\b(?:(?:[Ii]ntern(?:ing|ship)?s?|[Ww]ork(?:ing)?|[Cc]areers?|[Tt]eams?|[Rr]ole|[Pp]osition|[Oo]pportunit(?:y|ies)|[Ss]ummer|[Jj]obs?|[Ee]mployment|[Pp]rogram(?:me)?|[Aa]nalysts?|[Ee]ngineers?)\s+(?:at|with)|[Jj]oin)\s+((?:[A-Z][\w&.'’-]*)(?:[ \t]+(?:[A-Z][\w&.'’-]*|of|&|and)){0,4})/g)) {
      const c = cleanCompany(m[1].replace(/\s+(of|and|&)$/i, ''));
      if (!c || c.length < 2 || notEmployer(c) || GENERIC_EMPLOYER.test(c) || isPlace(c) || /^(the|a|an|us|resume|cv|google|apple|facebook|microsoft|github|email|linkedin|indeed)$/i.test(c) || /\b(university|college|school|institute|academy)\b/i.test(c) || /^(python|java|javascript|typescript|sql|excel|react|aws|git|c\+\+|c#|go|rust|matlab|tableau|powerpoint|word|linkedin|google docs|microsoft office|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(c)) continue;
      weak.set(c, (weak.get(c) || 0) + 1);
    }
    return weak.size ? [...weak.entries()].sort((a, b) => b[1] - a[1])[0][0] : '';
  }
  // Remembered for this site (or this company's board) in this tab, so an application's later steps — which carry no
  // posting data — keep the name; never on job boards, where every posting is a different employer.
  function companyScope() {
    const h = location.hostname.toLowerCase();
    if (JOB_BOARD_HOST.test(h)) return '';
    return SHARED_ATS_HOST.test(h) ? h + '/' + slugKey(atsSlug()) : h;
  }
  let lastKept = '';
  function rememberCompany(name) {
    try {
      const sc = companyScope(); if (window !== window.top || !name || !sc) return;
      const k = sc + '|' + name + '|' + Math.floor(Date.now() / 600e3);           // at most one write per name every 10 minutes
      if (k === lastKept) return; lastKept = k;
      sessionStorage.setItem('ap-company', JSON.stringify({ sc, name, ts: Date.now() }));
    } catch (e) { /* ignore */ }
  }
  function rememberedCompany() { try { const sc = companyScope(), r = JSON.parse(sessionStorage.getItem('ap-company') || 'null'); return r && sc && r.sc === sc && Date.now() - r.ts < 6 * 3600e3 ? r.name : ''; } catch (e) { return ''; } }
  // Names you corrected on the card ("Ghr" → "Bank of America"): for that site or company board, kept across visits;
  // on a job board only for that posting. The background keeps them (content scripts have no access to Prism's storage):
  // the name for this page's scope is asked for when the page loads, when the scope changes (a job board's next
  // posting) and when you come back to the tab (you may have corrected it in another one).
  const companyFixes = new Map();                                     // scope → the name you set ('' for none)
  function askFix(sc, again) {
    if (!sc || (companyFixes.has(sc) && !again) || !aliveRt()) return;
    if (!companyFixes.has(sc)) companyFixes.set(sc, '');
    try { chrome.runtime.sendMessage({ type: 'company.get', scope: sc }, r => { void chrome.runtime.lastError; if (r && r.ok && typeof r.result === 'string') companyFixes.set(sc, r.result); }); } catch (e) { /* the extension was reloaded */ }
  }
  const fixScope = () => companyScope() || (location.hostname.toLowerCase() + location.pathname.replace(/\/+$/, '') + ((q => { const id = ['currentJobId', 'jk', 'jobId', 'job', 'gh_jid'].map(k => q.get(k)).find(Boolean); return id ? '?' + id : ''; })(new URLSearchParams(location.search))));
  function fixedCompany() { const sc = fixScope(); askFix(sc); return companyFixes.get(sc) || ''; }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && companyFixes.size) try { askFix(fixScope(), true); } catch (e) { /* ignore */ } });
  async function setCompany(name) {
    const n = cleanCompany(name), sc = fixScope();
    const r = await new Promise(res => { try { chrome.runtime.sendMessage({ type: 'company.set', scope: sc, name: n }, x => { void chrome.runtime.lastError; res(x); }); } catch (e) { res(null); } });
    if (r && r.ok) companyFixes.set(sc, n);
    if (n) rememberCompany(n); else { try { sessionStorage.removeItem('ap-company'); } catch (e) { /* ignore */ } }
    return n;
  }
  // The employer. Strongest evidence first: a name you corrected, the job board's company line, the posting's structured
  // data, the ATS, the career site's name; then (application steps) the name seen earlier in this tab, the header logo,
  // the page title, the description; last the ATS slug and the site's domain.
  function guessCompany(description) {
    const fixed = fixedCompany(); if (fixed) return fixed;
    const strong = (() => {
      const cEl = document.querySelector(COMPANY_SEL);
      if (cEl && textOf(cEl)) { const n = cleanCompany(textOf(cEl).replace(/\s+·.*$/, '')); if (n && !notEmployer(n)) return n; }
      return structuredCompany() || atsCompany(description) || siteNameCompany();
    })();
    if (strong) { rememberCompany(strong); return strong; }
    const kept = rememberedCompany(); if (kept) return kept;
    const logo = logoCompany(); if (logo) return logo;
    // on an ATS the address only carries a slug ("ghr", "wehrtyou"): the description's own words come first
    const slug = atsSlug(), c = slug ? '' : guessCompanyRaw();
    if (c && !GENERIC_EMPLOYER.test(c) && !notEmployer(cleanCompany(c))) return cleanCompany(c);
    const named = c ? employerName(c) : ''; if (named && !notEmployer(cleanCompany(named))) return cleanCompany(named);
    const said = descriptionCompany(description || (document.body && document.body.innerText)); if (said) return said;
    if (slug && slugKey(slug).replace(/\d+$/, '').length >= 4) return capWords(cleanCompany(U.humanize(slug.replace(/\d+$/, ''))));
    return domainName();
  }
  // last resort: the site's own domain (careers.northwind.com → Northwind), never a job board's
  function domainName() {
    const labels = location.hostname.toLowerCase().split('.');
    if (labels.length < 2) return '';
    let core = labels.slice(0, -1);
    if (core.length > 1 && labels[labels.length - 1].length === 2 && /^(co|com|org|net|ac|gov|edu)$/.test(core[core.length - 1])) core = core.slice(0, -1);   // acme.co.uk
    const name = core[core.length - 1] || '';
    if (!name || /^(myworkdayjobs|myworkdaysite|myworkday|workday|greenhouse|lever|ashbyhq|smartrecruiters|icims|workable|jobvite|taleo|oraclecloud|successfactors|eightfold|avature|phenompeople|google|linkedin|indeed|handshake|joinhandshake|simplify|wellfound|ycombinator|breezy|recruitee|teamtailor|pinpointhq|rippling|bamboohr|paylocity|ultipro|dayforcehcm|applytojob|jazz|jazzhr|gem|tal|symplicity|localhost)$/.test(name)) return '';
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  const PLACE = /^(remote|hybrid|on-?site|in[- ]office|united states|usa|us|u\.s\.|north america|americas|emea|apac|europe|uk|united kingdom|canada|india|new york( city)?|nyc|boston|cambridge|chicago|san francisco|sf|bay area|seattle|austin|dallas|houston|los angeles|la|atlanta|miami|denver|philadelphia|washington( dc| d\.c\.)?|charlotte|minneapolis|salt lake city|palo alto|menlo park|mountain view|sunnyvale|san jose|san diego|pittsburgh|baltimore|richmond|nashville|toronto|london|hong kong|singapore|tokyo|paris|frankfurt|zurich|dublin|sydney|[a-z .'-]+,\s*[a-z]{2}(,\s*(usa|us|united states))?|multiple locations|various locations)$/i;
  const isPlace = s => PLACE.test(String(s || '').trim());
  function guessCompanyRaw() {
    const h = location.hostname, p = location.pathname.split('/').filter(Boolean);
    // a Google Form is nobody's employer ("Google Docs" / "docs"): the form's own text names the company
    if (/^docs\.google\.com$/i.test(h)) return '';
    const meta = document.querySelector('meta[property="og:site_name"]');
    if (meta && meta.content && !/greenhouse|lever|workday|ashby|smartrecruiters|icims|workable|jobvite|taleo|linkedin|indeed/i.test(meta.content)) return meta.content.trim();
    let m;
    if ((m = h.match(/^([a-z0-9-]+)\.(wd\d+\.)?myworkdayjobs\.com$/i))) return U.humanize(m[1]);
    if (/greenhouse\.io$/i.test(h)) { const t = document.title.match(/\bat\s+(.+?)\s*$/); if (t) return t[1]; if (p[0]) return U.humanize(p[0] === 'embed' ? '' : p[0]); }
    if (/lever\.co$/i.test(h) && p[0]) { const t = document.title.match(/^(.+?)\s+[-–]\s+/); if (t) return t[1].trim(); const w = U.humanize(p[0]); return w.charAt(0).toUpperCase() + w.slice(1); }
    if ((m = h.match(/^([a-z0-9-]+)\.ashbyhq\.com$/i)) || (/ashbyhq\.com$/i.test(h) && p[0])) return U.humanize(m ? m[1] : p[0]);
    if (/workable\.com$/i.test(h) && p[0]) return U.humanize(p[0]);
    if (/smartrecruiters\.com$/i.test(h) && p[0]) return decodeURIComponent(p[0]).replace(/\d+$/, '').replace(/[-_]+/g, ' ').trim();   // "LinkedIn3" → LinkedIn
    if ((m = h.match(/^([a-z0-9-]+)\.(icims|tal|avature|eightfold)\./i))) return U.humanize(m[1]);
    const parts = document.title.replace(/^\(\d+\+?\)\s*/, '').split(/\s+[-|–—·@]\s+|\s+at\s+/).map(x => x.trim()).filter(Boolean);   // "(3) …": an unread-count prefix
    // "Role | Northwind Capital | LinkedIn": on a job board the employer is the part before the board's name
    if (parts.length > 2 && /^(linkedin|indeed(\.com)?|glassdoor|handshake|wellfound|ziprecruiter|built ?in( [a-z]+)?|monster|dice|simplyhired|y ?combinator|work at a startup)$/i.test(parts[parts.length - 1])) return parts[parts.length - 2];
    // "Role - Northwind Bank - Careers": the site name is the part before the generic last one (never a piece of the role)
    if (parts.length > 2 && /^(careers?|jobs?|apply|application|job details|careers? (site|portal|home))$/i.test(parts[parts.length - 1])) {
      const prev = parts[parts.length - 2], h1 = (textOf(document.querySelector('h1')) || '').toLowerCase();
      if (!(h1 && h1.includes(prev.toLowerCase())) && !/^(summer|fall|winter|spring|autumn)\b|\b20\d\d\b|\b(intern(ship)?|analyst|engineer|associate|developer|program|apply|application)\b/i.test(prev)) return prev;
    }
    // otherwise the last part — or the first ("Palantir Technologies - Deployment Strategist, Internship", "Northgate Bank -
    // Career Section - Summer Analyst Intern 2027 - Application") — that is neither the role, a place, nor page furniture
    if (parts.length > 1) {
      const ROLEISH = /\b(intern(ship)?s?|engineer(ing)?|analyst|associate|developer|program(me)?|manager|scientist|designer|specialist|coordinator|assistant|strategist|researcher|trader|consultant|fellow(ship)?|apprentice(ship)?|co-?op|registration|application|20\d\d)\b/i;
      // only the ends: the middle parts qualify the role ("… - Undergraduate - …", "… - Summer 2027 - …")
      for (const x of [parts[parts.length - 1], parts[0]]) {
        if (isPlace(x) || ROLEISH.test(x)) continue;
        if (GENERIC_EMPLOYER.test(x)) { const e = employerName(x); if (e && !ROLEISH.test(e) && !notEmployer(cleanCompany(e))) return x; continue; }   // "Acme Robotics Careers"
        if (!notEmployer(cleanCompany(x))) return x;
      }
    }
    return '';                                        // the domain itself is the last resort (domainName: "Acme", not "acme")
  }

  // The posting text on job boards (LinkedIn, Indeed, Greenhouse, Lever, Ashby, Workday, Handshake...) or the page's main content.
  const JD_SEL = ['.jobs-description__content', '.jobs-description-content__text', '#job-details', '.jobs-box__html-content', '#jobDescriptionText', '.jobsearch-JobComponent-description',
    '.job__description', '#content .job-post-content', '[data-qa="job-description"]', '.posting-page .section-wrapper.page-full-width', '.posting-page', '.ashby-job-posting-description', '[class*="_descriptionText"]',
    '[data-automation-id="jobPostingDescription"]', '[data-hook="job-description"]', '[class*="job-description"]', '[class*="jobDescription"]', '[id*="job-description"]', '[id*="jobDescription"]',
    '[class*="posting-description"]', '[class*="description__text"]', '[class*="JobDescription"]', 'article', 'main', '[role="main"]'];
  function jobDescriptionText() {
    for (const sel of JD_SEL) {
      let nodes = [];
      try { nodes = Array.from(document.querySelectorAll(sel)); } catch (e) { nodes = []; }
      const texts = nodes.filter(n => !n.closest('[data-applypilot-ui]')).map(n => (n.innerText || n.textContent || '').trim()).filter(t => t.length > 300);
      if (texts.length) return texts.sort((a, b) => b.length - a.length)[0];
    }
    return textOf(document.body);
  }

  const TITLE_SEL = '.job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title, .top-card-layout__title, [data-testid="jobsearch-JobInfoHeader-title"], .jobsearch-JobInfoHeader-title, [data-automation-id="jobPostingHeader"], .posting-headline h2, .job__title h1';
  const COMPANY_SEL = '.job-details-jobs-unified-top-card__company-name, .jobs-unified-top-card__company-name, .topcard__org-name-link, [data-testid="inlineHeader-companyName"], [data-company-name="true"], .jobsearch-CompanyInfoContainer a';
  const STEP_TITLE = /^(?:my information|my experience|application questions|voluntary disclosures|self[- ]identify|review|start your application|create account|sign in|apply manually|autofill with resume|personal information|contact information|questions|documents|submit|job application|apply now)$/i;
  let lastTitleKept = '';
  function rememberTitle(t) {
    try {
      const sc = companyScope(); if (window !== window.top || !t || !sc) return;
      const k = sc + '|' + t + '|' + Math.floor(Date.now() / 600e3);
      if (k === lastTitleKept) return; lastTitleKept = k;
      sessionStorage.setItem('ap-title', JSON.stringify({ sc, t, ts: Date.now() }));
    } catch (e) { /* ignore */ }
  }
  function rememberedTitle() { try { const sc = companyScope(), r = JSON.parse(sessionStorage.getItem('ap-title') || 'null'); return r && sc && r.sc === sc && Date.now() - r.ts < 6 * 3600e3 ? r.t : ''; } catch (e) { return ''; } }
  function getContext() {
    // first VISIBLE title that isn't a browser banner (SmartRecruiters' hidden "Internet Explorer 11 is no longer supported" h1)
    // …nor a cookie or privacy banner: CrowdStrike's Workday puts "The CrowdStrike Careers portal uses cookies…" in an h1,
    // and on an application step (no posting header) the card showed it as the job title
    const JUNK = /internet explorer|browser (is )?(not|no longer) supported|unsupported browser|enable javascript|cookies? (are )?(disabled|required)|^(apply|application|careers?)$|\b(?:uses?|using) cookies\b|\bcookie (?:policy|preferences|settings|notice|consent|banner)\b|\bwe value your privacy\b|\bprivacy (?:preferences?|choices|settings|cent(?:er|re))\b|\bmanage (?:cookies|consent)\b|\baccept (?:all )?cookies\b/i;
    const pickT = sel => Array.from(document.querySelectorAll(sel)).find(e => isVisible(e) && textOf(e) && textOf(e).length <= 160 && !JUNK.test(textOf(e)));
    const strongT = pickT(TITLE_SEL);
    const h1 = strongT || pickT('h1') || pickT('h2');
    const og = document.querySelector('meta[property="og:title"]');
    let description = jobDescriptionText();
    let company = guessCompany(description);
    let jobTitle = (h1 && textOf(h1)) || (og && !JUNK.test(og.content) && og.content) || document.title.split(/[-|–—]/)[0].trim();
    if (company && jobTitle && company.toLowerCase() === jobTitle.toLowerCase()) {        // title-derived guess picked the role, not the employer
      const parts = document.title.split(/\s+[-|–—·]\s+|\s+at\s+|\s+@\s+/).map(x => x.trim()).filter(Boolean);
      company = cleanCompany(parts.find(x => x.toLowerCase() !== jobTitle.toLowerCase() && !/^(apply|job|careers?|jobs|application)$/i.test(x) && !isPlace(x) && !notEmployer(cleanCompany(x))) || domainName() || '');
    }
    if (company && jobTitle.toLowerCase().startsWith(company.toLowerCase() + ' ')) jobTitle = jobTitle.slice(company.length).replace(/^\s*[-–—|:]\s*/, '').trim() || jobTitle;
    company = fixedCompany() || cleanCompany(company);
    jobTitle = U.cleanRole(jobTitle);
    // an application's later steps ("My Information", "Application Questions") carry no posting header: the title seen on
    // the posting in this tab is kept, as the employer's name is
    if (strongT && jobTitle) rememberTitle(jobTitle);
    else if (STEP_TITLE.test(String(jobTitle || '').trim()) || /\/apply(\/|$)/i.test(location.pathname)) { const kept = rememberedTitle(); if (kept) jobTitle = kept; }
    return {
      url: location.href,
      title: document.title,
      company,
      jobTitle,
      location: jobLocation(),
      country: jobCountry(),
      description: description.slice(0, 12000)
    };
  }
  // The posting's office city (JSON-LD JobPosting first, then the ATS's own location element) — for "which city will
  // you work from?" questions on in-person roles.
  function postingAddress() {                         // the JSON-LD JobPosting's (first) address, or null
    for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) {
      let d; try { d = JSON.parse(sc.textContent); } catch (e) { continue; }
      const list = Array.isArray(d) ? d : (d && d['@graph']) || [d];
      for (const x of list) {
        if (!x || !/JobPosting/i.test(String(x['@type'] || ''))) continue;
        const jl = Array.isArray(x.jobLocation) ? x.jobLocation[0] : x.jobLocation;
        const a = jl && (jl.address || jl);
        if (a && typeof a === 'object') return a;
      }
    }
    return null;
  }
  // …and its country when the posting says it ("GB", "United Kingdom"): "are you legally authorized to work?" on a
  // London posting asks about the United Kingdom, and your saved answers are about the United States
  function jobCountry() {
    try { const a = postingAddress(), c = a && a.addressCountry; const name = c && typeof c === 'object' ? (c.name || c.identifier || '') : c; return name ? String(name).trim().slice(0, 60) : ''; } catch (e) { return ''; }
  }
  function jobLocation() {
    try {
      const a = postingAddress();
      if (a) { const parts = [a.addressLocality, a.addressRegion].filter(x => x && typeof x === 'string'); if (parts.length) return parts.join(', ').slice(0, 80); }
      const el = document.querySelector('.posting-categories .location, .posting-category.location, .job__location, .location.body, [data-automation-id="locations"] dd, [data-automation-id="locations"], .job-location, [class*="job-location" i], [class*="posting-location" i], [data-qa="job-location"]');
      const t = el ? textOf(el).replace(/^locations?:?\s*/i, '').trim() : '';
      return t && t.length <= 80 ? t : '';
    } catch (e) { return ''; }
  }

  // ---------------------------------------------------------------- orchestration
  // ---------------------------------------------------------------- refresh logic: does the field already hold what we'd put there?
  // the same month and year written another way: "05-01-2029", "05/2029", "2029-05" are all May 2029
  function sameDate(cur, want) {
    const w = dateBits(want); if (!w) return false;
    const c = dateBits(cur); if (c) return c.y === w.y && c.m === w.m;
    const t = String(cur).trim(); let r;
    if ((r = t.match(/^(\d{1,2})[-.\/](\d{1,2})[-.\/](\d{4})$/))) return +r[3] === w.y && (+r[1] === w.m || +r[2] === w.m);
    if ((r = t.match(/^(\d{4})[-.\/](\d{1,2})(?:[-.\/]\d{1,2})?$/))) return +r[1] === w.y && +r[2] === w.m;
    if ((r = t.match(/^(\d{1,2})[-.\/](\d{4})$/))) return +r[2] === w.y && +r[1] === w.m;
    return false;
  }
  // the same place written another way: "Cambridge, MA, USA" is Cambridge, Massachusetts, United States
  function samePlace(cur, want) {
    const parts = x => expandPlace(String(x)).toLowerCase().split(/\s*,\s*/).map(z => z.trim()).filter(Boolean);
    const a = parts(cur), b = parts(want);
    if (!a.length || !b.length || a[0] !== b[0]) return false;
    if (a.length === 1 || b.length === 1) return true;
    return a.slice(1).some(x => b.slice(1).includes(x));
  }
  const PLACE_KEYS = new Set(['location', 'city', 'preferredLocation', 'schoolLocation', 'currentLocation']);
  function valuesMatch(cur, value, meta) {
    cur = String(cur || '').trim();
    if (!cur) return false;
    for (const c of (Array.isArray(value) ? value : [value])) {
      if (c == null || /^__/.test(String(c))) continue;
      if (dateBits(String(c)) && /\d{4}/.test(cur) && sameDate(cur, String(c))) return true;
      if (meta && PLACE_KEYS.has(meta.fillKey) && /,/.test(String(c)) && samePlace(cur, String(c))) return true;
    }
    const kindOfChoice = meta && (meta.kind === 'select' || meta.kind === 'radio' || meta.kind === 'buttons' || meta.kind === 'custom-select' || (meta.el && isPromptInput(meta.el)));
    if (meta && meta.fillKey && semanticKind(meta.fillKey) && (kindOfChoice || meta.kind === 'text')) {
      const p = state.fillProfile || state.lastProfile || {};
      // "Other" chosen with your school in its "please specify" box (an earlier fill did that): already right
      if (kindOfChoice && OTHER_OPT_RE.test(cur) && meta.el && meta.el.tagName === 'SELECT') { const box = otherSpecifyBox(meta.el); const w = firstScalar(value); if (box && w != null && String(box.value || '').trim().toLowerCase() === String(w).trim().toLowerCase()) return true; }
      const shouty = meta.kind === 'text' && cur === cur.toUpperCase() && /[A-Z]{4}/.test(cur);    // a resume parser's "HARVARD UNIVERSITY": re-typed in your casing
      if (semanticKind(meta.fillKey) === 'school') { const w = firstScalar(value); if (!shouty && w != null && !/^__/.test(String(w)) && U.matchSchool([{ text: cur }], w, schoolAliasesFor(w, p))) return true; }
      else { const was = state.fillStudying; state.fillStudying = meta.fillStudying; const ok = !!U.matchDegree([{ text: cur }], value, { studying: studyingNow(p) }); state.fillStudying = was; if (ok) return true; }
    }
    const cands = (Array.isArray(value) ? value : [value]).filter(v => v != null && v !== '');
    const norm = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
    const nums = x => (String(x).match(/\d+/g) || []).map(Number).join('/');
    for (const c of cands) {
      const sc = String(c);
      if (sc === '__DECLINE__') { if (/decline|not wish|don.?t wish|prefer not|choose not|not to (say|answer|disclose)/i.test(cur)) return true; continue; }
      if (sc === '__RESUME_FILE__') {                       // the OTHER mode's resume is attached (Finance on a SWE job): replace it
        const want = String(((state.lastProfile || {}).resumeFile || {}).name || '').toLowerCase().replace(/\.[a-z]+$/, '');
        // (attached under the name this form asked for — "Firstname Lastname – Resume": that is yours too)
        const asked = want && meta ? U.requestedFileName(`${meta.label || ''} ${meta.hint || ''}`, state.lastProfile || {}, 'x.pdf').toLowerCase().replace(/\.[a-z]+$/, '') : '';
        if (asked && cur.toLowerCase().includes(asked)) return true;
        const other = /finance/i.test(cur) !== /finance/i.test(want) && /\.(pdf|docx?)\b/i.test(cur) && want;
        if (other && !cur.toLowerCase().includes(want)) return false;
        return true;
      }
      if (/^__(RESUME|TRANSCRIPT|COVER_LETTER)_FILE__$/.test(sc)) return true;          // a file is already attached: never re-upload
      if (sc === '__COVER_LETTER_TEXT__') return cur.length > 200;
      if (/^__/.test(sc)) continue;
      if (/^\d{1,2}\/\d{4}$|^\d{4}(-\d{2}){0,2}$|^\d{1,2}\/\d{1,2}\/\d{4}$/.test(sc) && /\d/.test(cur)) { if (nums(cur) === nums(sc) || nums(cur).split('/').reverse().join('/') === nums(sc)) return true; continue; }
      const yc = U.yesNo(sc), yr = U.yesNo(cur);
      if ((yc === 'yes' || yc === 'no') && (yr === 'yes' || yr === 'no')) { if (yc === yr) return true; continue; }
      const a = norm(cur), b = norm(sc);
      if (!a || !b) continue;
      if (a === b) { if (meta && meta.kind === 'text' && ((state.parserTouched && state.parserTouched.has(meta.id)) || /[\s-]/.test(cur)) && /[a-z]/.test(sc) && cur === cur.toUpperCase() && /[A-Z]{2}/.test(cur)) continue; return true; }   // "JORDAN LEE" from a resume parser → fix the casing
      if (meta && meta.kind === 'tel' || /^\+?[\d\s().-]{7,}$/.test(sc)) { if (cur.replace(/\D/g, '').endsWith(sc.replace(/\D/g, '').slice(-10))) return true; continue; }
      const choice = meta && (meta.kind === 'select' || meta.kind === 'radio' || meta.kind === 'buttons' || meta.kind === 'custom-select' || (meta.el && isPromptInput(meta.el)));
      if (choice && b.length >= 3 && a.length >= 3 && (a.includes(b) || b.includes(a))) return true;     // "Bachelor of Arts (BA)" vs "Bachelor of Arts"
      if (choice && U.similarity(cur, sc) >= 0.8) return true;
    }
    return false;
  }

  const SOFT_KEYS = new Set(['hearAbout', 'salary', 'preferredLocation', 'remote', 'relocate', 'availableStart', 'phoneType', 'referral', 'pronouns', 'gender', 'hispanic', 'ethnicity', 'veteran', 'disability', 'sexualOrientation', 'consent']);

  async function clearField(entry) {
    const { el, meta } = entry;
    markApplied(meta && meta.id);
    if (meta && meta.id && !state.originals.has(meta.id)) {          // Undo puts back what the page had — not the emptied box
      state.originals.set(meta.id, currentValueOf(el, meta.kind));
      if (meta.kind === 'radio' && entry.radios) state.radioOrig.set(meta.id, entry.radios.findIndex(r => r.checked));
      state.fillOrder.push(meta.id);
    }
    try {
      if (meta.kind === 'file' || meta.kind === 'checkbox' || meta.kind === 'radio') return;
      if (isPromptInput(el)) {                                   // Workday pickers: remove the selected pill(s)
        const box = el.closest('[data-automation-id^="formField-"]') || el.parentElement;
        for (const x of Array.from(box.querySelectorAll('[data-automation-id="DELETE_charm"], [data-automation-id="selectedItem"] [aria-label*="delete" i], [data-automation-id="selectedItem"] button'))) { x.click(); await sleep(150); }
        return;
      }
      if (meta.kind === 'select') { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, ''); if (el.value !== '') el.selectedIndex = 0; el.dispatchEvent(new Event('change', { bubbles: true })); return; }
      if (meta.kind === 'contenteditable') { setContentEditable(el, ''); return; }
      if (/^dateSection(Month|Day|Year)-input$/.test(el.getAttribute('data-automation-id') || '')) {
        const wrap = el.closest('[data-automation-id="dateInputWrapper"]') || el.parentElement;
        for (const part of wrap.querySelectorAll('input')) setNativeValue(part, '');
        try { el.blur(); } catch (e) { /* ignore */ }
        await sleep(80);
        return;
      }
      if (el.tagName === 'INPUT' && meta.kind === 'custom-select' && rsControl(el)) { await clearReactSelect(el); return; }
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') setNativeValue(el, '');
    } catch (e) { /* ignore */ }
  }
  // A react-select's choice is not in the input: emptying the search box leaves "Aalto University" (a site's resume
  // parser's guess) in place. Use its clear (×) indicator, else Backspace on the empty search box (react-select's
  // backspaceRemovesValue), and say whether the choice is really gone.
  async function clearReactSelect(el) {
    const ctl = rsControl(el);
    const has = () => !!currentValueOf(el, 'custom-select');
    if (!has()) return true;
    const box = (el.closest && el.closest('.ant-select')) || ctl;
    const x = box && box.querySelector('.select__clear-indicator, [class*="clear-indicator" i], [class*="clearIndicator" i], [aria-label*="clear" i], .ant-select-clear');
    if (x) { x.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); x.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 })); x.click(); await sleep(120); }
    if (has()) {
      el.focus(); setNativeValue(el, '');
      for (const t of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key: 'Backspace', code: 'Backspace', keyCode: 8, which: 8 }));
      await sleep(120);
    }
    if (has()) {                                                  // multi-value: remove each pill
      for (const r of Array.from((box || el.parentElement).querySelectorAll('.select__multi-value__remove, [class*="multi-value__remove" i], [class*="multiValueRemove" i], .ant-select-selection-item-remove'))) { r.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); r.click(); await sleep(80); }
    }
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', code: 'Escape' }));
    return !has();
  }

  // Wait until the page stops changing (an ATS parsing the uploaded resume, a step re-rendering).
  function settle(quietMs, maxMs) {
    return new Promise(resolve => {
      let last = Date.now(); const start = Date.now();
      // background churn (a live-chat clock, a rotating banner) never goes quiet, so it doesn't count
      const mo = new MutationObserver(muts => { if (muts.some(m => !(m.target.closest && m.target.closest('[data-applypilot-ui]')) && !(m.type === 'attributes' && m.attributeName === 'style' && flashed.has(m.target)) && !(U.isChurn && U.isChurn(m, start)))) last = Date.now(); });
      try { mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true }); } catch (e) { /* ignore */ }
      const t = setInterval(() => { const now = Date.now(); if (now - last >= quietMs || now - start >= maxMs) { clearInterval(t); mo.disconnect(); resolve(now - start); } }, 100);
    });
  }

  // A posting page with no form yet: the "Apply" button (Workday's adventureButton, SmartRecruiters' "I'm interested",
  // iCIMS' "Apply for this job online"…). Never anything that submits.
  const START_RE = /^(apply( now| today| here| online| for (this |the )?(job|role|position|internship)| to (this |the )?(job|role|position))?|i'?m interested|start (your |my |the )?application|begin (your |my )?application|apply for job|apply for this job online)$/i;
  function findStartButton() {
    const wd = document.querySelector('[data-automation-id="adventureButton"]');
    if (wd && isVisible(wd)) return wd;
    const cands = deepQueryAll('a,button,[role="button"],input[type="button"],input[type="submit"]').filter(el => isVisible(el) && !el.closest('[data-applypilot-ui]'));
    return cands.find(el => {
      const t = (textOf(el) || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
      if (!START_RE.test(t)) return false;
      const all = `${t} ${el.getAttribute('aria-label') || ''} ${el.className || ''} ${el.id || ''} ${el.getAttribute('href') || ''}`;
      return !/linkedin|indeed|seek|glassdoor|ziprecruiter|handshake|simplify|share|save|refer/i.test(all);
    }) || null;
  }
  // Click it, take Workday's "Apply Manually" when that modal appears, and have the background note the session first,
  // so the step that comes next (after you sign in, if the site asks) fills itself. (Only ever after your own press of
  // "Apply & autofill" or Autofill, or an Autopilot fill: the background keeps the session, the page cannot forge it.)
  async function startApplication(mode) {
    const btn = findStartButton(); if (!btn) return { ok: false };
    const label = (textOf(btn) || btn.value || 'Apply').trim().slice(0, 40);
    if (window === window.top) {
      let company = ''; try { company = (getContext().company || '').toLowerCase(); } catch (e) { /* no name */ }
      await new Promise(res => { try { chrome.runtime.sendMessage({ type: 'flow.started', mode: mode || state.mode, company }, () => { void chrome.runtime.lastError; res(); }); } catch (e) { res(); } });
    }
    try { btn.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); btn.click();
    let picked = '';
    for (let i = 0; i < 25 && !picked; i++) {               // Workday: "Start Your Application" → Autofill with Resume / Apply Manually / Use My Last Application
      await sleep(200);
      const man = document.querySelector('[data-automation-id="applyManually"]') || Array.from(document.querySelectorAll('a,button')).find(b => /^apply manually$/i.test(textOf(b).trim()) && isVisible(b));
      if (man && isVisible(man)) { man.click(); picked = 'Apply Manually'; }
    }
    await settle(1200, 8000);
    return { ok: true, clicked: label, picked, fields: scan().filter(m => m.kind !== 'file').length };
  }

  // Like Simplify: upload the resume first and let the site's own resume parser finish, then fill everything
  // (so the parser can't overwrite our answers), then do extra passes for questions that appear after answering.
  function progress(text) { try { if (chrome && chrome.runtime && chrome.runtime.id) chrome.runtime.sendMessage({ type: 'fill.progress', text }, () => void chrome.runtime.lastError); } catch (e) { /* ignore */ } }
  // (the session that lets later steps of this application continue by themselves is noted by whoever started the fill —
  // the background for the card, the shortcut and Autopilot, the popup for its own — never in the page's storage)
  async function scanAndFill(payload) {
    state.fillingNow = true;
    try { return await scanAndFillInner(payload); }
    finally { setTimeout(() => { state.fillingNow = false; }, 400); }
  }
  async function scanAndFillInner(payload) {
    state.lastFillAt = Date.now();                                 // (the card logs a Submit press after a fill here: panel.js submitted)
    const { profile = {}, options = {} } = payload || {};
    state.lastProfile = profile;
    const skip = new Set(options.skip || []);
    // nothing to fill yet but an Apply button on a posting: press it (and Workday's "Apply Manually"), then fill what appears
    if (window === window.top && !options.onlyEmpty && !options.basicsOnly && scan().filter(m => m.kind !== 'file').length < 3 && String(getContext().description || '').length > 300 && findStartButton()) {
      progress('Pressing Apply…');
      const st = await startApplication((payload && payload.mode) || state.mode);
      if (st.ok && st.fields < 3) return { fields: [], counts: {}, started: st.clicked, note: `Pressed “${st.clicked}”${st.picked ? ` → ${st.picked}` : ''} — sign in on the page if it asks; the next step fills itself.` };
    }
    let resumeRow = null;
    if (profile.resumeFile && profile.resumeFile.base64 && !skip.has('resumeFile')) {
      const metas0 = scan();
      // The form's own resume question, not the site's "Autofill from resume" box above it (Ashby): that box only feeds
      // a parser, which then writes its guesses over the form ("Degree type: Yes" on Ardea, a few seconds after Prism was
      // done). The box is only used when it is the one place a resume can go.
      const resumeBoxes = metas0.filter(m => m.kind === 'file' && !m.currentValue && (M.ruleDecision(m, profile) || {}).key === 'resumeFile');
      // (on a Fill again the form's own Resume field already holds your resume: the "Autofill from resume" pane, now the
      // only empty box, is not a second place for it — it got the resume on every second fill)
      const realHeld = metas0.some(m => m.kind === 'file' && m.currentValue && state.fields.get(m.id) && (M.ruleDecision(m, profile) || {}).key === 'resumeFile' && !autofillBox(state.fields.get(m.id).el, m));
      const fm0 = resumeBoxes.find(m => !autofillBox(state.fields.get(m.id).el, m)) || resumeBoxes[0];
      const fm = fm0 && realHeld && autofillBox(state.fields.get(fm0.id).el, fm0) ? null : fm0;
      if (realHeld && !fm) skip.add('resumeFile');                  // (nor in the pass that fills the rest)
      const paneSkipped = !!fm && resumeBoxes.length > 1 && resumeBoxes.some(m => m !== fm && autofillBox(state.fields.get(m.id).el, m));
      if (fm && !(options.onlyEmpty && resumeAlreadyOnPage(state.fields.get(fm.id).el))) {
        const fmEl = state.fields.get(fm.id).el;   // keep the element: the site may re-render it (new scan id) after the upload
        const before = new Map(metas0.map(m => [m.id, m.currentValue]));
        progress('Uploading your resume…');
        const res = await applyValue(state.fields.get(fm.id), '__RESUME_FILE__', profile);
        if (res.ok) {
          // (already in its upload box — a Fill again: nothing was uploaded, so no parser is about to rewrite the form
          // and there is nothing to wait for; that wait cost every Fill again about 3 s)
          const sent = !res.kept;
          state.filledBy.set(fm.id, res.display); resumeRow = { id: fm.id, display: res.display, sent };
          if (sent) { progress('Letting the site read your resume…'); await settle(1500, 9000); }
          else await settle(300, 2500);                        // (you attached it yourself a moment ago and the site is still reading it: let the page come to rest)
          // Ashby & co. parse the resume in the background and then overwrite the form ("Degree: Yes" on Insight
          // Partners). Wait for their "Autofill completed" before filling, so our answers aren't overwritten.
          if (sent && !paneSkipped && /autofill from resume|autofill(ing)? (your )?application/i.test(textOf(document.body).slice(0, 20000))) {
            // (it used to wait 20 s whenever no "Autofill completed" appeared; anything the parser changes after we fill is
            // put back by the check at the end)
            const done = () => /autofill (completed|complete|done|failed|unsuccessful)|couldn.t autofill|unable to autofill/i.test(textOf(document.body));
            const busy = () => /autofilling|parsing (your )?resume|analy[sz]ing (your )?resume|reading (your )?resume|processing (your )?resume|extracting/i.test(textOf(document.body).slice(0, 30000)) || !!document.querySelector('[aria-busy="true"]');
            for (let i = 0; i < 30 && !done(); i++) { if (i >= 5 && !busy()) break; await sleep(400); }
            await settle(800, 4000);
          }
          // fields the site's resume parser just wrote: their casing/format is not yours, so they may be corrected
          const after = scan();
          state.parserTouched = new Set(after.filter(m => before.has(m.id) && before.get(m.id) !== m.currentValue).map(m => m.id));
          // Ashby & co.: that was the "Autofill from resume" box, and the form's own Resume field is still empty —
          // attach it there too (it's the one that's actually submitted).
          // (Greenhouse replaces the resume widget after an upload: reading the old scan id here crashed the whole fill
          // — "0 filled" on Pure Storage and MEMX — so this works from the element we kept and can't break the fill.)
          try {
            // (only when the box we used WAS such a box — judged by its own words, not by the page around it: with the
            // form's own Resume field taken first, the text four levels up named the pane, and the resume was then put
            // into the pane as well)
            if (fmEl.isConnected ? autofillBox(fmEl, fm) : AUTOFILL_BOX_RE.test(String(fm.label || ''))) {
              const real = after.find(m => m.kind === 'file' && !m.currentValue && state.fields.get(m.id) && state.fields.get(m.id).el !== fmEl && (M.ruleDecision(m, profile) || {}).key === 'resumeFile');
              if (real) { const r2 = await applyValue(state.fields.get(real.id), '__RESUME_FILE__', profile); if (r2.ok) state.filledBy.set(real.id, r2.display); }
            }
          } catch (e) { /* the main fill goes on */ }
        }
      }
    }
    const pl = resumeRow || skip.has('resumeFile') ? { ...payload, options: { ...options, skip: [...skip, 'resumeFile'] } } : payload;   // never upload twice
    progress('Filling the form…');
    let rep = await fillPass(pl, null);
    for (let pass = 0; pass < 2; pass++) {
      progress('Checking for follow-up questions…');
      await settle(400, 2500);
      const seen = new Set(rep.fields.map(f => f.id));
      const fresh = scan().filter(m => !seen.has(m.id) && (!m.currentValue || m.kind === 'radio'));
      if (!fresh.length) break;
      const more = await fillPass(pl, new Set(fresh.map(m => m.id)));
      rep.fields = rep.fields.concat(more.fields);
    }
    if (resumeRow) { const r = rep.fields.find(f => f.id === resumeRow.id); if (r) { r.status = 'filled'; r.value = resumeRow.display; r.key = 'resumeFile'; r.source = 'profile'; r.note = ''; } else rep.fields.push({ id: resumeRow.id, label: 'Resume', kind: 'file', status: 'filled', value: resumeRow.display, key: 'resumeFile', source: 'profile' }); }
    // A board's resume parser can land after we filled (Greenhouse writes name / school / degree a few seconds after the
    // upload): anything of ours it changed is put back, once.
    if (resumeRow && resumeRow.sent) {
      progress('Checking what the site changed…');
      await settle(1200, 6000);
      let fixed = 0;
      for (const r of rep.fields) {
        if (r.status !== 'filled' || !r.key || /^(resumeFile|coverLetterFile|coverLetterText|essay|skills|transcriptFile)$/.test(r.key) || ['file', 'checkbox', 'radio', 'buttons', 'textarea'].includes(r.kind)) continue;
        const e = state.fields.get(r.id); if (!e || !e.el.isConnected) continue;
        const want = state.filledBy.get(r.id); if (want == null || want === '' || /^\(/.test(String(want))) continue;
        const cur = currentValueOf(e.el, e.meta.kind);
        const shouted = e.meta.kind === 'text' && String(cur) !== String(want) && String(cur).toLowerCase() === String(want).toLowerCase() && String(cur) === String(cur).toUpperCase() && /[a-z]/.test(String(want));   // "JORDAN" for "Jordan"
        if (!shouted && valuesMatch(cur, want, { ...e.meta, el: e.el })) continue;
        try {
          if (cur) await clearField(e);
          const res = await applyValue(e, want, profile);
          if (res.ok) { fixed++; r.note = `Re-entered — the site's resume parser had changed it${cur ? ` to “${U.clamp(String(cur), 40)}”` : ''}.`; r.value = res.display; }
        } catch (err) { /* leave it */ }
        if (fixed >= 12) break;
      }
      if (fixed) rep.refilled = fixed;
    }
    rep.fields = rep.fields.filter(r => { if (r.status !== 'needs-you' && r.status !== 'unmatched') return true; const e = state.fields.get(r.id); return !e || (e.el.isConnected && (r.kind === 'file' || isVisible(e.el))); });
    const groupSeen2 = new Set();
    rep.counts = rep.fields.reduce((a, r) => { if ((r.status === 'needs-you' || r.status === 'unmatched') && r.kind === 'checkbox' && r.question) { if (groupSeen2.has(r.question)) return a; groupSeen2.add(r.question); } a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
    state.lastReport = rep;
    return rep;
  }

  // the profile fields behind a rule (when one of them changed, older learned answers for that rule step aside)
  const PROFILE_FIELDS_OF = { gradDate: ['gradYear', 'gradMonth'], eduStart: ['startYear', 'startMonth'], eduStartYear: ['startYear'], eduStartMonth: ['startMonth'], eduEndYear: ['gradYear'], eduEndMonth: ['gradMonth'], fullName: ['firstName', 'lastName'], phoneCountry: ['phoneCountryCode', 'country'], location: ['location', 'city', 'state'], languages: ['languages', 'otherLanguages'], degree: ['degree', 'educationLevel'], majorMinor: ['major', 'minor', 'majorOptions'] };
  const BASIC_FILL = new Set(['salutation', 'preferredName', 'firstName', 'lastName', 'middleName', 'fullName', 'pronouns', 'email', 'universityEmail', 'phoneType', 'phoneCountry', 'phoneExt', 'phone', 'phoneArea', 'phoneLocal', 'address1', 'address2',
    'linkedin', 'github', 'website', 'location', 'city', 'state', 'zip', 'country', 'school', 'degree', 'major', 'majorMinor', 'minor', 'gpa', 'gpaScale', 'gradDate', 'eduStartMonth', 'eduStartYear', 'eduEndMonth',
    'eduEndYear', 'eduStart', 'currentlyEnrolled', 'studentStatus', 'currentCompany', 'currentTitle']);
  async function fillPass(payload, onlyIds) {
    const { mode = 'tech', profile = {}, learned = {}, standardOverrides = {}, options = {}, brain = [], applied } = payload || {};
    state.mode = mode;
    const BR = globalThis.APBrain;
    const overwrite = !!options.overwrite;
    const SKIP = new Set(options.skip || []);
    const S = globalThis.APStandard;
    const ctx = getContext();
    if (Array.isArray(applied)) {                                 // "Have you applied to us before?" — from your tracker
      const ck = String(ctx.company || '').toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|technologies|technology|labs?|careers?|jobs)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '').trim();
      ctx.appliedBefore = !!ck && applied.some(a => a === ck || (a.length > 3 && ck.length > 3 && (a.includes(ck) || ck.includes(a))));
    }
    const exps = Array.isArray(profile.experiences) ? profile.experiences.filter(e => e && (e.company || e.title)) : [];
    const blocks = onlyIds || options.basicsOnly ? null : await syncExperienceBlocks(exps.length);   // (basics: never add repeating sections)
    if (!onlyIds && !options.basicsOnly) await ensureSectionBlock(/^\s*education\s*$/i, /^\s*education\s*#?\s*\d+/i);
    const metas = scan();
    startListening();
    const report = [];
    const uploads = [];                                         // upload checks still running: [row, promise of its display]
    state.deferUploads = true;
    try {
    for (const meta of metas) {
      if (onlyIds && !onlyIds.has(meta.id)) continue;
      const entry = state.fields.get(meta.id);
      const row = { ...meta, status: 'unmatched', value: '', key: '', source: '' };
      if (options.basicsOnly && meta.groupType === 'experience') { report.push(row); continue; }
      if (meta.groupType === 'experience') {
        if (options.onlyEmpty && meta.currentValue && meta.kind !== 'checkbox') { row.status = 'kept'; row.value = meta.currentValue; report.push(row); continue; }
        const exp = exps[meta.groupIndex - 1];
        const d = exp ? experienceDecision(entry.el, meta, exp) : null;
        if (d && d.skip) { if (meta.currentValue) await clearField(entry); row.status = 'kept'; row.key = 'exp.end'; row.value = '(current role)'; row.label = `Experience ${meta.groupIndex}: ${meta.label}`; report.push(row); continue; }
        if (d && d.leave) { row.status = meta.currentValue ? 'kept' : 'unmatched'; row.value = meta.currentValue || ''; row.label = `Experience ${meta.groupIndex}: ${meta.label}`; report.push(row); continue; }
        if (d && d.value != null && d.value !== '') {
          const cur = /^dateSection(Month|Year)-input$/.test(entry.el.getAttribute('data-automation-id') || '') ? (() => { const w = entry.el.closest('[data-automation-id="dateInputWrapper"]') || entry.el.parentElement; return Array.from(w.querySelectorAll('input')).map(x => x.value).join('/'); })() : meta.currentValue;
          if (meta.kind !== 'checkbox' && valuesMatch(cur, d.value, { ...meta, el: entry.el })) { row.status = 'kept'; row.value = cur; row.key = d.key; row.label = `Experience ${meta.groupIndex}: ${meta.label}`; report.push(row); continue; }
          if (meta.kind !== 'checkbox' && cur) { await clearField(entry); row.replaced = cur; }
          const res = await applyValue(entry, d.value, profile);
          if (res.ok) { state.filledBy.set(meta.id, res.display); row.status = res.kept ? 'kept' : 'filled'; row.value = res.display; row.key = d.key; row.source = 'profile'; row.label = `Experience ${meta.groupIndex}: ${meta.label}`; report.push(row); continue; }
        }
        if (!exp) { row.status = 'kept'; row.value = meta.currentValue; row.label = `Experience ${meta.groupIndex}: ${meta.label}`; report.push(row); continue; }
      }
      // Education 2, 3 …: the next school in your education history — never your university a second time
      if (meta.groupType === 'education' && meta.groupIndex > 1) {
        const edus = Array.isArray(profile.education) ? profile.education.filter(e => e && (e.school || e.degree)) : [];
        const ed = !options.basicsOnly && edus[meta.groupIndex - 1];
        const label = `Education ${meta.groupIndex}: ${meta.label}`;
        if (!ed || (options.onlyEmpty && meta.currentValue && meta.kind !== 'checkbox')) { row.status = 'kept'; row.value = meta.currentValue; row.label = label; report.push(row); continue; }
        const d = M.ruleDecision(meta, educationProfile(profile, ed), ctx);
        if (d && !d.skip && d.value != null && d.value !== '' && EDU_KEYS.test(d.key)) {
          const end = parseMonYear(ed.end);
          entry.meta.fillKey = meta.fillKey = d.key; entry.meta.fillStudying = meta.fillStudying = !!(end && end.year >= new Date().getFullYear());
          if (meta.kind !== 'checkbox' && valuesMatch(meta.currentValue, d.value, { ...meta, el: entry.el })) { row.status = 'kept'; row.value = meta.currentValue; row.key = 'edu.' + d.key; row.label = label; report.push(row); continue; }
          if (meta.kind !== 'checkbox' && meta.currentValue) { await clearField(entry); row.replaced = meta.currentValue; }
          const res = await applyValue(entry, d.value, profile);
          if (res.ok) { state.filledBy.set(meta.id, res.display); row.status = res.kept ? 'kept' : 'filled'; row.value = res.display; row.key = 'edu.' + d.key; row.source = 'profile'; row.label = label; report.push(row); continue; }
        }
        row.status = 'kept'; row.value = meta.currentValue; row.label = label; report.push(row); continue;
      }
      const hasValue = meta.currentValue && meta.kind !== 'checkbox' &&
        !(/^\+\s?\d{1,4}$/.test(String(meta.currentValue).trim()) && (meta.kind === 'tel' || phonePicker(entry.el)));   // a phone picker's bare "+44" isn't an answer
      if (hasValue && options.onlyEmpty) { row.status = 'kept'; row.value = meta.currentValue; report.push(row); continue; }   // continuous mode never touches what's already there
      const decision = M.ruleDecision(meta, profile, ctx);
      if (decision && decision.skip) { row.status = 'skipped'; row.key = 'sensitive'; report.push(row); continue; }
      // "Fill my details" on a form that isn't a job application (a club sign-up, a Google Form, a contact form): only the
      // basics from your profile — nothing from the job question bank, past applications, your resume or AI
      if (options.basicsOnly && !(decision && decision.value != null && BASIC_FILL.has(decision.key))) {
        row.status = M.isEssayField(meta) ? 'essay' : 'unmatched'; row.key = decision ? decision.key : ''; report.push(row); continue;
      }
      // A resume parser guessed a middle name (e.g. initials "LA") but you have none: clear it.
      if (decision && decision.key === 'middleName' && !profile.middleName && hasValue && (state.parserTouched && state.parserTouched.has(meta.id) || /^[A-Z]{1,3}\.?$/.test(String(meta.currentValue).trim()))) {
        await clearField(entry); row.status = 'filled'; row.value = '(cleared — you have no middle name)'; row.key = 'middleName'; row.source = 'profile'; report.push(row); continue;
      }
      const essay = M.isEssayField(meta) && !(decision && decision.value != null);
      if (hasValue && (essay || meta.kind === 'file' || (decision && decision.key === 'coverLetterText'))) {   // never touch your own writing or uploaded files
        row.status = essay ? 'essay-kept' : 'kept'; row.value = meta.currentValue; row.key = decision ? decision.key : (essay ? 'essay' : '');
        report.push(row); continue;
      }
      let value = decision ? decision.value : null;
      let source = decision ? 'profile' : '';
      let key = decision ? decision.key : '';
      let confirm = false, note = '', leave = false;
      // What you answered on earlier applications. It wins when the rules had nothing, when it is a correction of
      // exactly this rule's answer, and always over the generic defaults (question bank).
      const ld0 = M.learnedDecision(meta, learned, mode, { host: location.hostname, ats: atsName() });
      const sd = value == null && S ? S.decide(meta, profile, ctx, standardOverrides) : null;   // the question bank's own answer
      // An answer saved before Prism 2.26 may be one that Prism or the site wrote, not you (a script's click on a radio
      // fires a "trusted" change event; a resume parser rewrites a box): it still fills a question Prism has no answer
      // for, but never replaces Prism's own answer and never keeps a box empty. One you confirm in Settings → Learned
      // answers, or give again on a form, counts as yours.
      const legacyOut = !!(ld0 && !ld0.verified && (value != null || (sd && sd.value != null)));
      const ld = legacyOut ? null : ld0;
      if (legacyOut && !ld0.blank && ld0.value) row.legacy = String(ld0.value).slice(0, 120);
      const ruleKey = decision ? decision.key : '';
      // …but never over a profile field you changed after that answer was learned (a new resume imported, a new phone)
      const newer = !!(ld && value != null && (PROFILE_FIELDS_OF[ruleKey] || [ruleKey]).some(k => Number((profile.fieldTimes || {})[k] || 0) > (ld.ts || 0)));
      // your university is the same on every application: a learned School that is another school (a site's resume
      // parser's guess that an older version learned — "Aalto University") never replaces yours; another name of it does
      const otherSchool = !!(ld && !ld.blank && ld.value && ruleKey === 'school' && profile.school && !U.matchSchool([{ text: String(ld.value), value: String(ld.value) }], profile.school, profile.schoolAliases));
      const learnedWins = ld && !newer && !otherSchool && (value == null || (ld.corrects && ld.corrects === ruleKey && ld.score >= 0.9) || (ld.sameHost && ld.score >= 0.97 && !(decision && decision.ats)));
      if (ld && learnedWins && ld.blank) { row.status = 'skipped'; row.key = 'learned'; row.source = 'learned'; row.note = 'You left this blank last time'; row.quiet = true; report.push(row); continue; }
      if (ld && learnedWins && ld.value) { value = ld.value; source = 'learned'; key = key || 'learned'; note = ld.corrects ? 'Your answer from a past application' : ''; }
      if (value == null && S) {                              // question bank — unless you've answered this kind of question yourself
        if (ld && !ld.blank && ld.value && ld.score >= 0.86 && sd) { value = ld.value; source = 'learned'; key = sd.id; }
        else if (sd && sd.value != null) { value = sd.value; source = 'standard'; key = sd.id; confirm = !!sd.confirm; note = sd.note || ''; }
        else if (sd && sd.note && (!key || sd.leave)) { key = key || sd.id; note = sd.note; leave = !!sd.leave; }   // (a "left for you" note also explains a profile rule that had no answer)
      }
      if (value != null && (SKIP.has(key) || (decision && SKIP.has(decision.key)))) { row.status = 'skipped'; row.key = key; row.note = 'Turned off in Fields to autofill'; report.push(row); continue; }
      let fuNote = '', fuQuiet = false;                    // a follow-up ("If yes, …") with nothing from your profile
      // "If so, what are the dates?" under "Do you have any offer deadlines?" answered No (Palantir): nothing to answer, so
      // not a question left for you. (Only "if so / if yes" follow-ups; "If applicable" is a question of its own.)
      const ifYes = IF_YES_RE.test(String(meta.question || meta.label || '')), ifNo = !ifYes && IF_NO_RE.test(String(meta.question || meta.label || ''));
      if ((ifYes || ifNo) && !hasValue) {
        let at = metas.indexOf(meta);
        while (at > 0 && meta.question && metas[at - 1].question === meta.question) at--;   // a tick-box group: look above its first box
        // (the question right above it, within three fields; a fieldset makes each its own section, so sections are not compared)
        // (a react-select's choices are unknown until it is opened: one asking a yes/no question counts — "Are you holding
        // any outstanding offers?" got No, and the "If you answered yes…, provide details" box under it got "None at this time.")
        const prev = metas.slice(Math.max(0, at - 3), at).reverse().find(m => ['select', 'custom-select', 'radio', 'buttons'].includes(m.kind) && ((m.options || []).some(o => /^\s*(no|not)\b/i.test(String(o.text || ''))) || (m.kind === 'custom-select' && !(m.options || []).length && /^\s*(are|do|does|did|have|has|had|is|was|were|will|would|can|could|should)\b/i.test(String(m.question || m.label || '')))));
        const pe = prev && state.fields.get(prev.id);
        const chosen = pe && prev.kind === 'radio' ? (pe.radios || [pe.el]).find(r => r.checked) : null;   // (a radio group: the option ticked, as a choice and not "checked")
        const pv = !pe ? '' : prev.kind === 'radio' ? (chosen ? String(explicitLabel(chosen) || chosen.value || '').trim() : '') : String(currentValueOf(pe.el, prev.kind) || '').trim();
        const said = /^(yes|y)\b/i.test(pv) ? 'yes' : /^(no|not|none|n\/a)\b/i.test(pv) ? 'no' : '';   // ("Not right now!" is a no)
        // "If you selected “Yes,” please provide additional details below (i.e., employer & location)" under "Have you accepted
        // an internship offer for the summer of 2027?" answered Yes: the offer itself (it got your current employer)
        if (ifYes && prev && said === 'yes' && profile.summerOffer && (prev.fillKey === 'summer_offer' || /\baccepted\b.{0,40}\b(offer|internship)\b/i.test(String(prev.label || '')))) { value = String(profile.summerOffer); key = 'summer_offer'; source = 'profile'; }
        if (prev && said && said === (ifYes ? 'no' : 'yes')) { row.status = 'skipped'; row.key = key || 'followup'; row.quiet = true; row.note = `Only needed when “${ifYes ? 'Yes' : 'No'}” is chosen above`; report.push(row); continue; }
        // nobody answered the question above yet: the follow-up waits for that answer (its "state that issued it" is not
        // your home state)
        if (prev && !said) { row.status = 'needs-you'; row.key = key || 'followup'; row.leave = true; row.note = 'Depends on your answer to the question above'; report.push(row); continue; }
        // a follow-up with nothing from your profile ("If "Yes", please elaborate."): what you would say there is yours —
        // never an essay for AI to invent. (Bridgewater's two "please elaborate" boxes got AI paragraphs with "[Add
        // details…]" in them, under a question nobody had answered and under a No.)
        if (value == null) { fuNote = prev && said ? 'Your own details: write this one yourself' : `Only needed when “${ifYes ? 'Yes' : 'No'}” is chosen above`; fuQuiet = !prev || !said; }
      }
      // "If referral, who referred you?" under "What prompted you to apply?" answered Other (Ardea): a follow-up to one
      // choice of the list above — nothing to answer unless that choice was taken
      if (value == null && !hasValue && !ifYes && !ifNo) {
        const im = String(meta.question || meta.label || '').match(/^\s*if\s+(?:you\s+(?:selected|chose|answered|checked|said|were)\s+)?["'“‘]?([a-z][a-z /&-]{2,40}?)["'”’]?\s*(?:[,:–—]|\s-\s|\s(?:please|who|what|which|where|when)\b)/i);
        const term = im ? U.normalizeLabel(im[1]) : '';
        if (term && !/^(applicable|needed|necessary|possible|available|known|any|you|not|so|yes|no|other|others)$/.test(term)) {
          const says = t => { const n = U.normalizeLabel(t); return n === term || n.startsWith(term + ' ') || (term.length >= 5 && n.startsWith(term.slice(0, -1))); };   // "referral" · "Referral" · "Referred by an employee"
          const at = metas.indexOf(meta);
          const prev = metas.slice(Math.max(0, at - 3), at).reverse().find(m => ['select', 'radio', 'buttons'].includes(m.kind) && (m.options || []).some(o => says(o.text)));
          const pe = prev && state.fields.get(prev.id);
          const chosen = pe && prev.kind === 'radio' ? (pe.radios || [pe.el]).find(r => r.checked) : null;
          const pv = !pe ? '' : prev.kind === 'radio' ? (chosen ? String(explicitLabel(chosen) || chosen.value || '').trim() : '') : String(currentValueOf(pe.el, prev.kind) || '').trim();
          if (prev && pv && !says(pv)) { const opt = (prev.options || []).find(o => says(o.text)); row.status = 'skipped'; row.key = key || 'followup'; row.quiet = true; row.note = `Only needed when “${String((opt && opt.text) || im[1]).trim()}” is chosen above`; report.push(row); continue; }
        }
      }
      if (value == null && essay) {
        // Brain: this question was already answered (for this company, or company-free elsewhere) → fill it, no AI
        const bd = BR && brain.length && meta.kind !== 'file' ? BR.decideCompact(brain, { question: meta.question || meta.label, company: ctx.company, mode, maxlength: meta.maxlength || 0 }) : null;
        if (bd && bd.reuse && bd.item && !SKIP.has('essay')) {
          const res = await applyValue(entry, bd.item.text, profile);
          if (res.ok) {
            state.filledBy.set(meta.id, res.display); state.filledKey.set(meta.id, { key: 'essay', source: 'brain' });
            row.status = 'filled'; row.value = res.display; row.key = 'essay'; row.source = 'brain'; row.brainId = bd.item.id; row.confirm = bd.reuse === 'adapt'; row.note = bd.note || 'From your memory';
            report.push(row); continue;
          }
        }
        if (fuNote) { row.status = 'needs-you'; row.key = 'followup'; row.leave = true; row.quiet = fuQuiet; row.note = fuNote; report.push(row); continue; }
        row.status = 'essay'; row.key = 'essay'; report.push(row); continue;
      }
      if (value == null && key === 'socialOther') { row.status = 'skipped'; row.key = key; row.note = 'Optional profile you don\'t have'; row.quiet = true; report.push(row); continue; }
      // no middle name in your profile: the box stays empty, as it should — not a question left for you on every form
      // (the same reading as clearing a resume parser's guessed initials above)
      if (value == null && key === 'middleName' && !hasValue && !meta.required) { row.status = 'skipped'; row.key = key; row.note = 'You have no middle name in your profile'; row.quiet = true; report.push(row); continue; }
      // "Resume: ( ) Upload ( ) Paste" only says how the resume is handed in — Prism attaches your file: nothing to answer
      if (value == null && key === 'uploadMode') { row.status = 'skipped'; row.key = key; row.note = 'Your resume file is attached'; row.quiet = true; report.push(row); continue; }
      // "If "Other", how?" under "How did you hear about us?" answered Other: your source
      if (value == null && !hasValue && (meta.kind === 'text' || meta.kind === 'textarea') && OTHER_SPEC_RE.test(meta.label || '') && profile.hearAbout) {
        const at = metas.indexOf(meta);
        const prevH = metas.slice(Math.max(0, at - 3), at).reverse().find(m => ['select', 'custom-select', 'radio', 'buttons'].includes(m.kind) && /^(hearAbout|how_hear)$/.test((state.filledKey.get(m.id) || {}).key || m.fillKey || ''));
        const pe = prevH && state.fields.get(prevH.id);
        if (pe && OTHER_OPT_RE.test(String(currentValueOf(pe.el, prevH.kind) || ''))) { value = String(profile.hearAbout); source = 'profile'; key = 'hearAbout'; }
      }
      // a high school's graduation year or city that is not in your profile yet: say where it goes, once, and it is filled from then on
      if (value == null && key === 'hsDetail' && !note && !/^(did|have|are|do|has)\b/i.test(String(meta.label || '').trim())) note = 'Not in your profile yet: add your high school graduation year and city under Settings → Profile → Education, and Prism fills them from then on';
      if (value == null && key === 'namePronunciation' && !note) note = 'Not in your profile yet: add how your name is pronounced under Settings → Profile, and Prism fills it from then on';
      if (value == null) {
        row.status = decision || leave || fuNote ? 'needs-you' : 'unmatched';   // (a question only you can answer says so in Review)
        if (leave || fuNote) row.leave = true;                        // (never handed to an AI to answer instead)
        row.key = key || (fuNote ? 'followup' : key); row.note = note || (decision && decision.note) || fuNote || '';
        if (fuNote && fuQuiet) row.quiet = true;
        report.push(row); continue;
      }
      if ((key === 'gpa' || key === 'gpa_bucket') && meta.options && meta.options.length && profile.gpa) {
        const b = U.gpaBucket(meta.options, profile.gpa, { round: ROUND_RE.test(`${meta.label || ''} ${meta.hint || ''}`) });
        if (b) value = b.text;
      }
      // "How many years of experience do you have with SQL?" over "Less than 1 year · 1-2 years · 3+ years": the range
      // your number falls in (a bare "1" matched none of them and the question was left for you)
      if (/^(skillYears|yearsExperience|years_exp)$/.test(key) && meta.options && meta.options.length && ['select', 'custom-select', 'radio', 'buttons'].includes(meta.kind)) {
        const one = String(firstScalar(value) == null ? '' : firstScalar(value)).trim(), num = parseFloat(one);
        if (/^\d+(\.\d+)?$/.test(one) && !meta.options.some(o => String(o.text || '').trim() === one)) { const b = U.gpaBucket(meta.options, num); if (b) value = b.text; }
      }
      entry.meta.fillKey = meta.fillKey = key;
      if ((meta.kind === 'text' || meta.kind === 'textarea') && OTHER_SPEC_RE.test(meta.label || '')) {
        const at = metas.indexOf(meta);
        const prev = metas.slice(Math.max(0, at - 3), at).reverse().find(m => ['select', 'custom-select', 'radio', 'buttons'].includes(m.kind) && (m.section || '') === (meta.section || ''));
        const pe = prev && state.fields.get(prev.id);
        const pv = pe ? String(currentValueOf(pe.el, prev.kind) || '') : '';
        if (prev && !OTHER_OPT_RE.test(pv) && !hasValue) { row.status = 'skipped'; row.key = key; row.quiet = true; row.note = 'Only needed when “Other” is chosen above'; report.push(row); continue; }
      }
      // Already holds what we'd put there → leave it. Holds something else → empty it and fill again.
      if (hasValue && !(meta.kind === 'radio' && !meta.currentValue) && key !== 'skills') {
        if (valuesMatch(meta.currentValue, value, { ...meta, el: entry.el }) || source === 'standard' || SOFT_KEYS.has(key)) { row.status = 'kept'; row.value = meta.currentValue; row.key = key; row.source = source; report.push(row); continue; }   // defaults never replace your own choice
        await clearField(entry); row.replaced = meta.currentValue;
      }
      if (key !== 'skills' && isPromptInput(entry.el)) {
        if (!state.originals.has(meta.id)) { state.originals.set(meta.id, meta.currentValue || ''); state.fillOrder.push(meta.id); }   // for Undo
        const was = [state.fillKey, state.fillProfile];
        state.fillKey = key; state.fillProfile = profile;
        let got;
        const t0 = Date.now();
        try { got = await fillPrompt(entry.el, value); } finally { [state.fillKey, state.fillProfile] = was; markApplied(meta.id); trace(`${meta.label} [prompt]`, t0); }
        if (got) { state.filledBy.set(meta.id, got); state.filledKey.set(meta.id, { key, source }); row.status = 'filled'; row.value = got; row.key = key; row.source = source; row.confirm = confirm; }
        else { row.status = 'needs-you'; row.key = key; row.attempted = Array.isArray(value) ? value.join(' / ') : String(value); row.note = semanticMiss(key, value, profile) || 'No matching option in this site\'s list — pick it by hand.'; }
        report.push(row); continue;
      }
      if (key === 'skills' && (meta.kind === 'text' || meta.kind === 'custom-select') && isTagInput(entry.el, meta)) {
        const list = Array.isArray(profile.skills) ? profile.skills : String(profile.skills || '').split(/,\s*/);
        const t0 = Date.now();
        const got = await fillTagInput(entry.el, list, profile.skillsSkip);
        markApplied(meta.id); state.skillsAt = Date.now();
        trace(`${meta.label} [skills]`, t0);
        if (got.done) { row.status = 'kept'; row.value = `${got.have} skills`; row.key = 'skills'; row.source = 'profile'; }
        else if (got.length) { row.status = 'filled'; row.value = `${got.length} skills: ${got.join(', ')}`; row.key = 'skills'; row.source = 'profile'; }
        else { row.status = 'needs-you'; row.key = 'skills'; row.note = 'None of your skills matched this site\'s skill list — add a few by hand.'; }
        report.push(row); continue;
      }
      // one "Address" box on a form that asks for no city or ZIP anywhere (Workable, Breezy): the whole address on one line
      // — it used to get the street alone
      if (key === 'address1' && typeof value === 'string' && !/\b(street|line ?1|address ?1|address line)\b/i.test(`${meta.label} ${meta.placeholder}`) && !metas.some(m => m !== meta && /\b(city|town|zip|postal|postcode|address ?2|line ?2)\b|address-level2|postal-code/i.test(`${m.label} ${U.humanize(m.name)} ${U.humanize(m.idAttr)} ${m.autocomplete || ''}`))) {
        const line = [profile.address1, profile.address2, profile.city, [profile.state, profile.zip].filter(Boolean).join(' ')].map(x => String(x || '').trim()).filter(Boolean).join(', ');
        if (line && profile.city) value = line;
      }
      // a phone box with a country-flag picker in front (intl-tel-input, react-phone-number-input, react-phone-input-2):
      // give the number with its country code, or a picker preset to another country (UK) turns 617-555-0100 into
      // +44 617 555 0100 — a different, still "valid", phone number
      if (key === 'phone' && typeof value === 'string' && phonePicker(entry.el)) value = intlPhone(value, profile);
      // the form has its own "Country phone code" list: the number box takes the national number (+44 7700 900123 →
      // 7700 900123), or the code ends up in the number twice
      // "(+) [Country code] – [area/city code] – [phone number]" under the box (a recruits portal): with the country code
      else if (key === 'phone' && typeof value === 'string' && /\(\+\)|\[country code\]|\bcountry code\b.{0,40}\b(area|city) code\b|\binclude (the |your )?country code\b|\binternational format\b/i.test(`${meta.label || ''} ${meta.hint || ''} ${meta.placeholder || ''}`) && !metas.some(m => m !== meta && /\b(country|dial(ing)?)\b.*\bcode\b/i.test(`${m.label || ''} ${m.name || ''}`))) { const v = intlPhone(value, profile); const d = String(v).replace(/[^\d+]/g, ''); const mm = d.match(/^\+1(\d{3})(\d{3})(\d{4})$/); value = mm ? `+1-${mm[1]}-${mm[2]}-${mm[3]}` : v; }
      else if (key === 'phone' && typeof value === 'string' && /^\s*(?:\+|00)\d/.test(value) && metas.some(m => m !== meta && m.kind !== 'tel' && /\b(country|dial(ing)?)\b.*\bcode\b|\bcode\b.*\bcountry\b|\bphone country\b/i.test(`${m.label || ''} ${m.name || ''} ${m.idAttr || ''}`))) value = value.replace(/^\s*(?:\+|00)\d{1,3}[\s.\-]*(?:\(0\)\s*)?/, '');
      entry.meta.multiAll = /^(languages|sponsorOffices)/.test(key || '');
      entry.meta.listValue = /^(programming_languages|languages|skills|tech)/.test(key || '');
      // A Greenhouse dropdown's choices are only known once it is open: the rule that answered is asked again with them
      // (the term for "May 2029" among "Spring/Summer 2029 · Fall 2029" — HRT's list got Fall 2029; "Other" when none
      // of your sources is offered).
      state.fillMeta = meta;
      state.redecide = (source === 'profile' || source === 'standard') && meta.kind === 'custom-select' && !(meta.options || []).length ? (opts => {
        try {
          const m2 = { ...meta, options: opts.map(o => ({ text: o.text, value: o.value || o.text })) };
          if (source === 'profile') { const d = M.ruleDecision(m2, profile, ctx); return d && !d.skip && d.key === key ? d.value : undefined; }
          // (a more specific entry may only answer once it can see the choices — "Which department…?" takes the one the
          // posting's title names; without them the general "position" entry had answered: its answer is the newer one's now)
          const s2 = S ? S.decide(m2, profile, ctx, standardOverrides) : null; return s2 && (s2.id === key || s2.value != null) ? s2.value : undefined;
        } catch (e) { return undefined; }
      }) : null;
      let res;
      try { res = await applyValue(entry, value, profile); } finally { state.redecide = null; state.fillMeta = null; }
      if (res.ok && res.quiet) { row.status = 'skipped'; row.value = ''; row.key = key; row.source = source; row.quiet = true; report.push(row); continue; }
      if (res.ok && res.kept) { row.status = 'kept'; row.value = res.display; row.key = key; row.source = source; report.push(row); continue; }
      if (res.ok) {
        state.filledBy.set(meta.id, res.display); state.filledKey.set(meta.id, { key, source });
        row.status = 'filled'; row.value = res.display; row.key = key; row.source = source; row.confirm = confirm; row.note = note;
        if (res.pending) uploads.push([row, res.pending]);
      } else {
        row.status = decision ? 'needs-you' : (essay ? 'essay' : 'unmatched'); row.key = key; row.attempted = Array.isArray(value) ? value.join(' / ') : (typeof value === 'string' ? value : '');
        if (!row.note) row.note = semanticMiss(key, value, profile);
        if (row.replaced) {                                     // the site had a value we could not replace: flag what it shows now
          const still = currentValueOf(entry.el, meta.kind);
          if (still && !valuesMatch(still, value, { ...meta, el: entry.el })) { row.wrong = still; row.note = `The page shows “${U.clamp(still, 60)}” — not your answer. Pick it by hand.`; }
          else if (!still) row.note = row.note || `Cleared “${U.clamp(row.replaced, 60)}” (not your answer) but could not find yours in the list — pick it by hand.`;
        }
      }
      report.push(row);
    }
    if (!onlyIds && !SKIP.has('resumeFile') && profile.resumeFile && profile.resumeFile.base64 && !report.some(r => r.kind === 'file' && r.key === 'resumeFile' && (r.status === 'filled' || r.currentValue))) {
      const cand = report.find(r => r.kind === 'file' && r.status !== 'filled' && !r.currentValue && !/transcript|cover ?letter only|photo|image|headshot|\b(additional|other|supporting|supplementa\w*|optional)\s+(documents?|files?|attachments?|materials?)\b|writing sample|portfolio|video/i.test(r.label));   // ("Additional document" got the resume a second time)
      if (cand) {
        const res = await applyValue(state.fields.get(cand.id), '__RESUME_FILE__', profile);
        if (res.ok) { state.filledBy.set(cand.id, res.display); cand.status = 'filled'; cand.value = res.display; cand.key = 'resumeFile'; cand.source = 'profile'; if (res.pending) uploads.push([cand, res.pending]); }
      }
    }
    } finally { state.deferUploads = false; }
    // the uploads' own checks, which ran while the other fields were filled: "(check the page)" where a widget never
    // showed the file
    for (const [row, p] of uploads) { try { row.value = await p; state.filledBy.set(row.id, row.value); } catch (e) { /* keep the file name */ } }
    // Safety net: a required To date that is still visible and empty (current-role tick not taken) gets the end date.
    for (const [idx, node] of experienceGroups()) {
      const exp = exps[idx - 1]; if (!exp) continue;
      const endBox = node.querySelector('[data-automation-id="formField-endDate"] input[data-automation-id^="dateSection"]') || Array.from(node.querySelectorAll('input')).find(i => /end|to\b/i.test((i.getAttribute('data-automation-id') || '') + ' ' + i.id) && /date|month|year/i.test((i.getAttribute('data-automation-id') || '') + ' ' + i.id));
      if (!endBox || !endBox.isConnected || !isVisible(endBox)) continue;
      const curBox = Array.from(node.querySelectorAll('input[type=checkbox]')).find(c => /current|present|still/i.test(labelFor(c, 'checkbox') + ' ' + (c.name || '') + ' ' + c.id));
      if (curBox && curBox.checked) continue;                       // ticked: an empty To is expected
      const wrap = endBox.closest('[data-automation-id="dateInputWrapper"]') || endBox.parentElement;
      if (Array.from(wrap.querySelectorAll('input')).some(i => i.value)) continue;
      const d = parseMonYear(exp.end); if (!d) continue;
      const v = `${String(d.month || 12).padStart(2, '0')}/${d.year}`;
      if (/^dateSection/.test(endBox.getAttribute('data-automation-id') || '')) await fillDateSection(endBox, v); else setNativeValue(endBox, v);
      report.push({ id: 'end-' + idx, label: `Experience ${idx}: To`, kind: 'text', status: 'filled', value: v, key: 'exp.end', source: 'profile' });
    }
    // a section that takes one job at a time (its open entry must be saved before "+ Add" comes back): the jobs after the
    // ones filled are left for you — one row that says so, for the card and the Fill list (kind "manual": nothing to type)
    if (blocks && blocks.oneAtATime && exps.length > blocks.oneAtATime) {
      const rest = exps.slice(blocks.oneAtATime), name = e => [e.title, e.company].filter(Boolean).join(', ');
      const many = rest.length > 1;
      report.push({ id: 'exp-by-hand', kind: 'manual', status: 'needs-you', key: 'exp.byHand', source: 'profile', value: '', required: false, section: '',
        label: `Work experience: ${rest.length} more job${many ? 's' : ''} to add by hand`,
        jobs: rest.map(e => ({ title: e.title || '', company: e.company || '', start: e.start || '', end: e.end || '' })),
        note: `This site takes one job at a time, so Prism filled your latest job and left Save for you. Save it, then press Add for ${many ? 'each of these' : 'this one'}: ${rest.map(name).join('; ')}.` });
    }
    try { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); } catch (e) { /* ignore */ }
    // an older saved answer that was passed over is only worth a word when it differs from what is in the field now
    for (const r of report) {
      if (r.legacy == null) continue;
      const e = state.fields.get(r.id);
      if (!(r.status === 'filled' || r.status === 'kept') || !r.value || (e && valuesMatch(r.legacy, r.value, { ...e.meta, el: e.el }))) delete r.legacy;
    }
    const groupSeen = new Set();   // (a tick-box group left for you counts once, as in the background's count)
    const counts = report.reduce((a, r) => { if ((r.status === 'needs-you' || r.status === 'unmatched') && r.kind === 'checkbox' && r.question) { if (groupSeen.has(r.question)) return a; groupSeen.add(r.question); } a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
    state.lastReport = { url: location.href, fields: report, counts, context: ctx, frameTitle: document.title, blocks };
    return state.lastReport;
  }

  // A React form (Greenhouse, Ashby) may have rebuilt a field since the scan: the element we kept is detached, so a
  // value set on it never shows. Find the field again by its name / id / label and keep the new element.
  function freshEntry(id) {
    const entry = state.fields.get(id);
    if (!entry) return null;
    if (entry.el.isConnected) return entry;
    try {
      const m0 = entry.meta;
      const same = m => (m0.name && m.name === m0.name) || (m0.idAttr && m.idAttr === m0.idAttr) || (m0.label && m.label === m0.label && m.kind === m0.kind && (m.question || '') === (m0.question || ''));
      const metas = scan();
      const again = state.fields.get(id);                        // same element id on a live node (our marker survived)
      if (again && again.el.isConnected) return again;
      const hit = metas.filter(m => m.id !== id && same(m)).map(m => state.fields.get(m.id)).find(e => e && e.el.isConnected);
      if (hit) { state.fields.set(id, hit); return hit; }
    } catch (e) { /* fall through */ }
    return entry;
  }
  async function fillValues(list, profile) {
    const out = [];
    for (const item of list || []) {
      const entry = freshEntry(item.id);
      if (!entry) { out.push({ id: item.id, ok: false, error: 'unknown field' }); continue; }
      // (an essay that took the local model a minute: not into a box you have started typing in meanwhile)
      if (item.ifEmpty && String((entry.el.isContentEditable ? entry.el.textContent : entry.el.value) || '').trim()) { out.push({ id: item.id, ok: false, error: 'not empty' }); continue; }
      const res = await applyValue(entry, item.optionText || item.value, profile || {});
      if (res.ok) state.filledBy.set(item.id, res.display);
      out.push({ id: item.id, ok: res.ok, display: res.display || '' });
    }
    return out;
  }

  function insertText(id, text) {
    const entry = freshEntry(id);
    if (!entry) return { ok: false, error: 'unknown field' };
    const { el, meta } = entry;
    if (!state.originals.has(id)) state.originals.set(id, currentValueOf(el, meta.kind));
    if (meta.kind === 'contenteditable') setContentEditable(el, text);
    else setNativeValue(el, meta.maxlength && text.length > meta.maxlength ? text.slice(0, meta.maxlength) : text);
    state.filledBy.set(id, text); markApplied(id);
    flash(el);
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ }
    return { ok: true };
  }

  // Insert text wherever the user is typing: focused input/textarea/contenteditable, or the
  // Google Docs editor (which listens for paste events on a hidden same-origin iframe).
  function insertAtCursor(text) {
    const isDocs = /docs\.google\.com$/i.test(location.hostname);
    if (isDocs) {
      try {
        const iframe = document.querySelector('iframe.docs-texteventtarget-iframe');
        const doc = iframe && iframe.contentDocument;
        const target = doc && (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.querySelector('[contenteditable="true"]') || doc.body);
        if (target) {
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
          target.dispatchEvent(ev);
          return { ok: true, via: 'google-docs' };
        }
      } catch (e) { /* fall through */ }
      return { ok: false, error: 'Click inside the document first, then insert again.' };
    }
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /^(text|search|url|email|tel)$/i.test(a.type || 'text')))) {
      const start = a.selectionStart == null ? a.value.length : a.selectionStart;
      const end = a.selectionEnd == null ? start : a.selectionEnd;
      const v = a.value.slice(0, start) + text + a.value.slice(end);
      setNativeValue(a, v);
      try { a.setSelectionRange(start + text.length, start + text.length); } catch (e) { /* ignore */ }
      return { ok: true, via: 'active-element' };
    }
    if (a && a.isContentEditable) {
      try {
        const ok = document.execCommand('insertText', false, text);
        if (ok) return { ok: true, via: 'contenteditable' };
      } catch (e) { /* ignore */ }
      setContentEditable(a, text);
      return { ok: true, via: 'contenteditable' };
    }
    return { ok: false, error: 'Click into the field or document where the text should go, then insert again.' };
  }

  async function undo() {
    state.undoing = true;
    try { return await undoInner(); }
    finally { for (const id of state.fields.keys()) markApplied(id); setTimeout(() => { state.undoing = false; }, 500); }
  }
  // Put every field back the way the page had it: a dropdown to its own earlier choice (by its text — not "the first
  // option"), radios to the one that was checked, a react-select / select2 / Workday choice we made removed again,
  // and the "please specify" box we wrote emptied. Last changed, first undone.
  async function undoInner() {
    let n = 0, stuck = 0;
    const ids = state.fillOrder.slice().reverse().concat(Array.from(state.originals.keys()).filter(id => !state.fillOrder.includes(id)));
    for (const id of ids) {
      if (!state.originals.has(id)) continue;
      const orig = state.originals.get(id);
      const entry = freshEntry(id);
      if (!entry) continue;
      const { el, meta } = entry;
      try {
        if (meta.kind === 'checkbox') { if ((orig === 'checked') !== isOn(el)) el.click(); }
        else if (meta.kind === 'radio') {
          const was = state.radioOrig.has(id) ? state.radioOrig.get(id) : -1;
          if (was >= 0 && entry.radios[was]) { if (!entry.radios[was].checked) entry.radios[was].click(); }
          else entry.radios.forEach(r => { if (r.checked) { r.checked = false; r.dispatchEvent(new Event('change', { bubbles: true })); } });
        }
        else if (meta.kind === 'file') { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); }
        else if (meta.kind === 'select') {
          const want = String(orig || '').trim();
          const opts = Array.from(el.options || []);
          let idx = want ? opts.findIndex(o => String(textOf(o) || o.label || o.value || '').trim() === want || o.value === want) : opts.findIndex(o => o.value === '');
          if (idx < 0 && !want) idx = opts.findIndex(isPlaceholderOption);   // its "Select…" / "Month" line
          const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
          if (d && d.set) d.set.call(el, idx); else el.selectedIndex = idx;
          el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        }
        else if (meta.kind === 'custom-select' || isPromptInput(el)) {
          const nowOf = () => isPromptInput(el) ? promptSelected(el).join(', ') : String(currentValueOf(el, meta.kind) || '').trim();
          const was = String(orig || '').trim(), empty = !was || PLACEHOLDER_OPT.test(was) || /^(select|choose)\b/i.test(was);
          if (nowOf() === was) { n++; continue; }                      // never changed
          if (!empty || (el.getRootNode && el.getRootNode() !== document)) { stuck++; continue; }   // an earlier choice can't be re-picked blind; a web component's combobox (UI5) picks its first item when emptied
          await clearField(entry);                                     // react-select (its × / Backspace), Workday pills, a typed search box
          if (el.tagName === 'INPUT' && !rsControl(el) && !isPromptInput(el)) { try { el.blur(); } catch (e) { /* ignore */ } await sleep(300); }   // an ARIA combobox (Oracle, a searchable list) puts its choice back when the box loses focus: look after that
          const now = nowOf();
          if (now && now !== was) { stuck++; continue; }              // a dropdown (a button list, a non-clearable react-select) no one can empty
        }
        else if (meta.kind === 'buttons') { if (!String(orig || '').trim() && String(currentValueOf(el, 'buttons') || '').trim()) stuck++; continue; }   // a chosen pill can't be un-chosen on most sites
        else if (meta.kind === 'contenteditable') setContentEditable(el, orig || '');
        else {
          const host = el.getRootNode && el.getRootNode().host;
          if (!String(orig || '').trim() && host && (/combo|select|autocomplete/i.test(host.tagName) || host.getAttribute('role') === 'combobox')) { stuck++; continue; }   // UI5's combobox picks its first item when emptied
          setNativeValue(el, orig || '');
        }
        n++;
      } catch (e) { /* ignore */ }
    }
    for (const [box, was] of state.touched) { try { if (box.isConnected) { setNativeValue(box, was || ''); n++; } } catch (e) { /* ignore */ } }
    state.originals.clear(); state.filledBy.clear(); state.radioOrig.clear(); state.touched.clear(); state.fillOrder = [];
    return { restored: n, stuck };
  }

  // Reverse mode: read what is already on the page (e.g. a Simplify / LinkedIn / Workday profile)
  // and report it with the profile key or question-bank id it corresponds to.
  function harvest() {
    const S = globalThis.APStandard;
    const metas = scan();
    const items = [];
    for (const meta of metas) {
      if (meta.kind === 'file') continue;
      if (M.isSensitive(meta)) continue;
      let value = meta.currentValue;
      if (meta.kind === 'checkbox') value = meta.currentValue === 'checked' ? 'yes' : '';
      value = String(value || '').trim();
      if (!value) continue;
      if (meta.kind !== 'select' && meta.kind !== 'radio' && meta.kind !== 'custom-select' && /^(select|choose|select one|select an option|—|--)/i.test(value)) continue;
      const rule = M.ruleDecision(meta, {});
      const std = S ? S.decide(meta, {}, {}, {}) : null;
      items.push({ id: meta.id, label: meta.label, question: meta.question || '', section: meta.section || '', kind: meta.kind, value, key: rule && !rule.skip ? rule.key : '', stdId: std ? std.id : '', essay: M.isEssayField(meta) });
    }
    return { url: location.href, host: location.hostname, items };
  }

  function getLearned() { return Array.from(state.learned.values()); }
  function setMode(mode) { state.mode = mode; return state.mode; }
  function scrollTo(id) {
    const entry = id === 'exp-by-hand' && state.byHandNode && state.byHandNode.isConnected ? { el: state.byHandNode } : state.fields.get(id);   // (the Work Experience entry to save)
    if (!entry) return false;
    try { entry.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); flash(entry.el); } catch (e) { /* ignore */ }
    return true;
  }

  // the label a box would get in a scan — for the card's "is this an application form?" check, which otherwise only
  // sees <label for> and aria labels (read-only: nothing is marked or remembered)
  function labelOf(el) {
    try { const kind = kindOf(el); if (!kind) return ''; return kind === 'radio' ? (groupLabel(el) || contextualLabel(el.closest('label') || el) || '') : labelFor(el, kind); } catch (e) { return ''; }
  }
  if (window === window.top) try { askFix(fixScope()); } catch (e) { /* the name you set is asked for when it is needed */ }
  window.__applyPilot = { alive: aliveRt, isBusy: () => !!state.fillingNow, filledAt: () => state.lastFillAt || 0, shown, labelOf, scan, scanAndFill, fillValues, insertText, insertAtCursor, undo, getContext, getLearned, harvest, setMode, scrollTo, startApplication, setCompany, cleanCompany, hasStartButton: () => !!findStartButton(), version: '1.0.0' };

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.target !== 'content') return;
      const fn = window.__applyPilot[msg.op];
      if (!fn) { sendResponse({ error: 'unknown op' }); return; }
      Promise.resolve().then(() => fn.apply(null, msg.args || [])).then(r => sendResponse({ result: r })).catch(e => sendResponse({ error: String(e) }));
      return true;
    });
  }
})();
