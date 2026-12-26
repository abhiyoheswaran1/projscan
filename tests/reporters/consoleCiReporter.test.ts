import { describe, expect, it } from 'vitest';
import {
  formatIssueLocations,
  issueRemediation,
  toCiIssueDetail,
} from '../../src/reporters/ciIssueDetails.js';
import { reportCi } from '../../src/reporters/consoleCiReporter.js';
import { reportCi as reportCiFromConsoleReporter } from '../../src/reporters/consoleReporter.js';
import { captureStdout, makeIssue, stripAnsi } from './fixtures.js';

async function capturePlain(fn: () => void): Promise<string> {
  return stripAnsi(await captureStdout(fn));
}

describe('consoleCiReporter', () => {
  it('renders PASS with score, grade, counts, and threshold when score clears threshold', async () => {
    const out = await capturePlain(() => reportCi([], 50));

    expect(out).toContain('projscan:');
    expect(out).toContain('A (100/100)');
    expect(out).toContain('0 errors');
    expect(out).toContain('0 warnings');
    expect(out).toContain('0 info');
    expect(out).toContain('PASS');
    expect(out).toContain('(threshold: 50, failOn: warning)');
  });

  it('renders FAIL with pluralized counts and issue rows when score is below threshold', async () => {
    const issues = [
      makeIssue({ id: 'error-1', title: 'First error', severity: 'error' }),
      makeIssue({ id: 'warning-1', title: 'One warning', severity: 'warning' }),
      makeIssue({ id: 'warning-2', title: 'Second warning', severity: 'warning' }),
      makeIssue({ id: 'info-1', title: 'One info', severity: 'info' }),
    ];
    const out = await capturePlain(() => reportCi(issues, 100));

    expect(out).toContain('FAIL');
    expect(out).toContain('(threshold: 100, failOn: warning)');
    expect(out).toContain('1 error');
    expect(out).toContain('2 warnings');
    expect(out).toContain('1 info');
    expect(out).toContain('Score breakdown');
    expect(out).toContain('error: 1 x 20 = -20');
    expect(out).toContain('warning: 2 x 10 = -20');
    expect(out).toContain('info: 1 x 3 = -3');
    expect(out).toContain('First error');
    expect(out).toContain('One warning');
    expect(out).toContain('Second warning');
    expect(out).toContain('One info');
  });

  it('does not render issue rows when score clears threshold with issues present', async () => {
    const issues = [
      makeIssue({ id: 'warning-1', title: 'Hidden warning row', severity: 'warning' }),
    ];
    const out = await capturePlain(() => reportCi(issues, 0));

    expect(out).toContain('PASS');
    expect(out).toContain('1 warning');
    expect(out).not.toContain('Hidden warning row');
  });

  it('shows when failOn lets info-only findings pass despite a low score', async () => {
    const issues = Array.from({ length: 20 }, (_, index) =>
      makeIssue({ id: `info-${index}`, severity: 'info' }),
    );
    const out = await capturePlain(() => reportCi(issues, 70, 'warning'));

    expect(out).toContain('PASS');
    expect(out).toContain('(threshold: 70, failOn: warning)');
    expect(out).toContain('score is below threshold, but no warning-or-higher findings were found');
  });

  it('preserves the consoleReporter re-export', async () => {
    const out = await capturePlain(() => reportCiFromConsoleReporter([], 50));

    expect(out).toContain('PASS');
    expect(out).toContain('threshold: 50');
    expect(out).toContain('failOn: warning');
  });
});

describe('ciIssueDetails', () => {
  it('resolves issueRemediation fallbacks in priority order', () => {
    expect(
      issueRemediation(
        makeIssue({
          suggestedAction: { summary: 'Custom summary' },
          fixId: 'fix-1',
          fixAvailable: true,
        }),
      ),
    ).toBe('Custom summary');
    expect(issueRemediation(makeIssue({ fixId: 'fix-1', fixAvailable: true }))).toBe(
      'Run projscan fix --id fix-1.',
    );
    expect(issueRemediation(makeIssue({ fixAvailable: true }))).toBe(
      'A projscan fix is available for this issue.',
    );
    expect(issueRemediation(makeIssue({ fixAvailable: false }))).toBeUndefined();
  });

  it('prefers a location with a finite line number in toCiIssueDetail', () => {
    const detail = toCiIssueDetail(
      makeIssue({
        fixId: 'apply-me',
        locations: [
          { file: 'src/nan.ts', line: Number.NaN },
          { file: 'src/inf.ts', line: Number.POSITIVE_INFINITY },
          { file: 'src/real.ts', line: 12, column: 4 },
        ],
      }),
    );

    expect(detail.location).toEqual({ file: 'src/real.ts', line: 12, column: 4 });
    expect(detail.remediation).toBe('Run projscan fix --id apply-me.');
  });

  it('ignores non-finite line/column and omits column when line is missing', () => {
    const issue = makeIssue({
      locations: [
        { file: 'src/nan-line.ts', line: Number.NaN, column: 5 },
        { file: 'src/inf-col.ts', line: 10, column: Number.POSITIVE_INFINITY },
        { file: 'src/col-only.ts', column: 8 },
        { file: 'src/ok.ts', line: 3, column: 2 },
      ],
    });

    expect(formatIssueLocations(issue)).toBe(
      'src/nan-line.ts, src/inf-col.ts:10, src/col-only.ts, src/ok.ts:3:2',
    );
  });

  it('formats overflow and non-positive or non-finite maxLocations cleanly', () => {
    const issue = makeIssue({
      locations: [
        { file: 'src/a.ts', line: 1 },
        { file: 'src/b.ts', line: 2 },
        { file: 'src/c.ts', line: 3 },
      ],
    });

    expect(formatIssueLocations(issue, 2)).toBe('src/a.ts:1, src/b.ts:2 (+1 more)');
    expect(formatIssueLocations(issue, 0)).toBe('(+3 more)');
    expect(formatIssueLocations(issue, -2)).toBe('(+3 more)');
    expect(formatIssueLocations(issue, Number.NaN)).toBe('(+3 more)');
    expect(formatIssueLocations(issue, Number.POSITIVE_INFINITY)).toBe('(+3 more)');
    expect(formatIssueLocations(makeIssue({ locations: [] }), 0)).toBeUndefined();
  });
});
