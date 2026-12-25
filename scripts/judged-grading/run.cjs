// Runs the judged grader:  node scripts/judged-grading/run.cjs <judge|score> [options]
// Loads .env.local, then runs judge.ts (TypeScript) through jiti.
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
jiti(path.join(__dirname, 'judge.ts'));
