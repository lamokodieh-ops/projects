// Rich-text boxes that application forms use for cover letters and long answers: Quill 2 (contenteditable .ql-editor),
// Tiptap 2 / ProseMirror, and Basecamp's Trix (<trix-editor contenteditable="">). Each editor's own document model is
// reported to window.__model, so a test sees what the site would submit — not just the DOM. The markup is in
// test/libs/richtext.html. Rebuild: see build.mjs
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import 'trix';
import 'trix/dist/trix.css';

window.__model = {};
const q = new Quill('#cover', { theme: 'snow', placeholder: 'Paste or write your cover letter…' });
q.on('text-change', () => { window.__model.cover = q.getText().trim(); });
new Editor({ element: document.querySelector('#why'), extensions: [StarterKit], editorProps: { attributes: { 'aria-labelledby': 'why-label' } }, onUpdate: ({ editor }) => { window.__model.why = editor.getText().trim(); } });
document.addEventListener('trix-change', e => { window.__model.info = e.target.editor.getDocument().toString().trim(); });
for (const id of ['first_name', 'last_name', 'email']) document.getElementById(id).addEventListener('input', e => { window.__model[id] = e.target.value; });
document.getElementById('submitBtn').addEventListener('click', () => { window.__submitted = true; });
