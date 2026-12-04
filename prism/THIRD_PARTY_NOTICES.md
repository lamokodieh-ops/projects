# Third-party notices

Prism's own code is under the MIT license in `LICENSE`. The files below come from other projects and keep their own
licenses.

## Shipped with the extension

**pdf.js** (`vendor/pdf.min.mjs`, `vendor/pdf.worker.min.mjs`)
Copyright Mozilla Foundation. Apache License 2.0. The license text is in `vendor/PDFJS-LICENSE`.
https://github.com/mozilla/pdf.js

**React Bits ports** (`ui/glass.js`, `ui/glass.css`, `ui/bits.js`, `ui/bits.css`)
Plain-JavaScript ports of components from React Bits by David Haz (GlassSurface, SpotlightCard, the MagicBento border
glow, CountUp and a few others). React Bits is licensed "MIT + Commons Clause": the components may be used as part of
an application, website or product, including a commercial one, and may not be sold, sublicensed or redistributed as
components themselves. They are included here as part of this application. If you reuse these four files outside
Prism, the React Bits license applies to them, not Prism's MIT license.
https://github.com/DavidHDev/react-bits

## Used only by the tests (`test/libs/`, `test/*.bundle.js`)

Builds of open-source component libraries, bundled so the form-widget tests run without a network. Each is under its
own license, included in or referenced by its bundle:

| Library | License |
| --- | --- |
| React, React DOM | MIT |
| MUI (Material UI and X date pickers), Ant Design, Mantine, Fluent UI | MIT |
| Radix UI, Headless UI, react-select, react-datepicker | MIT |
| React Aria Components | Apache-2.0 |
| Vue, Element Plus, Vuetify | MIT |
| Angular, Angular Material, zone.js | MIT |
| Shoelace | MIT |
| UI5 Web Components | Apache-2.0 |
| jQuery, Select2 | MIT |
| intl-tel-input, react-phone-number-input, react-phone-input-2, Inputmask, IMask | MIT |
| Cleave.js | Apache-2.0 |
| FilePond, Dropzone, Uppy, react-dropzone | MIT |
| Trix, TipTap | MIT |
| Quill | BSD-3-Clause |
| Day.js | MIT |

The sources the bundles are built from are in `test/widgets-src/`.

None of these are loaded by the extension itself.

## Names

Company and product names in tests, fixtures and comments (Greenhouse, Workday, Lever and so on) describe the forms a
rule was written for. Prism is not affiliated with or endorsed by any of them.
