// Resume / cover letter / transcript upload widgets: FilePond (replaces the box with its own), Dropzone.js (its file box
// is hidden at the end of <body>, far from the label), Uppy's Dashboard and react-dropzone. Each widget's own file list is
// what window.__files() reports. The markup is in test/libs/uploads.html. Rebuild: see build.mjs
import * as FilePond from 'filepond';
import 'filepond/dist/filepond.min.css';
import Dropzone from 'dropzone';
import 'dropzone/dist/dropzone.css';
import Uppy from '@uppy/core';
import Dashboard from '@uppy/dashboard';
import '@uppy/core/dist/style.min.css';
import '@uppy/dashboard/dist/style.min.css';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useDropzone } from 'react-dropzone';

Dropzone.autoDiscover = false;
const pond = FilePond.create(document.getElementById('resume'), { storeAsFile: true, credits: false, labelIdle: 'Drag & drop your resume or <span class="filepond--label-action">Browse</span>' });
const dz = new Dropzone('#cover-dz', { url: '/upload', autoProcessQueue: false, maxFiles: 1, dictDefaultMessage: 'Drop your cover letter here or click to upload' });
const uppy = new Uppy({ autoProceed: false, restrictions: { maxNumberOfFiles: 1 } }).use(Dashboard, { inline: true, target: '#transcript-uppy', height: 220, proudlyDisplayPoweredByUppy: false, hideUploadButton: true });
let samples = [];
function Sample() {
  const [files, setFiles] = useState([]);
  const { getRootProps, getInputProps } = useDropzone({ onDrop: f => { samples = f; setFiles(f); } });
  return <div {...getRootProps({ className: 'rdz' })}><input {...getInputProps()} /><p>{files.length ? files.map(f => f.name).join(', ') : 'Drop a writing sample here, or click to select a file'}</p></div>;
}
createRoot(document.getElementById('sample-root')).render(<Sample />);
window.__files = () => ({ resume: pond.getFiles().map(f => f.filename), cover: dz.files.map(f => f.name), transcript: uppy.getFiles().map(f => f.name), sample: samples.map(f => f.name) });
document.getElementById('submitBtn').addEventListener('click', () => { window.__submitted = true; });
