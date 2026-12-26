import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;
let outsideDir: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-file-'));
  outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-file-outside-'));
  await fs.writeFile(path.join(outsideDir, 'secret.ts'), 'export const secret = 1;\n');
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src', 'index.ts'),
    'export function greet(name: string): string {\n  return `hi ${name}`;\n}\n',
  );
  await fs.symlink(path.join(outsideDir, 'secret.ts'), path.join(tmp, 'src', 'escape.ts'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.rm(outsideDir, { recursive: true, force: true });
});

test('file reports an existing file in json, markdown, and console formats', async () => {
  const jsonResult = await runCli(['file', 'src/index.ts', '--format', 'json', '--quiet']);
  expect(jsonResult.exitCode).toBe(0);
  const payload = JSON.parse(jsonResult.stdout);
  expect(payload.schemaVersion).toBe(2);
  expect(payload.file.exists).toBe(true);
  expect(payload.file.relativePath).toBe('src/index.ts');

  const mdResult = await runCli(['file', 'src/index.ts', '--format', 'markdown', '--quiet']);
  expect(mdResult.exitCode).toBe(0);
  expect(mdResult.stdout).toContain('# File: src/index.ts');

  const consoleResult = await runCli(['file', 'src/index.ts', '--quiet']);
  expect(consoleResult.exitCode).toBe(0);
  expect(consoleResult.stdout).toContain('File Report');
  expect(consoleResult.stdout).toContain('src/index.ts');
});

test.each([
  ['missing.ts'],
  ['../outside.ts'],
  ['/etc/passwd'],
  ['src/escape.ts'],
  ['src'],
])('file emits structured json error payload with exit code 1 for %s', async (target) => {
  const result = await runCli(['file', target, '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(1);
  const payload = JSON.parse(result.stdout);
  expect(payload.schemaVersion).toBe(2);
  expect(payload.file.exists).toBe(false);
  expect(typeof payload.file.reason).toBe('string');
  expect(payload.file.reason.length).toBeGreaterThan(0);
});

test('file emits markdown unavailable output with exit code 1 for missing file', async () => {
  const result = await runCli(['file', 'missing.ts', '--format', 'markdown', '--quiet']);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toContain('# File: missing.ts');
  expect(result.stdout).toContain('> File not found');
});

test('file emits console unavailable output with exit code 1 for missing file', async () => {
  const result = await runCli(['file', 'missing.ts', '--quiet']);

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toContain('File Report');
  expect(result.stdout).toContain('File not found');
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp, maxBuffer: 4 * 1024 * 1024 });
}
