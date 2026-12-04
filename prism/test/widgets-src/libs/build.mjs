// Rebuilds the component-library fixtures in test/libs/ (only needed after editing a source in this folder).
//   1. In an empty folder outside the repo:
//      npm i react@18.3.1 react-dom@18.3.1 antd@5.29.3 @fluentui/react-components@9.74.10 @mantine/core@7.17.8 \
//        @mantine/dates@7.17.8 dayjs@1.11.23 react-aria-components@1.22.1 vue@3.5.44 element-plus@2.14.7 vuetify@3.13.7 \
//        @shoelace-style/shoelace@2.20.1 @ui5/webcomponents@2.27.2 quill@2.0.3 @tiptap/core@2.27.3 \
//        @tiptap/starter-kit@2.27.3 @tiptap/pm@2.27.3 trix@2.1.19 esbuild@0.28.2 \
//        @angular/{core,common,compiler,platform-browser,forms,animations}@20.3.34 @angular/material@20.2.14 @angular/cdk@20.2.14 \
//        zone.js@0.15.1 rxjs@7.8.2 tslib@2.8.1 imask@7.6.1 cleave.js@1.6.0 inputmask@5.0.10 filepond@4.32.12 dropzone@6.3.5 \
//        @uppy/core@4.5.3 @uppy/dashboard@4.4.3 react-dropzone@14.4.1
//   2. node test/widgets-src/libs/build.mjs <that folder> [name …]
// Library licence notices are kept at the end of each bundle (--legal-comments=eof).
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const deps = path.resolve(process.argv[2] || '.');
const esbuild = createRequire(path.join(deps, 'package.json'))('esbuild');
const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.resolve(here, '../../libs');
const only = process.argv.slice(3);
const entries = fs.readdirSync(here).filter(f => /\.(jsx|js|ts)$/.test(f) && f !== 'build.mjs').filter(f => !only.length || only.includes(f.replace(/\.\w+$/, '')));
for (const f of entries) {
  const name = f.replace(/\.\w+$/, '');
  await esbuild.build({
    entryPoints: [path.join(here, f)], bundle: true, minify: true, format: 'iife', target: 'chrome120', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
    alias: { vue: 'vue/dist/vue.esm-bundler.js' },   // the Vue fixtures use in-DOM templates, which need Vue's runtime compiler
    nodePaths: [path.join(deps, 'node_modules')], loader: { '.css': 'css', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl' },
    conditions: ['style'],                          // CSS files exported under the "style" condition (Angular Material themes)
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },   // Angular's decorators, compiled just-in-time in the page
    legalComments: 'eof', outfile: path.join(out, name + '.bundle.js'), logLevel: 'warning'
  });
  const sz = f => fs.existsSync(f) ? (fs.statSync(f).size / 1024).toFixed(0) + ' KB' : '-';
  console.log(name.padEnd(10), sz(path.join(out, name + '.bundle.js')), 'css', sz(path.join(out, name + '.bundle.css')));
}
