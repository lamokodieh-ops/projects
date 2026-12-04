/* Prism — a small probe for the frames inside a page (ads, video players, chat widgets, embedded application forms).
   The whole of Prism (about 700 KB of script) used to load into every one of those frames: about 0.8 MB of memory
   and several milliseconds of work per ad frame, on every page you open. Now only this probe does, and Prism itself
   loads into a frame when that frame has a form: straight away if it has one, as soon as one appears, or when you
   click into a field there. The page's own top frame still loads Prism directly (manifest.json). */
(function () {
  'use strict';
  if (window.top === window) return;                                 // the page itself: Prism is already there
  const alive = () => { try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  if (window.__applyPilot && window.__applyPilot.alive && window.__applyPilot.alive()) return;
  if (window.__apProbe && window.__apProbe.alive && window.__apProbe.alive()) return;   // (a probe left by an older version is dead)
  window.__apProbe = { alive };

  // fields a person fills in: not hidden inputs, not buttons
  const FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="radiogroup"], [role="checkbox"]';
  let asked = false, mo = null, timer = 0, last = 0;
  function load() {
    if (asked || !alive()) return;
    asked = true;
    try { if (mo) mo.disconnect(); } catch (e) { /* ignore */ }
    document.removeEventListener('focusin', onFocus, true);
    try { chrome.runtime.sendMessage({ type: 'frame.load' }, () => void chrome.runtime.lastError); } catch (e) { /* the extension was reloaded */ }
  }
  function hasForm() { try { return !!document.querySelector(FIELDS); } catch (e) { return false; } }
  function check() { timer = 0; last = Date.now(); if (hasForm()) load(); }
  function onFocus(e) { const t = e.composedPath ? e.composedPath()[0] : e.target; if (t && t.matches && t.matches(FIELDS)) load(); }   // (a field inside a web component, too)
  if (hasForm()) { load(); return; }
  document.addEventListener('focusin', onFocus, true);
  // a form that appears later (a widget that renders after load, the next step of a flow): looked for at most every
  // 800 ms while the frame changes, which costs an ad frame next to nothing
  try {
    mo = new MutationObserver(() => { if (asked || timer) return; timer = setTimeout(check, Math.max(0, 800 - (Date.now() - last))); });
    mo.observe(document.documentElement || document, { childList: true, subtree: true });
  } catch (e) { /* no observer: the focus check still works */ }
})();
