import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCodeGraph } from '../../src/core/codeGraph.js';
import { inspectFile } from '../../src/core/fileInspector.js';
import { reportReviewHtml } from '../../src/reporters/htmlReviewReporter.js';
import { reportReviewHtml as reportReviewHtmlFromHtmlReporter } from '../../src/reporters/htmlReporter.js';
import type { FileEntry } from '../../src/types.js';
import { captureStdout, makeReviewReport } from './fixtures.js';

async function inspectRepoSourceFile(rel: string) {
  const root = process.cwd();
  const abs = path.join(root, rel);
  const stat = await fs.stat(abs);
  const file: FileEntry = {
    relativePath: rel,
    absolutePath: abs,
    extension: path.extname(rel).toLowerCase(),
    sizeBytes: stat.size,
    directory: path.posix.dirname(rel),
  };
  const graph = await buildCodeGraph(root, [file]);
  return inspectFile(root, rel, { scan: { files: [file] }, issues: [], graph });
}

describe('reportReviewHtml', () => {
  it('is re-exported from the legacy HTML reporter boundary', () => {
    expect(reportReviewHtmlFromHtmlReporter).toBe(reportReviewHtml);

    const htmlReporterSource = readFileSync(
      new URL('../../src/reporters/htmlReporter.ts', import.meta.url),
      'utf-8',
    );
    expect(htmlReporterSource).toContain(
      "export { reportReviewHtml } from './htmlReviewReporter.js';",
    );
    expect(htmlReporterSource).not.toContain('function reportReviewHtml(');
  });

  it('renders unavailable review reports without other review sections', async () => {
    const out = await captureStdout(() =>
      reportReviewHtml(
        makeReviewReport({
          available: false,
          reason: 'base ref missing',
        }),
      ),
    );

    expect(out).toMatch(/^<!DOCTYPE html>/);
    expect(out).toContain('<h1>PR Review</h1>');
    expect(out).toContain('base ref missing');
    expect(out).not.toContain('<h2>Changed files</h2>');
  });

  it('renders verdict, changed files, cycles, risky functions, and dependency changes', async () => {
    const out = await captureStdout(() => reportReviewHtml(makeReviewReport()));

    expect(out).toContain('PR Review');
    expect(out).toContain('BLOCK');
    expect(out).toContain('Maximum changed-file risk score is 91.2.');
    expect(out).toContain('<h2>Changed files</h2>');
    expect(out).toContain('<code>src/core/review.ts</code>');
    expect(out).toContain('+5');
    expect(out).toContain('New / expanded cycles');
    expect(out).toContain('Risky functions');
    expect(out).toContain('Dependency changes');
    expect(out).toContain('agentloopkit');
  });

  it('renders all review verdict labels', async () => {
    await expect(
      captureStdout(() => reportReviewHtml(makeReviewReport({ verdict: 'block' }))),
    ).resolves.toContain('BLOCK');
    await expect(
      captureStdout(() => reportReviewHtml(makeReviewReport({ verdict: 'review' }))),
    ).resolves.toContain('REVIEW');
    await expect(
      captureStdout(() => reportReviewHtml(makeReviewReport({ verdict: 'ok' }))),
    ).resolves.toContain('OK');
  });

  it('keeps the review HTML entrypoint a small section orchestrator', async () => {
    const inspection = await inspectRepoSourceFile('src/reporters/htmlReviewReporter.ts');
    const renderer = inspection.functions?.find((fn) => fn.name === 'reportReviewHtml');

    expect(renderer).toBeDefined();
    expect(renderer!.cyclomaticComplexity).toBeLessThanOrEqual(4);
  });

  it('escapes untrusted review fields and allowlists CSS class tokens', async () => {
    const payload = '<script>alert("x\'&")</script>';
    const escaped = '&lt;script&gt;alert(&quot;x&#39;&amp;&quot;)&lt;/script&gt;';
    const report = makeReviewReport({
      base: { ref: payload, resolvedSha: '<b>"1234' },
      head: { ref: payload, resolvedSha: '<i>\'567' },
      verdict: 'block" onclick="evil' as 'block',
      summary: [payload],
      changedFiles: [
        {
          relativePath: payload,
          status: 'added" onmouseover="x' as 'added',
          riskScore: 10,
          cyclomaticComplexity: 5,
          cyclomaticDelta: 1,
          exportsAdded: 0,
          exportsRemoved: 0,
          importsAdded: 0,
          importsRemoved: 0,
        },
      ],
      newCycles: [
        {
          classification: 'new" onclick="x' as 'new',
          files: [payload],
          size: 1,
        },
      ],
      riskyFunctions: [
        {
          file: payload,
          name: payload,
          line: 1,
          endLine: 2,
          cyclomaticComplexity: 12,
          baseCc: null,
          reason: payload as 'added',
        },
      ],
      dependencyChanges: [
        {
          workspace: payload,
          manifestFile: payload,
          added: [{ name: payload, version: payload, kind: payload as 'dep' }],
          removed: [{ name: payload, version: payload, kind: payload as 'dev' }],
          bumped: [{ name: payload, from: payload, to: payload, kind: payload as 'dep' }],
        },
      ],
    });
    const out = await captureStdout(() => reportReviewHtml(report));
    expect(out).not.toContain(payload);
    expect(out).not.toContain('onclick="evil');
    expect(out).not.toContain('onmouseover="x');
    expect(out).not.toContain('<b>"1234');
    expect(out).not.toContain("<i>'567");
    expect(out).toContain('class="verdict-ok"');
    expect(out).toContain('&lt;b&gt;&quot;12');
    expect(out).toContain('&lt;i&gt;&#39;56');
    expect(out).toContain('<span class="tag">new&quot; onclick=&quot;x</span>');
    expect(out).toContain(escaped);
  });

  it('renders overflow notices for bounded review lists', async () => {
    const report = makeReviewReport({
      summary: Array.from({ length: 102 }, (_, i) => `s${i}`),
      changedFiles: Array.from({ length: 103 }, (_, i) => ({
        relativePath: `src/f${i}.ts`,
        status: 'modified' as const,
        riskScore: 1,
        cyclomaticComplexity: 1,
        cyclomaticDelta: 0,
        exportsAdded: 0,
        exportsRemoved: 0,
        importsAdded: 0,
        importsRemoved: 0,
      })),
      newCycles: Array.from({ length: 101 }, (_, i) => ({
        classification: 'new' as const,
        files: [`src/c${i}.ts`],
        size: 1,
      })),
      riskyFunctions: Array.from({ length: 54 }, (_, i) => ({
        file: `src/fn${i}.ts`,
        name: `fn${i}`,
        line: 1,
        endLine: 2,
        cyclomaticComplexity: 10,
        baseCc: null,
        reason: 'added' as const,
      })),
      dependencyChanges: Array.from({ length: 101 }, (_, i) => ({
        workspace: `pkg-${i}`,
        manifestFile: `packages/pkg-${i}/package.json`,
        added: [],
        removed: [],
        bumped: [],
      })),
    });
    const out = await captureStdout(() => reportReviewHtml(report));
    expect(out).toContain('… and 2 more item(s)');
    expect(out).toContain('… and 3 more file(s)');
    expect(out).toContain('… and 1 more cycle(s)');
    expect(out).toContain('… and 4 more function(s)');
    expect(out).toContain('… and 1 more manifest(s)');
  });
});
