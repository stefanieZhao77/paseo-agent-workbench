import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const support = new Set(['run-suite.mjs', 'test-setup.mjs', 'visual-snapshot.mjs']);
for (const test of readdirSync(new URL('.', import.meta.url)).sort()) {
  if (!test.endsWith('.mjs') || support.has(test)) continue;
  console.log(`\n=== ${test} ===`);
  const result = spawnSync(process.execPath, ['--import', './tests/test-setup.mjs', `./tests/${test}`], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    if (result.error) console.error(result.error);
    process.exit(result.status ?? 1);
  }
}
