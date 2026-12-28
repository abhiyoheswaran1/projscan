import { describe, it, expect } from 'vitest';
import { calculateScore, badgeUrl, badgeMarkdown } from '../../src/utils/scoreCalculator.js';
import type { Issue } from '../../src/types.js';

function makeIssue(
  severity: 'error' | 'warning' | 'info',
  category = 'test',
  id?: string,
): Issue {
  return {
    id: id ?? `test-${severity}`,
    title: `Test ${severity}`,
    description: `A test ${severity}`,
    severity,
    category,
    fixAvailable: false,
  };
}

describe('calculateScore', () => {
  it('returns A (100) for zero issues', () => {
    const result = calculateScore([]);
    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
  });

  it('deducts 20 points per error (uncapped)', () => {
    const result = calculateScore([makeIssue('error')]);
    expect(result.score).toBe(80);
    expect(result.grade).toBe('B');
  });

  it('deducts 10 points per warning and caps total warning penalty at 25', () => {
    expect(calculateScore([makeIssue('warning'), makeIssue('warning')])).toMatchObject({
      score: 80,
      grade: 'B',
    });
    const three = calculateScore(
      Array.from({ length: 3 }, (_, i) => makeIssue('warning', 'test', `warn-${i}`)),
    );
    expect(three.score).toBe(75);
    expect(three.grade).toBe('C');
    expect(three.scoreBreakdown?.bySeverity.warning).toEqual({
      count: 3,
      weight: 10,
      penalty: 25,
      cap: 25,
    });

    const five = calculateScore(
      Array.from({ length: 5 }, (_, i) => makeIssue('warning', 'test', `warn-${i}`)),
    );
    expect(five.score).toBe(75);
    expect(five.grade).toBe('C');
    expect(five.scoreBreakdown?.bySeverity.warning).toEqual({
      count: 5,
      weight: 10,
      penalty: 25,
      cap: 25,
    });
  });

  it('deducts 3 points for first info of a rule family, 1 per repeat, capped at 15', () => {
    expect(calculateScore([makeIssue('info', 'test', 'rule-a')])).toMatchObject({
      score: 97,
      grade: 'A',
    });

    const distinctFour = calculateScore([
      makeIssue('info', 'test', 'missing-editorconfig'),
      makeIssue('info', 'test', 'rule-a'),
      makeIssue('info', 'test', 'rule-b'),
      makeIssue('info', 'test', 'rule-c'),
    ]);
    expect(distinctFour.score).toBe(88);
    expect(distinctFour.grade).toBe('B');
    expect(distinctFour.scoreBreakdown?.bySeverity.info.cap).toBeUndefined();

    const repeatedExports = calculateScore([
      makeIssue('info', 'dead-code', 'unused-exports-a.ts'),
      makeIssue('info', 'dead-code', 'unused-exports-b.ts'),
      makeIssue('info', 'dead-code', 'unused-exports-c.ts'),
      makeIssue('info', 'dead-code', 'unused-exports-d.ts'),
    ]);
    expect(repeatedExports.score).toBe(94);
    expect(repeatedExports.grade).toBe('A');
    expect(repeatedExports.scoreBreakdown?.bySeverity.info).toEqual({
      count: 4,
      weight: 3,
      penalty: 6,
    });

    const eightyFive = calculateScore(
      Array.from({ length: 85 }, (_, i) => makeIssue('info', 'dead-code', `unused-exports-${i}.ts`)),
    );
    expect(eightyFive.score).toBe(85);
    expect(eightyFive.grade).toBe('B');
    expect(eightyFive.scoreBreakdown?.bySeverity.info).toEqual({
      count: 85,
      weight: 3,
      penalty: 15,
      cap: 15,
    });
  });

  it('matches baseframelabs.com scenarios and reserves grade F for projects with errors', () => {
    // 0E / 5W / 85I -> 100 - 25 - 15 = 60 (D)
    const beforeFix = calculateScore([
      ...Array.from({ length: 5 }, (_, i) => makeIssue('warning', 'quality', `w-${i}`)),
      ...Array.from({ length: 85 }, (_, i) =>
        makeIssue('info', 'dead-code', `unused-exports-file-${i}.ts`),
      ),
    ]);
    expect(beforeFix).toMatchObject({ score: 60, grade: 'D' });

    // 0E / 5W / 6I (3 unused-exports + 3 distinct) -> 100 - 25 - (3+1+1 + 3+3+3) = 61 (D)
    const afterAliasFix = calculateScore([
      ...Array.from({ length: 5 }, (_, i) => makeIssue('warning', 'quality', `w-${i}`)),
      makeIssue('info', 'dead-code', 'unused-exports-a.ts'),
      makeIssue('info', 'dead-code', 'unused-exports-b.ts'),
      makeIssue('info', 'dead-code', 'unused-exports-c.ts'),
      makeIssue('info', 'style', 'missing-editorconfig'),
      makeIssue('info', 'deps', 'unused-dependency-foo'),
      makeIssue('info', 'docs', 'missing-contributing'),
    ]);
    expect(afterAliasFix).toMatchObject({ score: 61, grade: 'D' });

    // 0E / 2W / 3 distinct I -> 100 - 20 - 9 = 71 (C)
    const afterAllFixes = calculateScore([
      makeIssue('warning', 'quality', 'w-1'),
      makeIssue('warning', 'quality', 'w-2'),
      makeIssue('info', 'style', 'rule-alpha'),
      makeIssue('info', 'style', 'rule-beta'),
      makeIssue('info', 'style', 'rule-gamma'),
    ]);
    expect(afterAllFixes).toMatchObject({ score: 71, grade: 'C' });

    // 1E / 3W / 5 distinct I -> 100 - 20 - 25 - 15 = 40 (F)
    const withError = calculateScore([
      makeIssue('error', 'security', 'secret-1'),
      ...Array.from({ length: 3 }, (_, i) => makeIssue('warning', 'quality', `w-${i}`)),
      makeIssue('info', 'style', 'info-alpha'),
      makeIssue('info', 'style', 'info-beta'),
      makeIssue('info', 'style', 'info-gamma'),
      makeIssue('info', 'style', 'info-delta'),
      makeIssue('info', 'style', 'info-epsilon'),
    ]);
    expect(withError).toMatchObject({ score: 40, grade: 'F' });

    // Zero-error invariant: even extreme warning + info counts stay >= 60 (D)
    const extremeZeroErrors = calculateScore([
      ...Array.from({ length: 20 }, (_, i) => makeIssue('warning', 'quality', `w-${i}`)),
      ...Array.from({ length: 100 }, (_, i) => makeIssue('info', 'style', `rule-${i}-x`)),
    ]);
    expect(extremeZeroErrors).toMatchObject({ score: 60, grade: 'D' });
  });

  it('returns F for multiple errors and never goes below 0', () => {
    const issues = [makeIssue('error'), makeIssue('error'), makeIssue('error')];
    expect(calculateScore(issues)).toMatchObject({ score: 40, grade: 'F' });

    const tenErrors = Array.from({ length: 10 }, () => makeIssue('error'));
    expect(calculateScore(tenErrors)).toMatchObject({ score: 0, grade: 'F' });
  });

  it('returns correct counts', () => {
    const issues = [makeIssue('error'), makeIssue('warning'), makeIssue('info'), makeIssue('info')];
    const result = calculateScore(issues);
    expect(result.errors).toBe(1);
    expect(result.warnings).toBe(1);
    expect(result.infos).toBe(2);
  });

  it('assigns exact grade boundaries', () => {
    expect(calculateScore([makeIssue('warning')])).toMatchObject({ score: 90, grade: 'A' });
    expect(
      calculateScore([
        makeIssue('info', 't', 'rule-alpha'),
        makeIssue('info', 't', 'rule-beta'),
        makeIssue('info', 't', 'rule-gamma'),
        makeIssue('info', 't', 'rule-delta'),
      ]),
    ).toMatchObject({ score: 88, grade: 'B' });
    expect(calculateScore([makeIssue('error')])).toMatchObject({ score: 80, grade: 'B' });
    expect(calculateScore([makeIssue('error'), makeIssue('info')])).toMatchObject({
      score: 77,
      grade: 'C',
    });
    expect(
      calculateScore([
        makeIssue('warning', 't', 'w-1'),
        makeIssue('warning', 't', 'w-2'),
        makeIssue('warning', 't', 'w-3'),
        makeIssue('info', 't', 'i-alpha'),
      ]),
    ).toMatchObject({ score: 72, grade: 'C' });
    expect(
      calculateScore([
        makeIssue('warning', 't', 'w-1'),
        makeIssue('info', 't', 'r-alpha'),
        makeIssue('info', 't', 'r-beta'),
        makeIssue('info', 't', 'r-gamma'),
        makeIssue('info', 't', 'r-delta'),
        makeIssue('info', 't', 'r-epsilon'),
        makeIssue('info', 't', 'r-zeta'),
        makeIssue('info', 't', 'r-eta'),
      ]),
    ).toMatchObject({ score: 75, grade: 'C' });
    expect(calculateScore([makeIssue('error'), makeIssue('error')])).toMatchObject({
      score: 60,
      grade: 'D',
    });
    expect(
      calculateScore([makeIssue('error'), makeIssue('error'), makeIssue('info')]),
    ).toMatchObject({ score: 57, grade: 'F' });
  });

  it('caps totalPenalty at 100 when uncappedPenalty exceeds 100', () => {
    const issues = Array.from({ length: 6 }, () => makeIssue('error'));
    const result = calculateScore(issues);
    expect(result.score).toBe(0);
    expect(result.grade).toBe('F');
    expect(result.scoreBreakdown?.totalPenalty).toBe(100);
    expect(result.scoreBreakdown?.uncappedPenalty).toBe(120);
  });

  it('falls back to uncategorized for empty category and avoids NaN for unknown severities', () => {
    const issues: Issue[] = [
      { ...makeIssue('warning', ''), category: '' },
      { ...makeIssue('info', 'runtime', 'r-1'), severity: 'critical' as Issue['severity'] },
      { ...makeIssue('info', 'proto', 'r-2'), severity: 'toString' as Issue['severity'] },
    ];
    const result = calculateScore(issues);
    expect(result.scoreBreakdown?.byCategory).toEqual([
      { category: 'proto', count: 1, penalty: 0 },
      { category: 'runtime', count: 1, penalty: 0 },
      { category: 'uncategorized', count: 1, penalty: 10 },
    ]);
    for (const entry of result.scoreBreakdown?.byCategory ?? []) {
      expect(Number.isFinite(entry.penalty)).toBe(true);
    }
  });

  it('explains score penalties by severity and category (omitting cap when uncapped)', () => {
    const result = calculateScore([
      makeIssue('error', 'security'),
      makeIssue('warning', 'architecture'),
      makeIssue('info', 'security'),
    ]);

    expect(result.scoreBreakdown).toEqual({
      baseScore: 100,
      finalScore: 67,
      grade: 'D',
      totalPenalty: 33,
      uncappedPenalty: 33,
      bySeverity: {
        error: { count: 1, weight: 20, penalty: 20 },
        warning: { count: 1, weight: 10, penalty: 10 },
        info: { count: 1, weight: 3, penalty: 3 },
      },
      byCategory: [
        { category: 'architecture', count: 1, penalty: 10 },
        { category: 'security', count: 2, penalty: 23 },
      ],
    });
  });
});

describe('badgeUrl', () => {
  it('returns shields.io URL with correct grade and color', () => {
    expect(badgeUrl('A')).toBe('https://img.shields.io/badge/projscan-A-brightgreen');
    expect(badgeUrl('B')).toBe('https://img.shields.io/badge/projscan-B-green');
    expect(badgeUrl('C')).toBe('https://img.shields.io/badge/projscan-C-yellow');
    expect(badgeUrl('D')).toBe('https://img.shields.io/badge/projscan-D-orange');
    expect(badgeUrl('F')).toBe('https://img.shields.io/badge/projscan-F-red');
  });
});

describe('badgeMarkdown', () => {
  it('returns markdown image link', () => {
    const md = badgeMarkdown('A');
    expect(md).toContain('[![projscan health]');
    expect(md).toContain('brightgreen');
    expect(md).toContain('github.com/abhiyoheswaran1/projscan');
  });
});
