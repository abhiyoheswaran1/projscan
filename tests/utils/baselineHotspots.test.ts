import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { baselineFromIssues, computeDiff, loadBaseline } from '../../src/utils/baseline.js';
import type { HotspotReport, Issue } from '../../src/types.js';

function makeIssue(severity: 'error' | 'warning' | 'info', title: string, id = title): Issue {
  return {
    id,
    title,
    description: title,
    severity,
    category: 'test',
    fixAvailable: false,
  };
}

function makeHotspotReport(
  entries: { relativePath: string; riskScore: number; churn: number }[],
): HotspotReport {
  return {
    available: true,
    window: { since: '12 months ago', commitsScanned: 50 },
    hotspots: entries.map((e) => ({
      relativePath: e.relativePath,
      churn: e.churn,
      distinctAuthors: 1,
      daysSinceLastChange: 10,
      lineCount: 100,
      cyclomaticComplexity: null,
      sizeBytes: 1000,
      issueCount: 0,
      issueIds: [],
      riskScore: e.riskScore,
      reasons: [],
      primaryAuthor: null,
      primaryAuthorShare: 0,
      busFactorOne: false,
      topAuthors: [],
    })),
    totalFilesRanked: entries.length,
  };
}

describe('baseline with hotspots', () => {
  it('snapshots hotspots when provided', () => {
    const issues = [makeIssue('warning', 'foo')];
    const hotspots = makeHotspotReport([
      { relativePath: 'src/a.ts', riskScore: 50, churn: 5 },
      { relativePath: 'src/b.ts', riskScore: 30, churn: 3 },
    ]);
    const baseline = baselineFromIssues(issues, hotspots);
    expect(baseline.hotspots).toHaveLength(2);
    expect(baseline.hotspots?.[0].relativePath).toBe('src/a.ts');
  });

  it('summarizes trend memory with new hotspots and recurring noisy rules', () => {
    const before = baselineFromIssues(
      [
        makeIssue('warning', 'legacy file', 'legacy-rule'),
        makeIssue('warning', 'legacy file again', 'legacy-rule'),
      ],
      makeHotspotReport([{ relativePath: 'src/old.ts', riskScore: 15, churn: 1 }]),
    );

    const diff = computeDiff(
      before,
      [
        makeIssue('warning', 'legacy file still here', 'legacy-rule'),
        makeIssue('warning', 'new warning', 'new-rule'),
      ],
      makeHotspotReport([
        { relativePath: 'src/old.ts', riskScore: 12, churn: 1 },
        { relativePath: 'src/new.ts', riskScore: 44, churn: 4 },
      ]),
    );

    expect(diff.trend.scoreDirection).toMatch(/down|flat|up/);
    expect(diff.trend.riskDirection).toMatch(/down|flat|up/);
    expect(diff.trend.qualityScoreBefore).toBe(before.score);
    expect(diff.trend.qualityScoreAfter).toBe(diff.after.score);
    expect(diff.trend.newIssueCount).toBe(2);
    expect(diff.trend.resolvedIssueCount).toBe(2);
    expect(diff.trend.changedSinceBaseline).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/2 new issue/),
        expect.stringMatching(/2 resolved issue/),
        expect.stringMatching(/new hotspot.*src\/new\.ts/),
      ]),
    );
    expect(diff.trend.newHotspots).toEqual(expect.arrayContaining(['src/new.ts']));
    expect(diff.trend.recurringNoisyRules).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'legacy-rule', before: 2, after: 1 })]),
    );
  });

  it('accepts older BaselineTrend-shaped mocks without the 3.0.5 optional fields', () => {
    const trend: import('../../src/types.js').BaselineTrend = {
      scoreDirection: 'flat',
      scoreDelta: 0,
      newHotspots: [],
      recurringNoisyRules: [],
      summary: 'score flat; no new hotspots; no recurring noisy rules',
    };

    expect(trend.summary).toContain('score flat');
  });

  it('omits hotspots when the report is unavailable', () => {
    const baseline = baselineFromIssues([], {
      available: false,
      window: { since: null, commitsScanned: 0 },
      hotspots: [],
      totalFilesRanked: 0,
    });
    expect(baseline.hotspots).toBeUndefined();
  });
});

describe('computeDiff hotspot deltas', () => {
  it('classifies risen / fallen / appeared / resolved', () => {
    const before = baselineFromIssues(
      [],
      makeHotspotReport([
        { relativePath: 'src/stable.ts', riskScore: 40, churn: 3 },
        { relativePath: 'src/rising.ts', riskScore: 30, churn: 3 },
        { relativePath: 'src/falling.ts', riskScore: 60, churn: 3 },
        { relativePath: 'src/resolved.ts', riskScore: 20, churn: 2 },
      ]),
    );

    const diff = computeDiff(
      before,
      [],
      makeHotspotReport([
        { relativePath: 'src/stable.ts', riskScore: 40, churn: 3 },
        { relativePath: 'src/rising.ts', riskScore: 55, churn: 5 },
        { relativePath: 'src/falling.ts', riskScore: 35, churn: 2 },
        { relativePath: 'src/appeared.ts', riskScore: 45, churn: 3 },
      ]),
    );

    expect(diff.hotspotDiff).toBeDefined();
    const paths = {
      rose: diff.hotspotDiff!.rose.map((d) => d.relativePath),
      fell: diff.hotspotDiff!.fell.map((d) => d.relativePath),
      appeared: diff.hotspotDiff!.appeared.map((d) => d.relativePath),
      resolved: diff.hotspotDiff!.resolved.map((d) => d.relativePath),
    };
    expect(paths.rose).toContain('src/rising.ts');
    expect(paths.fell).toContain('src/falling.ts');
    expect(paths.appeared).toContain('src/appeared.ts');
    expect(paths.resolved).toContain('src/resolved.ts');
  });

  it('omits hotspot diff when baseline has no hotspots', () => {
    const before = baselineFromIssues([makeIssue('warning', 'foo')]);
    const diff = computeDiff(before, [makeIssue('warning', 'foo')]);
    expect(diff.hotspotDiff).toBeUndefined();
  });
});

describe('loadBaseline', () => {
  it('loads a valid baseline and rejects ENOENT, corrupt JSON, and malformed shapes', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-load-baseline-'));
    try {
      const validPath = path.join(tmp, 'valid.json');
      const valid = baselineFromIssues(
        [makeIssue('warning', 'foo', 'rule-foo')],
        makeHotspotReport([{ relativePath: 'src/a.ts', riskScore: 25, churn: 2 }]),
      );
      await fs.writeFile(validPath, JSON.stringify(valid));
      expect(await loadBaseline(validPath, tmp)).toEqual(valid);

      await expect(loadBaseline(path.join(tmp, 'missing.json'), tmp)).rejects.toMatchObject({
        code: 'ENOENT',
      });

      const corruptPath = path.join(tmp, 'corrupt.json');
      await fs.writeFile(corruptPath, '{ bad json');
      await expect(loadBaseline(corruptPath, tmp)).rejects.toThrow(
        new RegExp(`Invalid JSON in .*corrupt\\.json`),
      );

      const badShapes: unknown[] = [
        null,
        {},
        { score: 'x', grade: 'A', issues: [] },
        { score: 90, grade: 123, issues: [] },
        { score: 90, grade: 'A', issues: [{ id: 'a', title: 't', severity: 'critical' }] },
        { score: 90, grade: 'A', issues: [], hotspots: [{ relativePath: 'a.ts', riskScore: 'bad', churn: 1 }] },
      ];
      for (const [index, shape] of badShapes.entries()) {
        const badPath = path.join(tmp, `bad-${index}.json`);
        await fs.writeFile(badPath, JSON.stringify(shape));
        await expect(loadBaseline(badPath, tmp)).rejects.toThrow(/Invalid baseline/);
      }
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
