// The profile the unit tests read: test/fixtures/seed.json (a made-up applicant) when it exists, else data/seed.json.
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..');
const fixture = path.join(root, 'test', 'fixtures', 'seed.json');
module.exports = fs.existsSync(fixture) ? fixture : path.join(root, 'data', 'seed.json');
