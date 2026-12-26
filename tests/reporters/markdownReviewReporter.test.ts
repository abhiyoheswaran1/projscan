import { describe, expect, it } from 'vitest';
import { reportReviewMarkdown } from '../../src/reporters/markdownReviewReporter.js';
import { reportReviewMarkdown as reportReviewMarkdownFromMarkdownReporter } from '../../src/reporters/markdownReporter.js';
import { captureStdout, makeReviewReport } from './fixtures.js';

describe('markdownReviewReporter', () => {
  it('prints unavailable review reasons', async () => {
    const out = await captureStdout(() =>
      reportReviewMarkdown(makeReviewReport({ available: false, reason: 'git base unavailable' })),
    );

    expect(out).toContain('# PR Review');
    expect(out).toContain('> git base unavailable');
    expect(out).not.toContain('**Verdict:**');
  });

  it('prints review verdict, summary, changed files, cycles, functions, and dependencies', async () => {
    const out = await captureStdout(() => reportReviewMarkdown(makeReviewReport()));

    expect(out).toContain('# PR Review');
    expect(out).toContain('_base **main** (abc1234) → head **feature/review** (def9876)_');
    expect(out).toContain('**Verdict:** 🚫 BLOCK');
    expect(out).toContain('- Maximum changed-file risk score is 91.2.');
    expect(out).toContain('## Changed files');
    expect(out).toContain('| `src/core/review.ts` | modified | 91.2 | 22 | +5 |');
    expect(out).toContain('| `src/new.ts` | added | - | - | - |');
    expect(out).toContain('## New / expanded import cycles');
    expect(out).toContain('- **new** (2 files): `src/a.ts` → `src/b.ts`');
    expect(out).toContain('## Risky functions');
    expect(out).toContain('| `parseReview` | `src/core/review.ts`:L42 | 16 | jumped | 9 → 16 |');
    expect(out).toContain('| `newRisk` | `src/new.ts`:L3 | 10 | added | new |');
    expect(out).toContain('## Dependency changes');
    expect(out).toContain('### `package.json`');
    expect(out).toContain('- ➕ `agentloopkit@^0.47.1` (dev)');
    expect(out).toContain('- ➖ `old-tool@^1.0.0` (dep)');
    expect(out).toContain('- 🔄 `projscan`: `^4.2.0` → `^4.3.0` (dep)');
  });

  it('prints review and ok verdict labels', async () => {
    const reviewOut = await captureStdout(() =>
      reportReviewMarkdown(makeReviewReport({ verdict: 'review' })),
    );
    const okOut = await captureStdout(() =>
      reportReviewMarkdown(makeReviewReport({ verdict: 'ok' })),
    );

    expect(reviewOut).toContain('**Verdict:** 👀 REVIEW');
    expect(okOut).toContain('**Verdict:** ✅ OK');
  });

  it('keeps changed-file and risky-function output bounded', async () => {
    const changedFiles = Array.from({ length: 52 }, (_, index) => ({
      relativePath: `src/file-${index + 1}.ts`,
      status: 'modified' as const,
      riskScore: 100 - index,
      cyclomaticComplexity: index,
      cyclomaticDelta: index - 1,
      exportsAdded: 0,
      exportsRemoved: 0,
      importsAdded: 0,
      importsRemoved: 0,
    }));
    const riskyFunctions = Array.from({ length: 31 }, (_, index) => ({
      file: `src/risky-${index + 1}.ts`,
      name: `risk${index + 1}`,
      line: index + 1,
      endLine: index + 2,
      cyclomaticComplexity: 40 - index,
      baseCc: index,
      reason: 'crossed-threshold' as const,
    }));

    const out = await captureStdout(() =>
      reportReviewMarkdown(makeReviewReport({ changedFiles, riskyFunctions })),
    );

    expect(out).toContain('| `src/file-1.ts` | modified | 100.0 | 0 | -1 |');
    expect(out).toContain('| `src/file-50.ts` | modified | 51.0 | 49 | +48 |');
    expect(out).not.toContain('`src/file-51.ts`');
    expect(out).toContain('_... and 2 more files_');
    expect(out).toContain('| `risk1` | `src/risky-1.ts`:L1 | 40 | crossed-threshold | 0 → 40 |');
    expect(out).toContain(
      '| `risk30` | `src/risky-30.ts`:L30 | 11 | crossed-threshold | 29 → 11 |',
    );
    expect(out).not.toContain('`risk31`');
    expect(out).toContain('_... and 1 more risky function(s)_');
  });

  it('bounds cycles and per-manifest dependency changes with overflow notices', async () => {
    const newCycles = Array.from({ length: 22 }, (_, index) => ({
      classification: 'new' as const,
      files: [`src/c${index + 1}-a.ts`, `src/c${index + 1}-b.ts`],
      size: 2,
    }));
    const added = Array.from({ length: 32 }, (_, index) => ({
      name: `pkg-${index + 1}`,
      version: `^1.0.${index}`,
      kind: 'dep' as const,
    }));

    const out = await captureStdout(() =>
      reportReviewMarkdown(
        makeReviewReport({
          newCycles,
          dependencyChanges: [
            { workspace: '', manifestFile: 'package.json', added, removed: [], bumped: [] },
          ],
        }),
      ),
    );

    expect(out).toContain('`src/c20-a.ts`');
    expect(out).not.toContain('`src/c21-a.ts`');
    expect(out).toContain('_... and 2 more cycle(s)_');
    expect(out).toContain('`pkg-30@^1.0.29`');
    expect(out).not.toContain('`pkg-31@^1.0.30`');
    expect(out).toContain('_... and 2 more dependency change(s)_');
  });

  it('escapes Markdown/HTML/table-breaking characters in refs, paths, functions, and dependencies', async () => {
    const out = await captureStdout(() =>
      reportReviewMarkdown(
        makeReviewReport({
          base: { ref: 'main|`\n<script>', resolvedSha: 'abc1234' },
          head: { ref: 'feat/x|y`z\n<b>', resolvedSha: 'def5678' },
          summary: ['Summary | `code`\n<script>alert(1)</script>'],
          changedFiles: [
            {
              relativePath: 'src/a|b`c\n<img src=x>.ts',
              status: 'modified',
              riskScore: 10,
              cyclomaticComplexity: 5,
              cyclomaticDelta: 1,
              exportsAdded: 0,
              exportsRemoved: 0,
              importsAdded: 0,
              importsRemoved: 0,
            },
          ],
          newCycles: [{ classification: 'new', files: ['src/x|y`\n.ts'], size: 1 }],
          riskyFunctions: [
            {
              file: 'src/f|g`\n.ts',
              name: 'fn`|name\n<script>',
              line: 1,
              endLine: 5,
              cyclomaticComplexity: 20,
              baseCc: null,
              reason: 'jumped',
            },
          ],
          dependencyChanges: [
            {
              workspace: 'ws|1`\n<b>',
              manifestFile: 'packages/a|b`\n/package.json',
              added: [{ name: 'dep`1', version: '1.0.0|<script>\n', kind: 'dep' }],
              removed: [],
              bumped: [],
            },
          ],
        }),
      ),
    );

    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img src=x>');
    expect(out).toContain(
      '_base **main\\|&#96; &lt;script&gt;** (abc1234) → head **feat/x\\|y&#96;z &lt;b&gt;** (def5678)_',
    );
    expect(out).toContain('- Summary \\| &#96;code&#96; &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).toContain(
      '| `src/a\\|b&#96;c &lt;img src=x&gt;.ts` | modified | 10.0 | 5 | +1 |',
    );
    expect(out).toContain(
      '| `fn&#96;\\|name &lt;script&gt;` | `src/f\\|g&#96; .ts`:L1 | 20 | jumped | new |',
    );
    expect(out).toContain('### `packages/a\\|b&#96; /package.json` (ws\\|1&#96; &lt;b&gt;)');
    expect(out).toContain('- ➕ `dep&#96;1@1.0.0\\|&lt;script&gt; ` (dep)');
  });

  it('escapes unavailable review reason', async () => {
    const out = await captureStdout(() =>
      reportReviewMarkdown(
        makeReviewReport({
          available: false,
          reason: 'bad | reason `x`\n<script>alert(1)</script>',
        }),
      ),
    );

    expect(out).toContain(
      '> bad \\| reason &#96;x&#96; &lt;script&gt;alert(1)&lt;/script&gt;',
    );
  });

  it('preserves the markdownReporter re-export', () => {
    expect(reportReviewMarkdownFromMarkdownReporter).toBe(reportReviewMarkdown);
  });
});
