import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-taint-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function writeDeepChain(): Promise<void> {
  const hops = 14;
  const lines = [
    `import { exec } from 'child_process';`,
    `export function entry() { return step1(process.env.SECRET); }`,
  ];
  for (let i = 1; i < hops; i += 1) {
    lines.push(`function step${i}(v: unknown) { return step${i + 1}(v); }`);
  }
  lines.push(`function step${hops}(v: unknown) { exec(String(v)); }`);
  await fs.writeFile(path.join(tmp, 'src', 'deep.ts'), lines.join('\n') + '\n');
}

async function writeTwoFlows(): Promise<void> {
  await fs.writeFile(
    path.join(tmp, 'src', 'flows.ts'),
    `import { exec, spawn } from 'child_process';

export function readA() {
  return process.env.A;
}

export function readB() {
  return process.env.B;
}

export function runExec(value: string | undefined) {
  exec(value ?? 'echo a');
}

export function runSpawn(value: string | undefined) {
  spawn(value ?? 'echo b');
}

export function flowA() {
  return runExec(readA());
}

export function flowB() {
  return runSpawn(readB());
}

export function directA() {
  exec(process.env.C ?? '');
}

export function directB() {
  spawn(process.env.D ?? '');
}
`,
  );
}

test('taint --format json preserves traversal truncation when flowCount <= limit', async () => {
  await writeDeepChain();
  const result = await runCli(['taint', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.available).toBe(true);
  expect(payload.flowCount).toBe(0);
  expect(payload.truncated).toBe(true);
  expect(payload.maxDepth).toBe(12);
  expect(payload.truncatedSources).toEqual(
    expect.arrayContaining([expect.stringContaining('entry')]),
  );
});

test('taint console output warns about traversal truncation even when flowCount is 0', async () => {
  await writeDeepChain();
  const result = await runCli(['taint', '--quiet']);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('No source-to-sink flows detected.');
  expect(result.stdout).toContain('Traversal truncated');
  expect(result.stdout).toContain('max depth 12');
  expect(result.stdout).toContain('entry');
});

test('taint --limit slices flows and marks truncated: true', async () => {
  await writeTwoFlows();
  const result = await runCli(['taint', '--limit', '1', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.available).toBe(true);
  expect(payload.flowCount).toBeGreaterThanOrEqual(2);
  expect(payload.flows).toHaveLength(1);
  expect(payload.truncated).toBe(true);
});

test.each(['0', '-1', 'abc'])('taint rejects invalid --limit %s', async (invalidLimit) => {
  await writeTwoFlows();
  const result = await runCli(['taint', '--limit', invalidLimit, '--quiet']);

  expect(result.exitCode).not.toBe(0);
  expect(`${result.stdout}\n${result.stderr}`).toContain('value must be a positive integer');
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp });
}
