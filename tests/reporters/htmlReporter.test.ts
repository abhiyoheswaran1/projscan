import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { parseCoverage } from '../../src/core/coverageParser.js';
import { joinCoverageWithHotspots } from '../../src/core/coverageJoin.js';
import { escapeHtml, truncateText } from '../../src/reporters/htmlShared.js';
import {
  reportHealthHtml,
  reportHotspotsHtml,
  reportCouplingHtml,
  reportReviewHtml,
  reportImpactHtml,
  reportPrDiffHtml,
  reportCoverageHtml,
  htmlShell,
} from '../../src/reporters/htmlReporter.js';
import type {
  CouplingReport,
  CoverageJoinedReport,
  HotspotReport,
  ImpactReport,
  Issue,
  PrDiffReport,
  ReviewReport,
} from '../../src/types.js';

function captured(fn: () => void): string {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    fn();
    return spy.mock.calls.map((c) => String(c[0])).join('\n');
  } finally {
    spy.mockRestore();
  }
}

describe('htmlShell', () => {
  it('produces a complete HTML document with the title set', () => {
    const out = htmlShell('My Title', '<p>hi</p>');
    expect(out).toMatch(/^<!DOCTYPE html>/);
    expect(out).toContain('<title>My Title</title>');
    expect(out).toContain('<p>hi</p>');
    expect(out).toContain('</html>');
  });

  it('escapes the title for HTML safety', () => {
    const out = htmlShell('<script>alert(1)</script>', '');
    expect(out).not.toContain('<script>alert(1)</script>');
    expect(out).toContain('&lt;script&gt;');
  });

  it('emits a strict Content-Security-Policy meta tag', () => {
    const out = htmlShell('CSP Check', '<p>ok</p>');
    expect(out).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(out).toContain("default-src 'none'");
    expect(out).toContain("style-src 'unsafe-inline'");
    expect(out).toContain("base-uri 'none'");
    expect(out).toContain("form-action 'none'");
  });
});

describe('escapeHtml and truncateText', () => {
  it('handles nullish inputs without throwing', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml('<>"\'&')).toBe('&lt;&gt;&quot;&#39;&amp;');
  });

  it('truncates long strings with an ellipsis', () => {
    expect(truncateText(null, 10)).toBe('');
    expect(truncateText('short', 10)).toBe('short');
    const truncated = truncateText('a'.repeat(20), 10);
    expect(truncated).toHaveLength(10);
    expect(truncated.endsWith('…')).toBe(true);
  });
});

describe('reportHealthHtml', () => {
  it('renders the score, grade, and issues table', () => {
    const issues: Issue[] = [
      {
        id: 'unused-dependency-foo',
        title: 'Unused dependency: foo',
        description: 'foo is declared but unused',
        severity: 'warning',
        category: 'dependencies',
        fixAvailable: false,
        suggestedAction: { summary: 'Remove or wire up foo.' },
      },
    ];
    const out = captured(() => reportHealthHtml(issues));
    expect(out).toMatch(/^<!DOCTYPE html>/);
    expect(out).toContain('Project health');
    expect(out).toContain('Unused dependency');
    expect(out).toContain('projscan fix-suggest unused-dependency-foo');
  });

  it('handles the empty-issues happy path', () => {
    const out = captured(() => reportHealthHtml([]));
    expect(out).toContain('No issues detected');
  });

  it('surfaces active report controls without raw scope paths', () => {
    const out = captured(() =>
      reportHealthHtml([], {
        active: true,
        scopeCount: 1,
        redactPaths: true,
        pathLabelFormat: 'redacted-path-N',
      }),
    );

    expect(out).toContain('Report controls');
    expect(out).toContain('scopes: 1');
    expect(out).toContain('path redaction: redacted-path-N');
  });

  it('escapes untrusted issue text and allowlists severity CSS classes', () => {
    const payload = '<script>alert("x\'&")</script>';
    const issues: Issue[] = [
      {
        id: payload,
        title: payload,
        description: payload,
        severity: 'error" onclick="alert(1)' as Issue['severity'],
        category: 'security',
        fixAvailable: false,
        suggestedAction: { summary: payload },
      },
    ];
    const out = captured(() => reportHealthHtml(issues));
    expect(out).not.toContain('<script>alert');
    expect(out).not.toContain('onclick="alert(1)"');
    expect(out).toContain('class="severity-info"');
    expect(out).toContain('&lt;script&gt;alert(&quot;x&#39;&amp;&quot;)&lt;/script&gt;');
    expect(out).toContain('error&quot; onclick=&quot;alert(1)');
  });

  it('truncates multi-kilobyte descriptions and shows overflow notice past 100 issues', () => {
    const huge = 'x'.repeat(5000);
    const issues: Issue[] = Array.from({ length: 105 }, (_, idx) => ({
      id: `issue-${idx}`,
      title: `Issue ${idx}`,
      description: idx === 0 ? huge : 'short',
      severity: 'info',
      category: 'style',
      fixAvailable: false,
    }));
    const out = captured(() => reportHealthHtml(issues));
    expect(out).not.toContain('x'.repeat(1000));
    expect(out).toContain(`${'x'.repeat(499)}…`);
    expect(out).toContain('… and 5 more issue(s)');
  });
});

describe('reportHotspotsHtml', () => {
  it('renders unavailable reason when reports.available is false', () => {
    const r: HotspotReport = {
      available: false,
      reason: 'Not a git repo',
      window: { since: null, commitsScanned: 0 },
      hotspots: [],
      totalFilesRanked: 0,
    };
    const out = captured(() => reportHotspotsHtml(r));
    expect(out).toContain('Not a git repo');
  });

  it('renders the hotspots table', () => {
    const r: HotspotReport = {
      available: true,
      window: { since: '12 months ago', commitsScanned: 100 },
      hotspots: [
        {
          relativePath: 'src/big.ts',
          riskScore: 87.3,
          churn: 50,
          distinctAuthors: 4,
          primaryAuthor: 'a@b',
          primaryAuthorShare: 0.5,
          authorShares: [],
          daysSinceLastChange: 5,
          busFactorOne: false,
          lineCount: 800,
          cyclomaticComplexity: 42,
          issueCount: 3,
          coverage: null,
          reasons: ['high churn', 'high CC'],
        },
      ],
      totalFilesRanked: 1,
    };
    const out = captured(() => reportHotspotsHtml(r));
    expect(out).toContain('src/big.ts');
    expect(out).toContain('87.3');
    expect(out).toContain('high CC');
  });

  it('escapes untrusted hotspot fields and shows empty/overflow states', () => {
    const payload = '<img src=x onerror="alert(\'1\')">&';
    const r: HotspotReport = {
      available: true,
      window: { since: payload, commitsScanned: 1 },
      hotspots: Array.from({ length: 102 }, (_, idx) => ({
        relativePath: idx === 0 ? payload : `src/f${idx}.ts`,
        riskScore: 10,
        churn: 1,
        distinctAuthors: 1,
        primaryAuthor: 'a',
        primaryAuthorShare: 1,
        authorShares: [],
        daysSinceLastChange: 1,
        busFactorOne: true,
        lineCount: 10,
        cyclomaticComplexity: 1,
        issueCount: 0,
        coverage: null,
        reasons: idx === 0 ? [payload] : ['ok'],
      })),
      totalFilesRanked: 102,
    };
    const out = captured(() => reportHotspotsHtml(r));
    expect(out).not.toContain('<img src=x');
    expect(out).toContain('&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
    expect(out).toContain('… and 2 more hotspot(s)');

    const emptyOut = captured(() =>
      reportHotspotsHtml({ ...r, hotspots: [], totalFilesRanked: 0 }),
    );
    expect(emptyOut).toContain('No hotspots detected.');
  });
});

describe('reportCouplingHtml', () => {
  it('renders cycles and the file table', () => {
    const r: CouplingReport = {
      files: [{ relativePath: 'src/a.ts', fanIn: 5, fanOut: 2, instability: 0.286 }],
      cycles: [{ files: ['src/a.ts', 'src/b.ts'], size: 2 }],
      crossPackageEdges: [],
      totalFiles: 1,
      totalCycles: 1,
      totalCrossPackageEdges: 0,
    };
    const out = captured(() => reportCouplingHtml(r));
    expect(out).toContain('src/a.ts');
    expect(out).toContain('Fan-in');
    // Cycle row joins <code> blocks with " → ".
    expect(out).toMatch(/<code>src\/a\.ts<\/code> → <code>src\/b\.ts<\/code>/);
  });

  it('renders an empty-state message when files is empty', () => {
    const r: CouplingReport = {
      files: [],
      cycles: [],
      crossPackageEdges: [],
      totalFiles: 0,
      totalCycles: 0,
      totalCrossPackageEdges: 0,
    };
    const out = captured(() => reportCouplingHtml(r));
    expect(out).toContain('No files detected.');
  });

  it('escapes untrusted paths and shows overflow notices for cycles and files', () => {
    const payload = '<script>"x\'&</script>';
    const r: CouplingReport = {
      files: Array.from({ length: 103 }, (_, idx) => ({
        relativePath: idx === 0 ? payload : `src/f${idx}.ts`,
        fanIn: 1,
        fanOut: 1,
        instability: 0.5,
      })),
      cycles: Array.from({ length: 101 }, (_, idx) => ({
        files: idx === 0 ? [payload, 'src/b.ts'] : [`src/c${idx}.ts`, 'src/d.ts'],
        size: 2,
      })),
      crossPackageEdges: [],
      totalFiles: 103,
      totalCycles: 101,
      totalCrossPackageEdges: 0,
    };
    const out = captured(() => reportCouplingHtml(r));
    expect(out).not.toContain(payload);
    expect(out).toContain('&lt;script&gt;&quot;x&#39;&amp;&lt;/script&gt;');
    expect(out).toContain('… and 1 more cycle(s)');
    expect(out).toContain('… and 3 more file(s)');
  });
});

describe('reportReviewHtml', () => {
  it('shows the verdict badge', () => {
    const r: ReviewReport = {
      available: true,
      base: { ref: 'main', resolvedSha: 'aaaaaaa' },
      head: { ref: 'HEAD', resolvedSha: 'bbbbbbb' },
      prDiff: {
        available: true,
        base: { ref: 'main', resolvedSha: 'aaaaaaa' },
        head: { ref: 'HEAD', resolvedSha: 'bbbbbbb' },
        filesAdded: [],
        filesRemoved: [],
        filesModified: [],
        totalFilesChanged: 0,
      },
      changedFiles: [],
      newCycles: [],
      riskyFunctions: [],
      dependencyChanges: [],
      verdict: 'block',
      summary: ['One new cycle', 'High max risk'],
    };
    const out = captured(() => reportReviewHtml(r));
    expect(out).toContain('PR Review');
    expect(out).toContain('BLOCK');
    expect(out).toContain('One new cycle');
  });
});

describe('reportImpactHtml', () => {
  it('renders distance + file rows', () => {
    const r: ImpactReport = {
      available: true,
      target: { kind: 'file', value: 'src/x.ts' },
      definitionFiles: [],
      directCallers: [],
      reachable: [
        { file: 'src/a.ts', distance: 1 },
        { file: 'src/b.ts', distance: 2 },
      ],
      totalReachable: 2,
      truncated: false,
      maxDistance: 10,
    };
    const out = captured(() => reportImpactHtml(r));
    expect(out).toContain('Impact:');
    expect(out).toContain('src/a.ts');
    expect(out).toContain('src/b.ts');
  });
});

describe('reportPrDiffHtml', () => {
  it('renders unavailable reason cleanly', () => {
    const r: PrDiffReport = {
      available: false,
      reason: 'Not a git repo',
      base: { ref: '', resolvedSha: null },
      head: { ref: '', resolvedSha: null },
      filesAdded: [],
      filesRemoved: [],
      filesModified: [],
      totalFilesChanged: 0,
    };
    const out = captured(() => reportPrDiffHtml(r));
    expect(out).toContain('Not a git repo');
  });

  it('renders three sections with their counts', () => {
    const r: PrDiffReport = {
      available: true,
      base: { ref: 'main', resolvedSha: 'aaaaaaa' },
      head: { ref: 'HEAD', resolvedSha: 'bbbbbbb' },
      filesAdded: ['src/new.ts'],
      filesRemoved: ['src/old.ts'],
      filesModified: [
        {
          relativePath: 'src/edited.ts',
          status: 'modified',
          exportsAdded: ['foo'],
          exportsRemoved: ['bar'],
          exportsRenamed: [],
          importsAdded: [],
          importsRemoved: [],
          callsAdded: [],
          callsRemoved: [],
          cyclomaticDelta: 3,
          fanInDelta: -1,
        },
      ],
      totalFilesChanged: 3,
    };
    const out = captured(() => reportPrDiffHtml(r));
    expect(out).toMatch(/^<!DOCTYPE html>/);
    expect(out).toContain('Added (1)');
    expect(out).toContain('Removed (1)');
    expect(out).toContain('Modified (1)');
    expect(out).toContain('src/new.ts');
    expect(out).toContain('src/old.ts');
    expect(out).toContain('src/edited.ts');
    expect(out).toContain('+exports');
    expect(out).toContain('foo');
    expect(out).toContain('bar');
    expect(out).toContain('ΔCC +3');
  });
});

describe('reportCoverageHtml', () => {
  it('renders unavailable reason cleanly', () => {
    const r: CoverageJoinedReport = {
      available: false,
      reason: 'No coverage source found',
      coverageSource: null,
      coverageSourceFile: null,
      entries: [],
    };
    const out = captured(() => reportCoverageHtml(r));
    expect(out).toContain('No coverage source found');
  });

  it('renders the entries table with priority + risk + coverage columns', () => {
    const r: CoverageJoinedReport = {
      available: true,
      coverageSource: 'lcov',
      coverageSourceFile: 'coverage/lcov.info',
      entries: [
        {
          relativePath: 'src/scary.ts',
          riskScore: 92.4,
          churn: 30,
          lineCount: 500,
          issueCount: 5,
          coverage: 12,
          priority: 88.5,
          reasons: ['high churn', 'low coverage'],
        },
        {
          relativePath: 'src/safe.ts',
          riskScore: 10.0,
          churn: 1,
          lineCount: 50,
          issueCount: 0,
          coverage: 95,
          priority: 5.0,
          reasons: ['well covered'],
        },
      ],
    };
    const out = captured(() => reportCoverageHtml(r));
    expect(out).toMatch(/^<!DOCTYPE html>/);
    expect(out).toContain('lcov');
    expect(out).toContain('coverage/lcov.info');
    expect(out).toContain('src/scary.ts');
    expect(out).toContain('92.4');
    expect(out).toContain('12%');
    expect(out).toContain('88.5');
    expect(out).toContain('src/safe.ts');
    expect(out).toContain('95%');
    // Split by </tr> so each row stands alone, then verify per-row class.
    const rowsByPath: Record<string, string> = {};
    for (const row of out.split('</tr>')) {
      if (row.includes('src/scary.ts')) rowsByPath['scary'] = row;
      if (row.includes('src/safe.ts')) rowsByPath['safe'] = row;
    }
    expect(rowsByPath['scary']).toMatch(/<tr class="severity-error">/);
    expect(rowsByPath['safe']).toMatch(/<tr>/);
    expect(rowsByPath['safe']).not.toMatch(/<tr class="severity-error">/);
  });

  it('renders 0..100 percentages from parseCoverage -> joinCoverageWithHotspots', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cov-html-'));
    try {
      await fs.mkdir(path.join(tmp, 'coverage'), { recursive: true });
      await fs.writeFile(
        path.join(tmp, 'coverage', 'lcov.info'),
        [
          `SF:${tmp}/src/half.ts`,
          'LF:100',
          'LH:50',
          'end_of_record',
          `SF:${tmp}/src/low.ts`,
          'LF:100',
          'LH:25',
          'end_of_record',
          '',
        ].join('\n'),
      );
      const coverage = await parseCoverage(tmp);
      const joined = joinCoverageWithHotspots(
        {
          available: true,
          window: { since: '12 months ago', commitsScanned: 10 },
          totalFilesRanked: 2,
          hotspots: [
            {
              relativePath: 'src/half.ts',
              riskScore: 80,
              churn: 10,
              distinctAuthors: 2,
              daysSinceLastChange: 1,
              lineCount: 100,
              cyclomaticComplexity: null,
              sizeBytes: 1000,
              issueCount: 0,
              issueIds: [],
              reasons: [],
              primaryAuthor: 'alice',
              primaryAuthorShare: 1,
              busFactorOne: true,
              topAuthors: [],
            },
            {
              relativePath: 'src/low.ts',
              riskScore: 80,
              churn: 10,
              distinctAuthors: 2,
              daysSinceLastChange: 1,
              lineCount: 100,
              cyclomaticComplexity: null,
              sizeBytes: 1000,
              issueCount: 0,
              issueIds: [],
              reasons: [],
              primaryAuthor: 'alice',
              primaryAuthorShare: 1,
              busFactorOne: true,
              topAuthors: [],
            },
          ],
        },
        coverage,
      );

      const out = captured(() => reportCoverageHtml(joined));
      expect(out).toContain('50%');
      expect(out).toContain('25%');
      expect(out).not.toContain('5000%');
      expect(out).not.toContain('2500%');

      const rowsByPath: Record<string, string> = {};
      for (const row of out.split('</tr>')) {
        if (row.includes('src/half.ts')) rowsByPath['half'] = row;
        if (row.includes('src/low.ts')) rowsByPath['low'] = row;
      }
      expect(rowsByPath['low']).toMatch(/<tr class="severity-error">/);
      expect(rowsByPath['half']).toMatch(/<tr>/);
      expect(rowsByPath['half']).not.toMatch(/<tr class="severity-error">/);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('handles entries with null coverage gracefully', () => {
    const r: CoverageJoinedReport = {
      available: true,
      coverageSource: null,
      coverageSourceFile: null,
      entries: [
        {
          relativePath: 'src/x.ts',
          riskScore: 50,
          churn: 5,
          lineCount: 100,
          issueCount: 1,
          coverage: null,
          priority: 50,
          reasons: [],
        },
      ],
    };
    const out = captured(() => reportCoverageHtml(r));
    expect(out).toContain('src/x.ts');
    // A null coverage should render as '-', not '0%'.
    expect(out).toMatch(/<td class="right">-<\/td>/);
  });
});
