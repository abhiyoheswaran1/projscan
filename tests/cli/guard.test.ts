import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}

async function runCli(args: string[]) {
  return spawnCli(cliPath, args, { cwd: tmp });
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-guard-'));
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
  await fs.mkdir(path.join(tmp, 'tests/core'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    'export function buildBugHuntReport(findings: string[]): string[] { return findings; }\n',
  );
  await fs.writeFile(
    path.join(tmp, 'tests/core/bugHunt.test.ts'),
    "test('builds report', () => undefined);\n",
  );
  await git(['init']);
  await git(['config', 'user.email', 'projscan@example.test']);
  await git(['config', 'user.name', 'Projscan Test']);
  await git(['config', 'commit.gpgsign', 'false']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function saveContract(contractPath = '.projscan/proof-contract.json') {
  const saved = await runCli([
    'prove',
    '--intent',
    'update bugHunt.ts',
    '--save-contract',
    contractPath,
    '--format',
    'json',
    '--quiet',
  ]);
  expect(saved.exitCode).toBe(0);
  return JSON.parse(saved.stdout).contract as { proofCommands: string[] };
}

test('guard exits 3 with --fail-on-drift when contract is missing and 0 without it', async () => {
  const missingWithoutFlag = await runCli(['guard', '--format', 'json', '--quiet']);
  expect(missingWithoutFlag.exitCode).toBe(0);
  const report = JSON.parse(missingWithoutFlag.stdout);
  expect(report.status).toBe('blocked');
  expect(report.exitCode).toBe(3);

  const missingWithFlag = await runCli([
    'guard',
    '--fail-on-drift',
    '--format',
    'markdown',
    '--quiet',
  ]);
  expect(missingWithFlag.exitCode).toBe(3);
  expect(missingWithFlag.stdout).toContain('# Projscan Guard');
  expect(missingWithFlag.stdout).toContain('**Status:** blocked');
});

test('guard exits 2 with --fail-on-drift on scope drift and 0 for attention', async () => {
  const contract = await saveContract();
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    'export function buildBugHuntReport(findings: string[]): string[] { return [...findings]; }\n',
  );

  // Proof has not run yet -> attention (exitCode 0 even with --fail-on-drift).
  const attention = await runCli([
    'guard',
    '--contract',
    '.projscan/proof-contract.json',
    '--fail-on-drift',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(attention.exitCode).toBe(0);
  expect(JSON.parse(attention.stdout).status).toBe('attention');

  // Record all required commands as passing before drifting.
  for (const command of contract.proofCommands) {
    const rec = await runCli([
      'prove',
      '--record-command',
      command,
      '--exit-code',
      '0',
      '--duration-ms',
      '10',
      '--format',
      'json',
      '--quiet',
    ]);
    expect(rec.exitCode).toBe(0);
  }

  // Touch an unrelated file outside allowed scope -> drift (exitCode 2).
  await fs.writeFile(path.join(tmp, 'outside.txt'), 'unexpected change\n');
  const drift = await runCli([
    'guard',
    '--contract',
    '.projscan/proof-contract.json',
    '--fail-on-drift',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(drift.exitCode).toBe(2);
  const driftReport = JSON.parse(drift.stdout);
  expect(driftReport.status).toBe('drift');
  expect(driftReport.drift.files).toContain('outside.txt');
});

test('guard exits 0 with --fail-on-drift when scope and proof are clear', async () => {
  const contract = await saveContract();
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    'export function buildBugHuntReport(findings: string[]): string[] { return [...findings]; }\n',
  );
  await fs.writeFile(
    path.join(tmp, 'tests/core/bugHunt.test.ts'),
    "test('builds report copy', () => undefined);\n",
  );
  for (const command of contract.proofCommands) {
    const rec = await runCli([
      'prove',
      '--record-command',
      command,
      '--record-source',
      'mission',
      '--exit-code',
      '0',
      '--duration-ms',
      '10',
      '--format',
      'json',
      '--quiet',
    ]);
    expect(rec.exitCode).toBe(0);
  }

  const clear = await runCli([
    'guard',
    '--contract',
    '.projscan/proof-contract.json',
    '--fail-on-drift',
    '--format',
    'json',
    '--quiet',
  ]);
  expect(clear.exitCode).toBe(0);
  expect(JSON.parse(clear.stdout).status).toBe('clear');
});

test('guard rejects non-integer, zero, negative, and trailing-text --interval-ms values', async () => {
  for (const bad of ['500ms', '1.5', '0', '-10', 'abc']) {
    const result = await runCli(['guard', '--interval-ms', bad, '--quiet']);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain('positive integer');
  }
});
