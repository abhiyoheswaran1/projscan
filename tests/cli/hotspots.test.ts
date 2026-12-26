import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { spawnCli } from '../helpers/cli.js';
import type { HotspotReport } from '../../src/types.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');
const execFileAsync = promisify(execFile);

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-hotspots-'));
});

afterEach(async () => {
  vi.resetModules();
  vi.doUnmock('../../src/cli/_shared.js');
  vi.doUnmock('../../src/core/repositoryScanner.js');
  vi.doUnmock('../../src/core/issueEngine.js');
  vi.doUnmock('../../src/core/coverageParser.js');
  vi.doUnmock('../../src/core/codeGraph.js');
  vi.doUnmock('../../src/core/indexCache.js');
  vi.doUnmock('../../src/core/hotspotAnalyzer.js');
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
  await fs.writeFile(
    path.join(tmp, 'packages', 'a', 'package.json'),
    JSON.stringify({ name: '@repo/a', version: '1.0.0' }, null, 2),
  );
  await fs.writeFile(
    path.join(tmp, 'packages', 'b', 'package.json'),
    JSON.stringify({ name: '@repo/b', version: '1.0.0' }, null, 2),
  );

  for (let i = 1; i <= 12; i++) {
    await fs.writeFile(
      path.join(tmp, 'packages', 'a', 'src', `file${i}.ts`),
      `export const a${i} = (x: number) => (x > 0 ? x + ${i} : -${i});\n`,
    );
  }
  for (let i = 1; i <= 2; i++) {
    await fs.writeFile(
      path.join(tmp, 'packages', 'b', 'src', `mod${i}.ts`),
      `export const b${i} = ${i};\n`,
    );
  }

  await git(['init']);
  await git(['config', 'user.email', 'agent@example.com']);
  await git(['config', 'user.name', 'Agent']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);

  // Give all 12 files in @repo/a higher churn so they fill the global top-10.
  for (let round = 1; round <= 3; round++) {
    for (let i = 1; i <= 12; i++) {
      await fs.writeFile(
        path.join(tmp, 'packages', 'a', 'src', `file${i}.ts`),
        `export const a${i} = (x: number) => (x > ${round} ? x + ${i} : -${i});\n`,
      );
    }
    await git(['add', 'packages/a']);
    await git(['commit', '-m', `churn round ${round}`]);
  }
}

test('hotspots --package scopes ranking and totalFilesRanked before truncating to limit', async () => {
  await setupMonorepoFixture();

  const result = await spawnCli(
    cliPath,
    ['hotspots', '--package', '@repo/b', '--limit', '5', '--format', 'json', '--quiet'],
    { cwd: tmp },
  );

  expect(result.exitCode).toBe(0);
  const report = (JSON.parse(result.stdout) as { hotspots: HotspotReport }).hotspots;
  expect(report.available).toBe(true);
  expect(report.hotspots.length).toBeGreaterThan(0);
  expect(report.hotspots.every((h) => h.relativePath.startsWith('packages/b/'))).toBe(true);
  expect(report.totalFilesRanked).toBe(2);
}, 120_000);

test('hotspots clamps --limit 0 to 1 and falls back non-numeric limits to 10', async () => {
  await setupMonorepoFixture();

  const clamped = await spawnCli(
    cliPath,
    ['hotspots', '--limit', '0', '--format', 'json', '--quiet'],
    { cwd: tmp },
  );
  expect(clamped.exitCode).toBe(0);
  const clampedReport = (JSON.parse(clamped.stdout) as { hotspots: HotspotReport }).hotspots;
  expect(clampedReport.hotspots).toHaveLength(1);

  const fallback = await spawnCli(
    cliPath,
    ['hotspots', '--limit', 'abc', '--format', 'json', '--quiet'],
    { cwd: tmp },
  );
  expect(fallback.exitCode).toBe(0);
  const fallbackReport = (JSON.parse(fallback.stdout) as { hotspots: HotspotReport }).hotspots;
  expect(fallbackReport.hotspots).toHaveLength(10);
}, 120_000);

test('hotspots falls back to 10 when config.hotspots.limit is non-finite', async () => {
  const { Command } = await import('commander');
  const testProgram = new Command();
  const analyzeHotspotsMock = vi.fn().mockResolvedValue({
    available: true,
    window: { since: '12 months ago', commitsScanned: 0 },
    hotspots: [],
    totalFilesRanked: 0,
  });

  vi.doMock('../../src/cli/_shared.js', () => ({
    program: testProgram,
    getRootPath: () => tmp,
    loadProjectConfig: async () => ({ hotspots: { limit: Number.NaN } }),
    setupLogLevel: () => {},
    maybeCompactBanner: () => {},
    assertFormatSupported: () => 'json',
  }));
  vi.doMock('../../src/core/repositoryScanner.js', () => ({
    scanRepository: async () => ({ files: [], totalFiles: 0, totalSizeBytes: 0 }),
  }));
  vi.doMock('../../src/core/issueEngine.js', () => ({
    collectIssues: async () => [],
  }));
  vi.doMock('../../src/core/coverageParser.js', () => ({
    parseCoverage: async () => ({ available: false }),
    coverageMap: () => new Map(),
  }));
  vi.doMock('../../src/core/codeGraph.js', () => ({
    buildCodeGraph: async () => ({}),
  }));
  vi.doMock('../../src/core/indexCache.js', () => ({
    loadCachedGraph: async () => null,
    saveCachedGraph: async () => {},
  }));
  vi.doMock('../../src/core/hotspotAnalyzer.js', () => ({
    analyzeHotspots: analyzeHotspotsMock,
  }));

  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const { registerHotspots } = await import('../../src/cli/commands/hotspots.js');
    registerHotspots();
    await testProgram.parseAsync(['node', 'projscan', 'hotspots']);
    expect(analyzeHotspotsMock).toHaveBeenCalledTimes(1);
    expect(analyzeHotspotsMock.mock.calls[0]?.[3]?.limit).toBe(10);
  } finally {
    logSpy.mockRestore();
  }
});
