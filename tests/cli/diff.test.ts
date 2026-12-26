import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-diff-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('diff --save-baseline honors --baseline and emits clean JSON when --format json is set', async () => {
  const customBaseline = 'custom.json';
  const result = await spawnCli(
    cliPath,
    ['diff', '--save-baseline', '--baseline', customBaseline, '--format', 'json', '--quiet'],
    { cwd: tmp },
  );

  expect(result.exitCode).toBe(0);
  const parsed = JSON.parse(result.stdout);
  expect(parsed.schemaVersion).toBe(2);
  expect(parsed.baseline.saved).toBe(true);
  expect(path.basename(parsed.baseline.path)).toBe(customBaseline);

  const saved = JSON.parse(await fs.readFile(path.join(tmp, customBaseline), 'utf-8'));
  expect(typeof saved.score).toBe('number');
  expect(Array.isArray(saved.issues)).toBe(true);

  const defaultExists = await fs
    .access(path.join(tmp, '.projscan-baseline.json'))
    .then(() => true)
    .catch(() => false);
  expect(defaultExists).toBe(false);
});

test('diff --save-baseline honors --baseline and emits Markdown when --format markdown is set', async () => {
  const customBaseline = 'custom-md.json';
  const result = await spawnCli(
    cliPath,
    ['diff', '--save-baseline', '--baseline', customBaseline, '--format', 'markdown', '--quiet'],
    { cwd: tmp },
  );

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('# Baseline Saved');
  expect(result.stdout).toContain(customBaseline);
  expect(result.stdout).not.toMatch(/\u001b\[/);

  const saved = JSON.parse(await fs.readFile(path.join(tmp, customBaseline), 'utf-8'));
  expect(typeof saved.score).toBe('number');
});

test('diff reports missing baseline when .projscan-baseline.json does not exist', async () => {
  const result = await spawnCli(cliPath, ['diff', '--quiet'], { cwd: tmp });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('No baseline found');
});

test('diff surfaces invalid-JSON error instead of missing-baseline hint for corrupt baseline', async () => {
  await fs.writeFile(path.join(tmp, '.projscan-baseline.json'), '{ not valid json');
  const result = await spawnCli(cliPath, ['diff', '--quiet'], { cwd: tmp });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toMatch(/Invalid JSON in .*\.projscan-baseline\.json/);
  expect(result.stderr).not.toContain('No baseline found');
});

test('diff surfaces invalid-baseline error instead of missing-baseline hint for malformed shape', async () => {
  await fs.writeFile(path.join(tmp, '.projscan-baseline.json'), JSON.stringify({ score: 'bad' }));
  const result = await spawnCli(cliPath, ['diff', '--quiet'], { cwd: tmp });

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toMatch(/Invalid baseline in .*\.projscan-baseline\.json/);
  expect(result.stderr).not.toContain('No baseline found');
});
