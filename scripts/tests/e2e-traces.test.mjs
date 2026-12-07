// A failed end-to-end test leaves something to read: Playwright keeps its trace and a
// screenshot, and the e2e workflow (CI's and Nightly's alike) uploads them on failure.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parse } from 'yaml';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const workflow = (file) => parse(read(`.github/workflows/${file}`));

describe('[NFR-FE-07] end-to-end failures keep their trace', () => {
  it('[NFR-FE-07] Playwright keeps the trace and a screenshot of a failed test', () => {
    const config = read('frontend/playwright.config.ts');
    assert.match(config, /trace:\s*'retain-on-failure'/);
    assert.match(config, /screenshot:\s*'only-on-failure'/);
  });

  it('[NFR-FE-07] the e2e workflow uploads test-results on failure, outside the reports-* names', () => {
    const steps = workflow('e2e.yml').jobs.e2e.steps;
    const upload = steps.find(
      (step) =>
        String(step.uses ?? '').startsWith('actions/upload-artifact@') &&
        String(step.with?.path ?? '').includes('frontend/test-results'),
    );
    assert.ok(upload, 'no step uploads frontend/test-results');
    assert.equal(upload.if, 'failure()');
    // The traceability check reads every reports-* artifact as a test report.
    assert.doesNotMatch(String(upload.with.name), /^reports-/);
  });

  it('[NFR-FE-07] CI and Nightly both run the end-to-end tests through that workflow', () => {
    for (const file of ['ci.yml', 'nightly.yml']) {
      const jobs = Object.values(workflow(file).jobs);
      assert.ok(
        jobs.some((job) => job.uses === './.github/workflows/e2e.yml'),
        `${file} does not call e2e.yml`,
      );
    }
  });

  it('[NFR-FE-07] CI and Nightly run the end-to-end tests on Chromium only (ADR-0018)', () => {
    for (const file of ['ci.yml', 'nightly.yml']) {
      const e2e = Object.values(workflow(file).jobs).filter(
        (job) => job.uses === './.github/workflows/e2e.yml',
      );
      for (const job of e2e) assert.equal(job.with?.browsers, 'chromium', file);
    }
  });
});
