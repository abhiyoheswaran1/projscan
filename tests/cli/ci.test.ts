import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { evaluateCiGate } from '../../src/core/ciGate.js';
import { reportCi } from '../../src/reporters/consoleCiReporter.js';
import { reportCiJson } from '../../src/reporters/jsonReporter.js';
import { normalizeCiFailOn } from '../../src/utils/ciFailOn.js';
import { applyMinScore } from '../../src/utils/configBasics.js';
import { spawnCli } from '../helpers/cli.js';
import { captureStdout, makeIssue, stripAnsi } from '../reporters/fixtures.js';

const cliPath = path.resolve(__dirname, '..', '..', 'dist', 'cli', 'index.js');

async function capturePlain(fn: () => void): Promise<string> {
  return stripAnsi(await captureStdout(fn));
}

describe('ci output', () => {
  it('lets failOn warning keep info-only score drops visible without failing CI', () => {
    const infoFindings = Array.from({ length: 20 }, (_, index) =>
      makeIssue({ id: `info-${index}`, severity: 'info' }),
    );

    expect(evaluateCiGate(infoFindings, 70, 'warning')).toMatchObject({
      score: 40,
      pass: true,
      scorePass: false,
      failOn: 'warning',
      severityFloorMet: false,
    });
    expect(evaluateCiGate([makeIssue({ severity: 'warning' })], 100, 'warning')).toMatchObject({
      pass: false,
      scorePass: false,
      severityFloorMet: true,
    });
    expect(evaluateCiGate(infoFindings, 70, 'info')).toMatchObject({
      pass: false,
      scorePass: false,
      severityFloorMet: true,
    });
  });

  it('emits annotation-ready issue fields in JSON output', async () => {
    const out = await captureStdout(() =>
      reportCiJson(
        [
          makeIssue({
            id: 'cycle-detected-1',
            title: 'Circular imports detected (2 files)',
            description:
              'Circular import among 2 files: src/a.ts, src/b.ts. Resolve by introducing an interface boundary.',
            severity: 'warning',
            category: 'architecture',
            fixAvailable: false,
            locations: [{ file: 'src/a.ts', line: 3 }, { file: 'src/b.ts' }],
            suggestedAction: { summary: 'Run projscan coupling --cycles-only for the full cycle.' },
          }),
        ],
        100,
      ),
    );

    const report = JSON.parse(out) as {
      ci: {
        issues: Array<{
          id: string;
          ruleId?: string;
          title: string;
          message?: string;
          severity: string;
          category: string;
          fixAvailable: boolean;
          location?: { file: string; line?: number };
          locations?: Array<{ file: string; line?: number }>;
          remediation?: string;
        }>;
      };
    };

    expect(report.ci.issues[0]).toMatchObject({
      id: 'cycle-detected-1',
      ruleId: 'cycle-detected-1',
      title: 'Circular imports detected (2 files)',
      message:
        'Circular import among 2 files: src/a.ts, src/b.ts. Resolve by introducing an interface boundary.',
      severity: 'warning',
      category: 'architecture',
      fixAvailable: false,
      location: { file: 'src/a.ts', line: 3 },
      locations: [{ file: 'src/a.ts', line: 3 }, { file: 'src/b.ts' }],
      remediation: 'Run projscan coupling --cycles-only for the full cycle.',
    });
  });

  it('prints rule, location, message, and remediation details for failing console output', async () => {
    const out = await capturePlain(() =>
      reportCi(
        [
          makeIssue({
            id: 'cycle-detected-1',
            title: 'Circular imports detected (2 files)',
            description:
              'Circular import among 2 files: src/a.ts, src/b.ts. Resolve by introducing an interface boundary.',
            severity: 'warning',
            category: 'architecture',
            fixAvailable: false,
            locations: [{ file: 'src/a.ts', line: 3 }, { file: 'src/b.ts' }],
            suggestedAction: { summary: 'Run projscan coupling --cycles-only for the full cycle.' },
          }),
        ],
        100,
      ),
    );

    expect(out).toContain('cycle-detected-1');
    expect(out).toContain('src/a.ts:3');
    expect(out).toContain('src/b.ts');
    expect(out).toContain(
      'Circular import among 2 files: src/a.ts, src/b.ts. Resolve by introducing an interface boundary.',
    );
    expect(out).toContain('Run projscan coupling --cycles-only for the full cycle.');
  });

  it('prints pass context when failOn prevents an info-only score failure', async () => {
    const out = await capturePlain(() =>
      reportCi([makeIssue({ id: 'info-only', severity: 'info', title: 'Advisory' })], 100, 'warning'),
    );

    expect(out).toContain('PASS');
    expect(out).toContain('(threshold: 100, failOn: warning)');
    expect(out).toContain('score is below threshold, but no warning-or-higher findings were found');
  });

  it('enforces --min-score 0 without falling back to 70 and rejects non-numeric values', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-ci-min-score-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'package.json'),
        JSON.stringify({ name: 'fixture', version: '0.0.0' }),
      );
      await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
      await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const x = 1;\n');

      const zero = await spawnCli(cliPath, ['ci', '--min-score', '0', '--format', 'json'], {
        cwd: tmp,
      });
      expect(zero.exitCode).toBe(0);
      const parsed = JSON.parse(zero.stdout) as { ci: { threshold: number; pass: boolean } };
      expect(parsed.ci.threshold).toBe(0);
      expect(parsed.ci.pass).toBe(true);

      const invalid = await spawnCli(cliPath, ['ci', '--min-score', 'abc', '--format', 'json'], {
        cwd: tmp,
      });
      expect(invalid.exitCode).toBe(1);
      expect(invalid.stderr).toContain('--min-score');

      for (const badScore of ['89.9', '101', '-1']) {
        const out = await spawnCli(cliPath, ['ci', '--min-score', badScore, '--format', 'json'], {
          cwd: tmp,
        });
        expect(out.exitCode).toBe(1);
        expect(out.stderr).toContain('--min-score');
      }
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('normalizes ciFailOn values case-insensitively and trims whitespace', () => {
    expect(normalizeCiFailOn('info')).toBe('info');
    expect(normalizeCiFailOn('WARNING')).toBe('warning');
    expect(normalizeCiFailOn(' error ')).toBe('error');
    expect(normalizeCiFailOn('critical')).toBeUndefined();
    expect(normalizeCiFailOn('')).toBeUndefined();
    expect(normalizeCiFailOn(42)).toBeUndefined();
    expect(normalizeCiFailOn(null)).toBeUndefined();
  });

  it('preserves fractional minScore thresholds across applyMinScore and evaluateCiGate', () => {
    const cfgLow: import('../../src/types/config.js').ProjscanConfig = {};
    applyMinScore({ minScore: 89.9 }, cfgLow);
    expect(cfgLow.minScore).toBe(89.9);

    const cfgHigh: import('../../src/types/config.js').ProjscanConfig = {};
    applyMinScore({ minScore: 90.5 }, cfgHigh);
    expect(cfgHigh.minScore).toBe(90.5);

    const singleWarning = [makeIssue({ severity: 'warning' })];
    expect(evaluateCiGate(singleWarning, cfgLow.minScore!).pass).toBe(true);
    expect(evaluateCiGate(singleWarning, cfgHigh.minScore!).pass).toBe(false);
    expect(evaluateCiGate(singleWarning, 90).pass).toBe(true);
  });

  it('handles --fail-on normalization and exact score boundary in CLI', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-ci-fail-on-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'package.json'),
        JSON.stringify({ name: 'fixture', version: '0.0.0' }),
      );
      await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
      await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const x = 1;\n');

      const upper = await spawnCli(
        cliPath,
        ['ci', '--fail-on', 'WARNING', '--min-score', '90', '--format', 'json'],
        { cwd: tmp },
      );
      const upperParsed = JSON.parse(upper.stdout) as {
        ci: { score: number; threshold: number; failOn: string; pass: boolean };
      };
      expect(upperParsed.ci.failOn).toBe('warning');
      expect(upperParsed.ci.threshold).toBe(90);

      const padded = await spawnCli(
        cliPath,
        ['ci', '--fail-on', ' error ', '--min-score', '0', '--format', 'json'],
        { cwd: tmp },
      );
      expect(padded.exitCode).toBe(0);
      expect(JSON.parse(padded.stdout).ci.failOn).toBe('error');

      const invalid = await spawnCli(
        cliPath,
        ['ci', '--fail-on', 'critical', '--format', 'json'],
        { cwd: tmp },
      );
      expect(invalid.exitCode).toBe(1);
      expect(invalid.stderr).toContain('--fail-on');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
