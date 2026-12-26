import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { renderSimulateMarkdown } from '../../src/cli/commands/simulate.js';
import type { SimulateReport } from '../../src/types/simulate.js';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-simulate-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    `${JSON.stringify(
      {
        name: 'fixture',
        version: '1.0.0',
        type: 'module',
        scripts: { test: 'vitest run' },
        devDependencies: { vitest: '^3.0.0' },
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(path.join(tmp, '.gitignore'), '.env\n.projscan-memory/\n');
  await fs.mkdir(path.join(tmp, 'src/core'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    "export function buildBugHuntReport(findings: string[]): string[] { return findings; }\n",
  );
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.test.ts'),
    "import { buildBugHuntReport } from './bugHunt.js';\ntest('builds report', () => buildBugHuntReport([]));\n",
  );
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('simulate renders risk delta JSON', async () => {
  const result = await runCli([
    'simulate',
    '--plan',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.schemaVersion).toBe(1);
  expect(report.verdict).toBe('worth-doing');
  expect(report.filesLikelyTouched[0].path).toBe('src/core/bugHunt.ts');
  expect(report.testsLikelyAffected).toContain('src/core/bugHunt.test.ts');
  expect(report.recommendedAlternative.id).toBe('bounded-extraction');
  expect(report.alternatives.map((option: { id: string }) => option.id)).toEqual([
    'bounded-extraction',
    'test-first',
    'leave-unchanged',
  ]);
  expect(report.proofCommands).toContain(
    'projscan simulate --plan "split bugHunt.ts into ranking, evidence, and output modules" --format json',
  );
});

test('simulate renders markdown', async () => {
  const result = await runCli([
    'simulate',
    '--plan',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--format',
    'markdown',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('# Projscan Simulate');
  expect(result.stdout).toContain('## Alternatives');
  expect(result.stdout).toContain('Recommended: bounded-extraction');
  expect(result.stdout).toContain('## Files Likely Touched');
  expect(result.stdout).toContain('## Rollout Plan');
});

test('simulate console names the recommended alternative', async () => {
  const result = await runCli([
    'simulate',
    '--plan',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('Recommended Alternative');
  expect(result.stdout).toContain('bounded-extraction');
});

test('simulate rejects unsupported formats through the shared matrix', async () => {
  const result = await runCli([
    'simulate',
    '--plan',
    'split bugHunt.ts',
    '--format',
    'sarif',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('projscan simulate does not support --format sarif');
});

test('simulate requires a plan', async () => {
  const result = await runCli(['simulate', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('required option');
});

test.each(['', '   '])('simulate rejects empty or whitespace --plan %j in json and console modes', async (plan) => {
  const jsonResult = await runCli(['simulate', '--plan', plan, '--format', 'json', '--quiet']);
  expect(jsonResult.exitCode).toBe(1);
  const payload = JSON.parse(jsonResult.stdout);
  expect(payload).toEqual({ ok: false, error: 'simulate requires a non-empty plan' });

  const consoleResult = await runCli(['simulate', '--plan', plan, '--quiet']);
  expect(consoleResult.exitCode).toBe(1);
  expect(consoleResult.stderr).toContain('simulate requires a non-empty plan');
});

test.each(['0', '-2', 'abc', '1.5', '2abc'])(
  'simulate rejects invalid --max-files %s cleanly',
  async (value) => {
    const result = await runCli([
      'simulate',
      '--plan',
      'split bugHunt.ts',
      '--max-files',
      value,
      '--format',
      'json',
      '--quiet',
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--max-files');
    expect(result.stderr).toContain('value must be a positive integer');
    expect(result.stderr).not.toMatch(/^\s+at\s+/m);
  },
);

test('renderSimulateMarkdown formats non-finite and negative risk deltas safely', () => {
  const makeAlternative = (
    id: 'bounded-extraction' | 'test-first' | 'leave-unchanged',
    riskDelta: number,
  ) => ({
    id,
    title: id,
    summary: 'summary',
    riskDelta,
    blastRadius: 1,
    confidence: 'medium' as const,
    proofCommands: ['npm test'],
    reason: 'reason',
    tradeoffs: ['tradeoff'],
  });
  const baseReport: SimulateReport = {
    schemaVersion: 1,
    plan: 'test plan',
    verdict: 'worth-doing',
    confidence: 'medium',
    summary: 'summary',
    filesLikelyTouched: [],
    testsLikelyAffected: [],
    contractsLikelyAffected: [],
    riskDelta: {
      baselineScore: 70,
      projectedScore: 65,
      delta: -5,
      basis: ['test'],
    },
    rolloutPlan: [],
    proofCommands: [],
    evidence: [],
    alternatives: [
      makeAlternative('bounded-extraction', Number.NaN),
      makeAlternative('test-first', Number.POSITIVE_INFINITY),
      makeAlternative('leave-unchanged', Number.NEGATIVE_INFINITY),
    ],
    recommendedAlternative: makeAlternative('bounded-extraction', -3),
    warnings: [],
  };

  const md = renderSimulateMarkdown(baseReport);
  expect(md).toContain('- **Risk delta:** -5');
  expect(md).not.toContain('+NaN');
  expect(md).not.toContain('+Infinity');
  expect(md).not.toContain('+-');

  const nonFiniteTop = renderSimulateMarkdown({
    ...baseReport,
    riskDelta: { ...baseReport.riskDelta, delta: Number.NaN },
  });
  expect(nonFiniteTop).toContain('- **Risk delta:** +0');
  expect(nonFiniteTop).not.toContain('+NaN');
  expect(nonFiniteTop).not.toContain('+Infinity');
  expect(nonFiniteTop).not.toContain('+-');
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp, maxBuffer: 4 * 1024 * 1024 });
}
