import { describe, it, expect } from 'vitest';
import { calculateScore, badgeUrl, badgeMarkdown } from '../../src/utils/scoreCalculator.js';
import type { Issue } from '../../src/types.js';

function makeIssue(severity: 'error' | 'warning' | 'info', category = 'test'): Issue {
  return {
    id: `test-${severity}`,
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

  it('deducts 20 points per error', () => {
    const result = calculateScore([makeIssue('error')]);
    expect(result.score).toBe(80);
    expect(result.grade).toBe('B');
  });

  it('deducts 10 points per warning', () => {
    const result = calculateScore([makeIssue('warning'), makeIssue('warning')]);
    expect(result.score).toBe(80);
    expect(result.grade).toBe('B');
  });

  it('deducts 3 points per info', () => {
    const result = calculateScore([makeIssue('info')]);
    expect(result.score).toBe(97);
    expect(result.grade).toBe('A');
  });

  it('returns F for many issues', () => {
    const issues = [makeIssue('error'), makeIssue('error'), makeIssue('error')];
    const result = calculateScore(issues);
    expect(result.score).toBe(40);
    expect(result.grade).toBe('F');
  });

  it('never goes below 0', () => {
    const issues = Array.from({ length: 10 }, () => makeIssue('error'));
    const result = calculateScore(issues);
    expect(result.score).toBe(0);
    expect(result.grade).toBe('F');
  });

  it('returns correct counts', () => {
    const issues = [makeIssue('error'), makeIssue('warning'), makeIssue('info'), makeIssue('info')];
    const result = calculateScore(issues);
    expect(result.errors).toBe(1);
    expect(result.warnings).toBe(1);
    expect(result.infos).toBe(2);
  });

  it('returns D for 3 warnings and 1 info', () => {
    const issues = [
      makeIssue('warning'),
      makeIssue('warning'),
      makeIssue('warning'),
      makeIssue('info'),
    ];
    const result = calculateScore(issues);
    expect(result.score).toBe(67);
    expect(result.grade).toBe('D');
  });

  it('returns C for scores in 70-79', () => {
    const issues = [makeIssue('error'), makeIssue('info')];
    const result = calculateScore(issues);
    expect(result.score).toBe(77);
    expect(result.grade).toBe('C');
  });

  it('assigns exact grade boundaries', () => {
    // 90 (A), 88 (B; 89 is unreachable with weights 20/10/3)
    expect(calculateScore([makeIssue('warning')])).toMatchObject({ score: 90, grade: 'A' });
    expect(calculateScore(Array.from({ length: 4 }, () => makeIssue('info')))).toMatchObject({
      score: 88,
      grade: 'B',
    });
    // 80 (B), 79 (C)
    expect(calculateScore([makeIssue('error')])).toMatchObject({ score: 80, grade: 'B' });
    expect(calculateScore(Array.from({ length: 7 }, () => makeIssue('info')))).toMatchObject({
      score: 79,
      grade: 'C',
    });
    // 70 (C), 69 (D)
    expect(calculateScore(Array.from({ length: 3 }, () => makeIssue('warning')))).toMatchObject({
      score: 70,
      grade: 'C',
    });
    expect(
      calculateScore([makeIssue('warning'), ...Array.from({ length: 7 }, () => makeIssue('info'))]),
    ).toMatchObject({ score: 69, grade: 'D' });
    // 60 (D), 59 (F)
    expect(calculateScore([makeIssue('error'), makeIssue('error')])).toMatchObject({
      score: 60,
      grade: 'D',
    });
    expect(
      calculateScore([
        makeIssue('warning'),
        makeIssue('warning'),
        ...Array.from({ length: 7 }, () => makeIssue('info')),
      ]),
    ).toMatchObject({ score: 59, grade: 'F' });
  });

  it('caps totalPenalty at 100 when uncappedPenalty exceeds 100', () => {
    const issues = Array.from({ length: 6 }, () => makeIssue('error'));
    const result = calculateScore(issues);
    expect(result.score).toBe(0);
    expect(result.grade).toBe('F');
    expect(result.scoreBreakdown.totalPenalty).toBe(100);
    expect(result.scoreBreakdown.uncappedPenalty).toBe(120);
  });

  it('falls back to uncategorized for empty category and avoids NaN for unknown severities', () => {
    const issues: Issue[] = [
      { ...makeIssue('warning', ''), category: '' },
      { ...makeIssue('info', 'runtime'), severity: 'critical' as Issue['severity'] },
      { ...makeIssue('info', 'proto'), severity: 'toString' as Issue['severity'] },
    ];
    const result = calculateScore(issues);
    expect(result.scoreBreakdown.byCategory).toEqual([
      { category: 'proto', count: 1, penalty: 0 },
      { category: 'runtime', count: 1, penalty: 0 },
      { category: 'uncategorized', count: 1, penalty: 10 },
    ]);
    for (const entry of result.scoreBreakdown.byCategory) {
      expect(Number.isFinite(entry.penalty)).toBe(true);
    }
  });

  it('explains score penalties by severity and category', () => {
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
