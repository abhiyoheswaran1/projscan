import { describe, expect, it } from 'vitest';
import { reportAnalysisMarkdown } from '../../src/reporters/markdownAnalysisReporter.js';
import { reportAnalysisMarkdown as reportAnalysisMarkdownFromMarkdownReporter } from '../../src/reporters/markdownReporter.js';
import { captureStdout, makeAnalysisReport, makeIssue } from './fixtures.js';

describe('markdownAnalysisReporter', () => {
  it('is re-exported from markdownReporter to preserve the public reporter API', () => {
    expect(reportAnalysisMarkdownFromMarkdownReporter).toBe(reportAnalysisMarkdown);
  });

  it('renders the project table with optional frameworks and dependency summary', async () => {
    const out = await captureStdout(() => reportAnalysisMarkdown(makeAnalysisReport()));

    expect(out).toContain('# ProjScan Project Report');
    expect(out).toContain('## Project');
    expect(out).toContain('| Field | Value |');
    expect(out).toContain('| Language | TypeScript |');
    expect(out).toContain('| Frameworks | React |');
    expect(out).toContain('| Dependencies | 5 prod, 3 dev |');
    expect(out).toContain('| Files | 42 |');
    expect(out).toContain('| Scan Time | 123ms |');
  });

  it('renders path-safe report controls metadata when supplied', async () => {
    const out = await captureStdout(() =>
      reportAnalysisMarkdown(makeAnalysisReport({ issues: [] }), {
        active: true,
        scopeCount: 1,
        redactPaths: true,
        pathLabelFormat: 'redacted-path-N',
      }),
    );

    expect(out).toContain('> Report controls: active; scopes: 1; path redaction: redacted-path-N.');
    expect(out).not.toContain('src/private');
  });

  it('omits optional framework, dependency, language, and issue sections when absent', async () => {
    const out = await captureStdout(() =>
      reportAnalysisMarkdown(
        makeAnalysisReport({
          frameworks: { frameworks: [], buildTools: [], packageManager: 'unknown' },
          dependencies: null,
          languages: { primary: 'Unknown', languages: {} },
          issues: [],
        }),
      ),
    );

    expect(out).not.toContain('| Frameworks |');
    expect(out).not.toContain('| Dependencies |');
    expect(out).not.toContain('## Languages');
    expect(out).not.toContain('## Issues');
  });

  it('sorts language rows by file count and renders the first ten', async () => {
    const languageNames = [
      'Lang7',
      'Lang1',
      'Lang11',
      'Lang3',
      'Lang9',
      'Lang12',
      'Lang5',
      'Lang2',
      'Lang10',
      'Lang4',
      'Lang8',
      'Lang6',
    ];
    const out = await captureStdout(() =>
      reportAnalysisMarkdown(
        makeAnalysisReport({
          languages: {
            primary: 'Lang12',
            languages: Object.fromEntries(
              languageNames.map((name) => {
                const rank = Number(name.replace('Lang', ''));
                const fileCount = 13 - rank;
                return [
                  name,
                  { name, fileCount, percentage: fileCount * 4, extensions: [`.l${rank}`] },
                ];
              }),
            ),
          },
          issues: [],
        }),
      ),
    );

    const rows = Array.from({ length: 10 }, (_, index) => {
      const rank = index + 1;
      return `| Lang${rank} | ${13 - rank} | ${((13 - rank) * 4).toFixed(1)}% |`;
    });

    expect(out).toContain('## Languages');
    for (let index = 0; index < rows.length - 1; index++) {
      expect(out.indexOf(rows[index])).toBeLessThan(out.indexOf(rows[index + 1]));
    }
    expect(out).not.toContain('| Lang11 | 2 | 8.0% |');
    expect(out).not.toContain('| Lang12 | 1 | 4.0% |');
    expect(out).toContain('_... and 2 more language(s)_');
  });

  it('escapes table cells and sanitizes HTML/newlines in issues while preserving backticks', async () => {
    const out = await captureStdout(() =>
      reportAnalysisMarkdown(
        makeAnalysisReport({
          languages: {
            primary: 'TS | `x`\n<script>&',
            languages: {
              weird: {
                name: 'Lang | `y`\n<b>',
                fileCount: 1,
                percentage: 100,
                extensions: ['.w'],
              },
            },
          },
          frameworks: {
            frameworks: [{ name: 'Fw | `z`\n<i>&', category: 'frontend', confidence: 'high' }],
            buildTools: [],
            packageManager: 'npm',
          },
          issues: [
            makeIssue({
              id: 'xss',
              severity: 'warning',
              title: 'Bad\n<script>title</script>',
              description: 'Use `safe()` instead of\n<script>alert(1)</script>.',
            }),
          ],
        }),
      ),
    );

    expect(out).not.toContain('<script>');
    expect(out).toContain('| Language | TS \\| &#96;x&#96; &lt;script&gt;&amp; |');
    expect(out).toContain('| Frameworks | Fw \\| &#96;z&#96; &lt;i&gt;&amp; |');
    expect(out).toContain('| Lang \\| &#96;y&#96; &lt;b&gt; | 1 | 100.0% |');
    expect(out).toContain(
      '- ⚠️ **Bad &lt;script&gt;title&lt;/script&gt;**: Use `safe()` instead of &lt;script&gt;alert(1)&lt;/script&gt;.',
    );
  });

  it('renders issue bullets with severity icons', async () => {
    const out = await captureStdout(() =>
      reportAnalysisMarkdown(
        makeAnalysisReport({
          issues: [
            makeIssue({ id: 'e', severity: 'error', title: 'Err', description: 'Error details.' }),
            makeIssue({
              id: 'w',
              severity: 'warning',
              title: 'Warn',
              description: 'Warning details.',
            }),
            makeIssue({ id: 'i', severity: 'info', title: 'Inf', description: 'Info details.' }),
          ],
        }),
      ),
    );

    expect(out).toContain('## Issues');
    expect(out).toContain('- ❌ **Err**: Error details.');
    expect(out).toContain('- ⚠️ **Warn**: Warning details.');
    expect(out).toContain('- ℹ️ **Inf**: Info details.');
  });
});
