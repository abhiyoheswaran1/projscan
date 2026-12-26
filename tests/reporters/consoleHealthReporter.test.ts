import { describe, it, expect } from 'vitest';
import {
  reportHealth,
  type ReportHealthOptions,
} from '../../src/reporters/consoleHealthReporter.js';
import { reportHealth as reportHealthFromConsoleReporter } from '../../src/reporters/consoleReporter.js';
import { printScoreBreakdown } from '../../src/reporters/scoreBreakdownReporter.js';
import type { ScoreBreakdown } from '../../src/types.js';
import { captureStdout, makeIssue, stripAnsi } from './fixtures.js';

async function capturePlain(fn: () => void): Promise<string> {
  return stripAnsi(await captureStdout(fn));
}

describe('consoleHealthReporter', () => {
  it('renders score, issue summary, details, suggestions, and next commands', async () => {
    const issues = [
      makeIssue({
        id: 'error-one',
        severity: 'error',
        title: 'Broken build',
        description: 'Build command exits non-zero.',
        suggestedAction: { summary: 'Run the build locally' },
      }),
      makeIssue({
        id: 'warning-one',
        severity: 'warning',
        title: 'Missing docs',
        description: 'No guide found.',
        fixAvailable: true,
        fixId: 'add-guide',
      }),
      makeIssue({
        id: 'info-one',
        severity: 'info',
        title: 'Nice-to-have',
        description: 'Consider adding examples.',
      }),
    ];

    const out = await capturePlain(() => reportHealth(issues, 500));

    expect(out).toContain('Project Health Report');
    expect(out).toContain('Health Score');
    expect(out).toMatch(/\d+\/100/);
    expect(out).toContain('Score breakdown');
    expect(out).toContain('error: 1 x 20 = -20');
    expect(out).toContain('warning: 1 x 10 = -10');
    expect(out).toContain('info: 1 x 3 = -3');
    expect(out).toContain('1 error');
    expect(out).toContain('1 warning');
    expect(out).toContain('1 info');
    expect(out).toContain('500ms');
    expect(out).toContain('Broken build');
    expect(out).toContain('Build command exits non-zero.');
    expect(out).toContain('Run the build locally');
    expect(out).toContain('projscan fix-suggest error-one');
    expect(out).toContain('Recommendations');
    expect(out).toContain('Fix: Missing docs');
    expect(out).toContain('projscan fix');
    expect(out).toContain('Next best commands');
    expect(out).toContain('projscan preflight --mode before_edit --format json');
    expect(out).toContain('projscan bug-hunt --format json');
    expect(out).toContain('projscan recipes');
  });

  it('shows the healthy message and exits early when no issues are present', async () => {
    const out = await capturePlain(() => reportHealth([]));

    expect(out.toLowerCase()).toContain('no issues detected');
    expect(out).not.toContain('Issues Detected');
    expect(out).not.toContain('Next best commands');
  });

  it('accepts options objects and renders stable-rule memory guidance', async () => {
    const options: ReportHealthOptions = { scanTimeMs: 321, stableRuleCount: 2 };
    const out = await capturePlain(() => reportHealth([makeIssue()], options));

    expect(out).toContain('321ms');
    expect(out).toContain('2 rules have been open');
    expect(out).toContain('projscan memory stable');
  });

  it('preserves the consoleReporter re-export for existing callers', async () => {
    const out = await capturePlain(() =>
      reportHealthFromConsoleReporter([makeIssue()], { stableRuleCount: 1 }),
    );

    expect(out).toContain('Project Health Report');
    expect(out).toContain('1 rule has been open');
  });

  it('omits non-finite or negative scanTimeMs and non-finite stableRuleCount', async () => {
    const nanOut = await capturePlain(() =>
      reportHealth([makeIssue()], { scanTimeMs: Number.NaN, stableRuleCount: Number.NaN }),
    );
    const negOut = await capturePlain(() =>
      reportHealth([makeIssue()], { scanTimeMs: -1, stableRuleCount: 0 }),
    );
    const infOut = await capturePlain(() =>
      reportHealth([makeIssue()], {
        scanTimeMs: Number.POSITIVE_INFINITY,
        stableRuleCount: Number.POSITIVE_INFINITY,
      }),
    );

    for (const out of [nanOut, negOut, infOut]) {
      expect(out).not.toContain('Scanned in');
      expect(out).not.toContain('projscan memory stable');
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('Infinity');
    }
  });
});

describe('printScoreBreakdown', () => {
  const baseBreakdown: ScoreBreakdown = {
    baseScore: 100,
    finalScore: 80,
    grade: 'B',
    totalPenalty: 20,
    uncappedPenalty: 20,
    bySeverity: {
      error: { count: 1, weight: 20, penalty: 20 },
      warning: { count: 0, weight: 10, penalty: 0 },
      info: { count: 0, weight: 3, penalty: 0 },
    },
    byCategory: [{ category: 'architecture', count: 1, penalty: 20 }],
  };

  it('returns without printing for undefined, 0, and non-finite uncappedPenalty', async () => {
    expect(await capturePlain(() => printScoreBreakdown(undefined))).toBe('');
    expect(await capturePlain(() => printScoreBreakdown({ ...baseBreakdown, uncappedPenalty: 0 }))).toBe('');
    expect(
      await capturePlain(() => printScoreBreakdown({ ...baseBreakdown, uncappedPenalty: Number.NaN })),
    ).toBe('');
    expect(
      await capturePlain(() =>
        printScoreBreakdown({ ...baseBreakdown, uncappedPenalty: Number.POSITIVE_INFINITY }),
      ),
    ).toBe('');
  });

  it('prints capped penalty breakdowns and skips undefined severity entries', async () => {
    const breakdown: ScoreBreakdown = {
      ...baseBreakdown,
      finalScore: 0,
      grade: 'F',
      totalPenalty: 100,
      uncappedPenalty: 140,
      bySeverity: {
        error: { count: 7, weight: 20, penalty: 140 },
        warning: undefined as unknown as ScoreBreakdown['bySeverity']['warning'],
        info: { count: 0, weight: 3, penalty: 0 },
      },
      byCategory: [
        { category: 'security', count: 7, penalty: 140 },
        { category: 'style', count: 0, penalty: 0 },
      ],
    };

    const out = await capturePlain(() => printScoreBreakdown(breakdown));

    expect(out).toContain('Score breakdown: 100 - 100 penalty = 0');
    expect(out).toContain('error: 7 x 20 = -140');
    expect(out).toContain('categories: security -140');
    expect(out).not.toContain('style');
  });
});
