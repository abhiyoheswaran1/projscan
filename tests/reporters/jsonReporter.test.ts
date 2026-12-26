import { describe, it, expect } from 'vitest';
import {
  reportAnalysisJson,
  reportHealthJson,
  reportCiJson,
  reportDiffJson,
  reportExplanationJson,
  reportDiagramJson,
  reportStructureJson,
  reportDependenciesJson,
  reportHotspotsJson,
  reportFileJson,
  reportOutdatedJson,
  reportAuditJson,
  reportUpgradeJson,
  reportCoverageJson,
  reportCouplingJson,
  reportPrDiffJson,
  reportReviewJson,
  reportFixSuggestJson,
  reportExplainIssueJson,
  reportImpactJson,
  reportWorkspacesJson,
} from '../../src/reporters/jsonReporter.js';
import type {
  ArchitectureLayer,
  CouplingReport,
  CoverageJoinedReport,
  DirectoryNode,
  FixSuggestion,
  ImpactReport,
  IssueExplanation,
  PrDiffReport,
  WorkspaceInfo,
} from '../../src/types.js';
import {
  captureStdout,
  makeAnalysisReport,
  makeAuditReport,
  makeDependencyReport,
  makeDiff,
  makeExplanation,
  makeFileInspection,
  makeHotspotReport,
  makeIssue,
  makeOutdatedReport,
  makeReviewReport,
  makeUpgradePreview,
} from './fixtures.js';

async function captureJson(fn: () => void): Promise<unknown> {
  const out = await captureStdout(fn);
  return JSON.parse(out);
}

describe('jsonReporter', () => {
  describe('reportAnalysisJson', () => {
    it('emits the full AnalysisReport at the top level', async () => {
      const report = makeAnalysisReport();
      const parsed = (await captureJson(() => reportAnalysisJson(report))) as Record<
        string,
        unknown
      >;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toMatchObject({
        projectName: 'test-project',
        rootPath: '/proj',
        timestamp: '2026-04-24T00:00:00.000Z',
      });
      expect(parsed).toHaveProperty('scan');
      expect(parsed).toHaveProperty('languages');
      expect(parsed).toHaveProperty('frameworks');
      expect(parsed).toHaveProperty('dependencies');
      expect(parsed).toHaveProperty('issues');
    });

    it('includes reportControls when supplied', async () => {
      const reportControls = {
        active: true,
        scopeCount: 2,
        redactPaths: true,
        pathLabelFormat: 'redacted-path-N' as const,
      };
      const parsed = (await captureJson(() =>
        reportAnalysisJson(makeAnalysisReport(), reportControls),
      )) as Record<string, unknown>;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.reportControls).toEqual(reportControls);
    });
  });

  describe('reportHealthJson', () => {
    it('wraps health data under a `health` key with score/grade/counts', async () => {
      const issues = [
        makeIssue({ id: 'e1', severity: 'error' }),
        makeIssue({ id: 'w1', severity: 'warning' }),
        makeIssue({ id: 'i1', severity: 'info' }),
      ];
      const parsed = (await captureJson(() => reportHealthJson(issues))) as {
        schemaVersion: number;
        health: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.health).toMatchObject({
        totalIssues: 3,
        errors: 1,
        warnings: 1,
        info: 1,
        scoreBreakdown: {
          baseScore: 100,
          totalPenalty: 33,
          bySeverity: {
            error: { count: 1, weight: 20, penalty: 20 },
            warning: { count: 1, weight: 10, penalty: 10 },
            info: { count: 1, weight: 3, penalty: 3 },
          },
        },
      });
      expect(typeof parsed.health.score).toBe('number');
      expect(parsed.health.grade).toMatch(/^[A-F]$/);
      expect(parsed.health.issues).toHaveLength(3);
    });

    it('reports zero counts for an empty issue list', async () => {
      const parsed = (await captureJson(() => reportHealthJson([]))) as {
        schemaVersion: number;
        health: Record<string, number>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.health.totalIssues).toBe(0);
      expect(parsed.health.errors).toBe(0);
      expect(parsed.health.warnings).toBe(0);
      expect(parsed.health.info).toBe(0);
    });

    it('can include path-safe report controls metadata', async () => {
      const parsed = (await captureJson(() =>
        reportHealthJson([], {
          active: true,
          scopeCount: 1,
          redactPaths: true,
          pathLabelFormat: 'redacted-path-N',
        }),
      )) as {
        schemaVersion: number;
        reportControls: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.reportControls).toEqual({
        active: true,
        scopeCount: 1,
        redactPaths: true,
        pathLabelFormat: 'redacted-path-N',
      });
    });
  });

  describe('reportCiJson', () => {
    it('includes threshold, pass/fail, and propagates issues', async () => {
      const parsed = (await captureJson(() =>
        reportCiJson([makeIssue({ severity: 'error' })], 80),
      )) as { schemaVersion: number; ci: Record<string, unknown> };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.ci).toMatchObject({ threshold: 80, totalIssues: 1, errors: 1 });
      expect(parsed.ci.scoreBreakdown).toMatchObject({
        baseScore: 100,
        totalPenalty: 20,
        bySeverity: {
          error: { count: 1, weight: 20, penalty: 20 },
        },
      });
      expect(typeof parsed.ci.pass).toBe('boolean');
      expect(typeof parsed.ci.score).toBe('number');
    });

    it('exposes failOn gate details when info findings do not block CI', async () => {
      const parsed = (await captureJson(() =>
        reportCiJson([makeIssue({ id: 'advisory', severity: 'info' })], 100, undefined, 'warning'),
      )) as {
        schemaVersion: number;
        ci: Record<string, unknown>;
      };

      expect(parsed.ci).toMatchObject({
        pass: true,
        scorePass: false,
        failOn: 'warning',
        severityFloorMet: false,
      });
    });

    it('marks pass=true when score meets threshold', async () => {
      const parsed = (await captureJson(() => reportCiJson([], 50))) as {
        schemaVersion: number;
        ci: { pass: boolean; score: number };
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.ci.pass).toBe(parsed.ci.score >= 50);
      expect(parsed.ci.pass).toBe(true);
    });
  });

  describe('wrapper shapes', () => {
    it('reportDiffJson wraps under `diff`', async () => {
      const parsed = (await captureJson(() => reportDiffJson(makeDiff()))) as {
        schemaVersion: number;
        diff: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toHaveProperty('diff');
      expect(parsed.diff).toMatchObject({
        scoreDelta: -5,
        newIssues: ['new-issue'],
        resolvedIssues: ['old-issue'],
      });
    });

    it('reportHotspotsJson wraps under `hotspots`', async () => {
      const parsed = (await captureJson(() => reportHotspotsJson(makeHotspotReport()))) as {
        schemaVersion: number;
        hotspots: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toHaveProperty('hotspots');
      expect(parsed.hotspots).toHaveProperty('hotspots');
    });

    it('reportOutdatedJson wraps under `outdated`', async () => {
      const parsed = (await captureJson(() => reportOutdatedJson(makeOutdatedReport()))) as Record<
        string,
        unknown
      >;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toHaveProperty('outdated');
    });

    it('reportAuditJson wraps under `audit`', async () => {
      const parsed = (await captureJson(() => reportAuditJson(makeAuditReport()))) as Record<
        string,
        unknown
      >;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toHaveProperty('audit');
    });

    it('reportUpgradeJson wraps under `upgrade`', async () => {
      const parsed = (await captureJson(() => reportUpgradeJson(makeUpgradePreview()))) as {
        schemaVersion: number;
        upgrade: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toHaveProperty('upgrade');
      expect(parsed.upgrade).toMatchObject({
        name: 'react',
        drift: 'major',
      });
    });

    it('reportExplanationJson emits the explanation at the top level', async () => {
      const parsed = (await captureJson(() => reportExplanationJson(makeExplanation()))) as Record<
        string,
        unknown
      >;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toMatchObject({ filePath: 'src/index.ts', lineCount: 42 });
    });

    it('reportDependenciesJson emits the dependency report at the top level', async () => {
      const parsed = (await captureJson(() =>
        reportDependenciesJson(makeDependencyReport()),
      )) as Record<string, unknown>;
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed).toMatchObject({ totalDependencies: 2, totalDevDependencies: 1 });
    });

    it('reportDiagramJson wraps under `architecture`', async () => {
      const layers: ArchitectureLayer[] = [
        { name: 'Reporters', technologies: ['TypeScript'], directories: ['src/reporters'] },
      ];
      const parsed = (await captureJson(() => reportDiagramJson(layers))) as {
        schemaVersion: number;
        architecture: ArchitectureLayer[];
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.architecture).toEqual(layers);
    });

    it('reportStructureJson wraps under `structure`', async () => {
      const tree: DirectoryNode = {
        name: 'proj',
        path: '/proj',
        children: [],
        fileCount: 3,
        totalFileCount: 3,
      };
      const parsed = (await captureJson(() => reportStructureJson(tree))) as {
        schemaVersion: number;
        structure: DirectoryNode;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.structure).toEqual(tree);
    });

    it('reportFileJson wraps under `file`', async () => {
      const inspection = makeFileInspection();
      const parsed = (await captureJson(() => reportFileJson(inspection))) as {
        schemaVersion: number;
        file: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.file).toMatchObject({ relativePath: 'src/big.ts', exists: true });
    });

    it('reportCoverageJson wraps under `coverage`', async () => {
      const coverage: CoverageJoinedReport = {
        available: true,
        coverageSource: 'lcov',
        coverageSourceFile: 'coverage/lcov.info',
        entries: [],
      };
      const parsed = (await captureJson(() => reportCoverageJson(coverage))) as {
        schemaVersion: number;
        coverage: CoverageJoinedReport;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.coverage).toEqual(coverage);
    });

    it('reportCouplingJson wraps under `coupling`', async () => {
      const coupling: CouplingReport = {
        files: [{ relativePath: 'src/a.ts', fanIn: 1, fanOut: 2, instability: 0.67 }],
        cycles: [],
        crossPackageEdges: [],
        totalFiles: 1,
        totalCycles: 0,
        totalCrossPackageEdges: 0,
      };
      const parsed = (await captureJson(() => reportCouplingJson(coupling))) as {
        schemaVersion: number;
        coupling: CouplingReport;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.coupling).toEqual(coupling);
    });

    it('reportPrDiffJson wraps under `prDiff`', async () => {
      const prDiff: PrDiffReport = {
        available: true,
        base: { ref: 'main', resolvedSha: 'abc1234' },
        head: { ref: 'feat', resolvedSha: 'def5678' },
        filesAdded: ['src/new.ts'],
        filesRemoved: [],
        filesModified: [],
        totalFilesChanged: 1,
      };
      const parsed = (await captureJson(() => reportPrDiffJson(prDiff))) as {
        schemaVersion: number;
        prDiff: PrDiffReport;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.prDiff).toEqual(prDiff);
    });

    it('reportReviewJson wraps under `review`', async () => {
      const review = makeReviewReport();
      const parsed = (await captureJson(() => reportReviewJson(review))) as {
        schemaVersion: number;
        review: Record<string, unknown>;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.review).toMatchObject({ available: true, verdict: 'block' });
    });

    it('reportFixSuggestJson wraps under `fixSuggest`', async () => {
      const fix: FixSuggestion = {
        issueId: 'missing-readme',
        severity: 'warning',
        category: 'architecture',
        headline: 'Add a README file',
        why: 'Helps contributors get started.',
        where: [{ file: 'README.md' }],
        instruction: 'Create README.md with setup steps.',
      };
      const result = { matched: true, fix, synthetic: false };
      const parsed = (await captureJson(() => reportFixSuggestJson(result))) as {
        schemaVersion: number;
        fixSuggest: typeof result;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.fixSuggest).toEqual(result);
    });

    it('reportExplainIssueJson wraps under `issueExplanation`', async () => {
      const explanation: IssueExplanation = {
        issueId: 'missing-readme',
        title: 'Missing README',
        severity: 'warning',
        category: 'architecture',
        headline: 'No README found',
        excerpt: null,
        relatedIssues: [],
        similarFixes: [],
        fix: null,
      };
      const parsed = (await captureJson(() => reportExplainIssueJson(explanation))) as {
        schemaVersion: number;
        issueExplanation: IssueExplanation;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.issueExplanation).toEqual(explanation);
    });

    it('reportImpactJson wraps under `impact`', async () => {
      const impact: ImpactReport = {
        available: true,
        target: { kind: 'file', value: 'src/index.ts' },
        definitionFiles: [],
        directCallers: [],
        reachable: [{ file: 'src/app.ts', distance: 1 }],
        totalReachable: 1,
        truncated: false,
        maxDistance: 3,
      };
      const parsed = (await captureJson(() => reportImpactJson(impact))) as {
        schemaVersion: number;
        impact: ImpactReport;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.impact).toEqual(impact);
    });

    it('reportWorkspacesJson wraps under `workspaces`', async () => {
      const workspaces: WorkspaceInfo = {
        kind: 'npm',
        packages: [{ name: 'root', relativePath: '', isRoot: true }],
        source: 'package.json#workspaces',
      };
      const parsed = (await captureJson(() => reportWorkspacesJson(workspaces))) as {
        schemaVersion: number;
        workspaces: WorkspaceInfo;
      };
      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.workspaces).toEqual(workspaces);
    });
  });

  it('emits parseable JSON with 2-space indentation and no ANSI escapes', async () => {
    const outputs = [
      await captureStdout(() => reportAnalysisJson(makeAnalysisReport())),
      await captureStdout(() => reportHealthJson([makeIssue({ severity: 'error' })])),
      await captureStdout(() => reportCiJson([makeIssue({ severity: 'warning' })], 80)),
      await captureStdout(() => reportReviewJson(makeReviewReport())),
    ];
    for (const out of outputs) {
      expect(() => JSON.parse(out)).not.toThrow();
      expect(out).toContain('\n  "schemaVersion"');
      // eslint-disable-next-line no-control-regex
      expect(out).not.toMatch(/\x1b\[/);
    }
  });
});
