import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Command } from 'commander';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CoverageJoinedReport } from '../../src/types.js';
import { coverageTool } from '../../src/mcp/tools/coverage.js';

const execFileAsync = promisify(execFile);

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-coverage-'));
});

afterEach(async () => {
  vi.resetModules();
  vi.doUnmock('../../src/cli/_shared.js');
  await fs.rm(tmp, { recursive: true, force: true });
});

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}

async function setupMonorepoFixture(): Promise<void> {
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'monorepo', private: true, workspaces: ['packages/*'] }, null, 2),
  );
  await fs.mkdir(path.join(tmp, 'packages', 'a', 'src'), { recursive: true });
  await fs.mkdir(path.join(tmp, 'packages', 'b', 'src'), { recursive: true });
  await fs.mkdir(path.join(tmp, 'coverage'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'packages', 'a', 'package.json'),
    JSON.stringify({ name: '@repo/a', version: '1.0.0' }, null, 2),
  );
  await fs.writeFile(
    path.join(tmp, 'packages', 'b', 'package.json'),
    JSON.stringify({ name: '@repo/b', version: '1.0.0' }, null, 2),
  );

  const lcovLines: string[] = [];
  for (let i = 1; i <= 35; i++) {
    const rel = `packages/a/src/file${i}.ts`;
    await fs.writeFile(
      path.join(tmp, rel),
      `export const a${i} = (x: number) => (x > 0 ? x + ${i} : -${i});\n`,
    );
    lcovLines.push(`SF:./${rel}`, 'LF:10', 'LH:2', 'end_of_record');
  }
  for (let i = 1; i <= 2; i++) {
    const rel = `packages/b/src/mod${i}.ts`;
    await fs.writeFile(path.join(tmp, rel), `export const b${i} = ${i};\n`);
    lcovLines.push(`SF:./${rel}`, 'LF:10', 'LH:4', 'end_of_record');
  }
  await fs.writeFile(path.join(tmp, 'coverage', 'lcov.info'), lcovLines.join('\n') + '\n');

  await git(['init', '-b', 'main']);
  await git(['config', 'user.email', 'agent@example.com']);
  await git(['config', 'user.name', 'Agent']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);

  // Give all 35 files in @repo/a higher churn so they fill the default global top-30.
  for (let round = 1; round <= 3; round++) {
    for (let i = 1; i <= 35; i++) {
      await fs.writeFile(
        path.join(tmp, 'packages', 'a', 'src', `file${i}.ts`),
        `export const a${i} = (x: number) => (x > ${round} ? x + ${i} : -${i});\n`,
      );
    }
    await git(['add', 'packages/a']);
    await git(['commit', '-m', `churn round ${round}`]);
  }
}

async function runCoverageCli(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const testProgram = new Command();
  vi.doMock('../../src/cli/_shared.js', () => ({
    program: testProgram,
    getRootPath: () => tmp,
    loadProjectConfig: async () => ({}),
    setupLogLevel: () => {},
    maybeCompactBanner: () => {},
    assertFormatSupported: () => 'json',
  }));

  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...vals) => {
    stdoutChunks.push(vals.map(String).join(' '));
  });
  const errSpy = vi.spyOn(console, 'error').mockImplementation((...vals) => {
    stderrChunks.push(vals.map(String).join(' '));
  });
  try {
    const { registerCoverage } = await import('../../src/cli/commands/coverage.js');
    registerCoverage();
    await testProgram.parseAsync(['node', 'projscan', 'coverage', ...args]);
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { stdout: stdoutChunks.join('\n'), stderr: stderrChunks.join('\n') };
}

test('coverage --package scopes before truncating to limit', async () => {
  await setupMonorepoFixture();

  const { stdout, stderr } = await runCoverageCli(['--package', '@repo/b']);
  expect(stderr).toBe('');
  const report = (JSON.parse(stdout) as { coverage: CoverageJoinedReport }).coverage;
  expect(report.available).toBe(true);
  expect(report.entries.length).toBeGreaterThan(0);
  expect(report.entries.every((e) => e.relativePath.startsWith('packages/b/'))).toBe(true);
}, 120_000);

test('coverage --package warns on unknown package name', async () => {
  await setupMonorepoFixture();

  const { stdout, stderr } = await runCoverageCli(['--package', 'does-not-exist']);
  expect(stderr).toMatch(/Unknown package "does-not-exist"/);
  expect(stderr).toMatch(/@repo\/b/);
  const report = (JSON.parse(stdout) as { coverage: CoverageJoinedReport }).coverage;
  expect(report.available).toBe(true);
  expect(report.entries).toEqual([]);
}, 120_000);

test('coverage --changed-only scopes before truncating to limit', async () => {
  await setupMonorepoFixture();
  await git(['checkout', '-b', 'feature/b-change']);
  await fs.writeFile(
    path.join(tmp, 'packages', 'b', 'src', 'mod1.ts'),
    'export const b1 = 42;\n',
  );
  await git(['add', 'packages/b/src/mod1.ts']);
  await git(['commit', '-m', 'change mod1']);

  const { stdout } = await runCoverageCli(['--changed-only', '--base-ref', 'main']);
  const report = (JSON.parse(stdout) as { coverage: CoverageJoinedReport }).coverage;
  expect(report.available).toBe(true);
  expect(report.entries.map((e) => e.relativePath)).toEqual(['packages/b/src/mod1.ts']);
}, 120_000);

test('coverage --limit 200 is not silently capped at 100 by analyzeHotspots', async () => {
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.mkdir(path.join(tmp, 'coverage'), { recursive: true });
  const lcovLines: string[] = [];
  for (let i = 1; i <= 115; i++) {
    const rel = `src/f${i}.ts`;
    await fs.writeFile(
      path.join(tmp, rel),
      `export const f${i} = (x: number) => (x > 0 ? x + ${i} : -${i});\n`,
    );
    lcovLines.push(`SF:./${rel}`, 'LF:10', 'LH:5', 'end_of_record');
  }
  await fs.writeFile(path.join(tmp, 'coverage', 'lcov.info'), lcovLines.join('\n') + '\n');
  await git(['init', '-b', 'main']);
  await git(['config', 'user.email', 'agent@example.com']);
  await git(['config', 'user.name', 'Agent']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);

  const { stdout } = await runCoverageCli(['--limit', '200']);
  const report = (JSON.parse(stdout) as { coverage: CoverageJoinedReport }).coverage;
  expect(report.available).toBe(true);
  expect(report.entries).toHaveLength(115);
}, 120_000);

test('projscan_coverage MCP tool scopes package before truncating to limit', async () => {
  await setupMonorepoFixture();

  const result = (await coverageTool.handler({ package: '@repo/b', limit: 10 }, tmp)) as {
    available: boolean;
    entries: Array<{ relativePath: string }>;
  };
  expect(result.available).toBe(true);
  expect(result.entries.length).toBeGreaterThan(0);
  expect(result.entries.every((e) => e.relativePath.startsWith('packages/b/'))).toBe(true);
}, 120_000);
