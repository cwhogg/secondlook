// Runs the knowledge-base build:  node scripts/specialty-kb/run.cjs <step> --specialty <name|all>
// Loads .env.local, then runs build.ts (TypeScript) through jiti.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
process.chdir(root);
for (const name of ['.env.local', '.env']) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^([A-Za-z_][A-Za-z_0-9]*)=(.*)$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const jiti = require('jiti')(__filename, { alias: { '@': root }, interopDefault: true });
jiti(path.join(__dirname, 'build.ts'));
