import { runAllTests } from './test-harness.js';
import './move-gen.test.js';
import './win-draw.test.js';
import './search.test.js';
import './solver-levels.test.js';

const summary = await runAllTests();

for (const suite of summary.results) {
  console.log(`\n${suite.name}`);
  for (const t of suite.tests) {
    const icon = t.ok ? 'PASS' : 'FAIL';
    console.log(`  [${icon}] ${t.name} (${t.ms}ms)`);
    if (!t.ok) {
      console.error(`         -> ${t.error}`);
    }
  }
}

console.log(
  `\nSummary: ${summary.passed}/${summary.total} passed, ${summary.failed} failed (${summary.totalMs}ms)`
);

if (summary.failed > 0) {
  process.exit(1);
}
