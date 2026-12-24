// Runs the Capacitor command line: npm run cap -- sync android
// Capacitor 6 loads "tar" and "rimraf" in a way that their versions without known security holes no longer
// support (see "overrides" in package.json). This adds the missing piece. Remove it after moving to Capacitor 7.6 or later.
const { createRequire } = require('node:module');

const fromCli = createRequire(require.resolve('@capacitor/cli/package.json'));
for (const name of ['tar', 'rimraf']) {
  const library = fromCli(name);
  library.default ??= library;
}
fromCli('./bin/capacitor');
