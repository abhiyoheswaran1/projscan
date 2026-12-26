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
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-structure-'));
  await write(
    'package.json',
    JSON.stringify({ name: 'root-mono', workspaces: ['packages/*'] }),
  );
  await write('packages/pkg-a/package.json', JSON.stringify({ name: 'pkg-a' }));
  await write('packages/pkg-a/src/index.ts', 'export const a = 1;\n');
  await write('packages/pkg-empty/package.json', JSON.stringify({ name: 'pkg-empty' }));
  await write('README.md', '# Monorepo\n');
  await write(
    '.projscanrc.json',
    JSON.stringify({ ignore: ['packages/pkg-empty/**'] }),
  );
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('structure --package scopes tree to a valid workspace package', async () => {
  const result = await runCli(['structure', '--package', 'pkg-a', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.structure.path).toBe('packages/pkg-a');
  expect(payload.structure.totalFileCount).toBeGreaterThan(0);
  expect(payload.structure.children.some((c: { name: string }) => c.name === 'src')).toBe(true);
});

test('structure --package returns an empty scoped node for an ignored workspace package', async () => {
  const result = await runCli([
    'structure',
    '--package',
    'pkg-empty',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.structure).toEqual({
    name: 'pkg-empty',
    path: 'packages/pkg-empty',
    children: [],
    fileCount: 0,
    totalFileCount: 0,
  });
});

test('structure --package returns an empty scoped node for an unknown package name', async () => {
  const result = await runCli([
    'structure',
    '--package',
    'does-not-exist',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.structure).toEqual({
    name: 'does-not-exist',
    path: 'does-not-exist',
    children: [],
    fileCount: 0,
    totalFileCount: 0,
  });
});

test('structure --package normalizes leading ./ on workspace relative paths', async () => {
  await fs.rm(path.join(tmp, 'package.json'));
  await write('nx.json', JSON.stringify({}));
  await write(
    'workspace.json',
    JSON.stringify({ projects: { 'pkg-a': { root: './packages/pkg-a/' } } }),
  );

  const result = await runCli(['structure', '--package', 'pkg-a', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.structure.path).toBe('packages/pkg-a');
  expect(payload.structure.totalFileCount).toBeGreaterThan(0);
});
