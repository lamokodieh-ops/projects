/* Playwright, wherever it is installed: PLAYWRIGHT_PATH, this project's node_modules (npm install), or a global copy. */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw = null;
for (const id of [process.env.PLAYWRIGHT_PATH, 'playwright', '/opt/npm-tools/node_modules/playwright'].filter(Boolean)) {
  try { pw = require(id); break; } catch (e) { /* try the next place */ }
}
if (!pw) throw new Error('Playwright is not installed. Run "npm install" in the project folder, or set PLAYWRIGHT_PATH to a Playwright folder.');
export const chromium = pw.chromium;
export default pw;
