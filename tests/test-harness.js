/**
 * Minimal zero-dependency test harness compatible with both Node.js and Browsers.
 */

const suites = [];
let currentSuite = null;

export function describe(name, fn) {
  const suite = { name, tests: [] };
  suites.push(suite);
  currentSuite = suite;
  fn();
  currentSuite = null;
}

export function it(name, fn) {
  if (!currentSuite) {
    throw new Error('it() must be called inside describe()');
  }
  currentSuite.tests.push({ name, fn });
}

export function assert(condition, message = 'Assertion failed') {
  if (!condition) {
    throw new Error(message);
  }
}

export function assertEqual(actual, expected, message = '') {
  if (actual !== expected) {
    throw new Error(
      `${message ? message + ': ' : ''}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

export function assertGreater(actual, min, message = '') {
  if (!(actual > min)) {
    throw new Error(
      `${message ? message + ': ' : ''}Expected ${actual} to be greater than ${min}`
    );
  }
}

export function assertLess(actual, max, message = '') {
  if (!(actual < max)) {
    throw new Error(`${message ? message + ': ' : ''}Expected ${actual} to be less than ${max}`);
  }
}

export async function runAllTests() {
  const results = [];
  let passed = 0;
  let failed = 0;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  for (const suite of suites) {
    const suiteRes = { name: suite.name, tests: [] };
    for (const test of suite.tests) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        await test.fn();
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        suiteRes.tests.push({ name: test.name, ok: true, ms });
        passed++;
      } catch (err) {
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        suiteRes.tests.push({
          name: test.name,
          ok: false,
          ms,
          error: err instanceof Error ? err.message : String(err),
        });
        failed++;
      }
    }
    results.push(suiteRes);
  }

  const totalMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
  );
  return { passed, failed, total: passed + failed, totalMs, results };
}
