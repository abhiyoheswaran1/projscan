import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

async function write(rel: string, content: string): Promise<void> {
  const full = path.join(tmp, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf-8');
}

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp });
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-coupling-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('coupling handles an empty code graph cleanly', async () => {
  await write('README.md', '# Empty repo\n');

  const result = await runCli(['coupling', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.coupling.files).toEqual([]);
  expect(payload.coupling.totalFiles).toBe(0);
  expect(payload.coupling.totalCycles).toBe(0);
});

test('coupling supports --cycles-only, --file, and --limit', async () => {
  await write('package.json', JSON.stringify({ name: 'fixture' }));
  await write('src/a.ts', `import { b } from './b.js';\nexport const a = () => b;\n`);
  await write('src/b.ts', `import { a } from './a.js';\nexport const b = () => a;\n`);
  await write('src/leaf.ts', `export const leaf = 1;\n`);

  const cyclesResult = await runCli([
    'coupling',
    '--cycles-only',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(cyclesResult.exitCode).toBe(0);
  const cyclesPayload = JSON.parse(cyclesResult.stdout);
  const cyclePaths = cyclesPayload.coupling.files.map((f: { relativePath: string }) => f.relativePath);
  expect(cyclePaths).toEqual(expect.arrayContaining(['src/a.ts', 'src/b.ts']));
  expect(cyclePaths).not.toContain('src/leaf.ts');
  expect(cyclesPayload.coupling.totalCycles).toBeGreaterThanOrEqual(1);

  const fileResult = await runCli([
    'coupling',
    '--file',
    'src/leaf.ts',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(fileResult.exitCode).toBe(0);
  const filePayload = JSON.parse(fileResult.stdout);
  expect(filePayload.coupling.files.map((f: { relativePath: string }) => f.relativePath)).toEqual([
    'src/leaf.ts',
  ]);

  const limitResult = await runCli(['coupling', '--limit', '1', '--format', 'json', '--quiet']);
  expect(limitResult.exitCode).toBe(0);
  const limitPayload = JSON.parse(limitResult.stdout);
  expect(limitPayload.coupling.files).toHaveLength(1);
});

test('coupling --package filters results to the requested workspace package', async () => {
  await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
  await write('packages/alpha/package.json', JSON.stringify({ name: 'alpha' }));
  await write('packages/beta/package.json', JSON.stringify({ name: 'beta' }));
  await write(
    'packages/alpha/src/index.ts',
    `import { beta } from '../../beta/src/index.js';\nexport const alpha = beta;\n`,
  );
  await write('packages/beta/src/index.ts', `export const beta = 1;\n`);

  const result = await runCli(['coupling', '--package', 'alpha', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  const paths = payload.coupling.files.map((f: { relativePath: string }) => f.relativePath);
  expect(paths).toEqual(['packages/alpha/src/index.ts']);
  expect(payload.coupling.totalCrossPackageEdges).toBeGreaterThanOrEqual(1);
});
