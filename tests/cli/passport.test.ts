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
const PASSPORT_CLI_TEST_TIMEOUT_MS = 120_000;

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-passport-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    `${JSON.stringify(
      {
        name: 'fixture',
        version: '1.0.0',
        type: 'module',
        scripts: { test: 'vitest run', typecheck: 'tsc --noEmit' },
        devDependencies: { vitest: '^3.0.0', typescript: '^5.0.0' },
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
    'export function buildBugHuntReport(findings: string[]): string[] { return findings.map((f) => f.toUpperCase()); }\n',
  );
  await fs.writeFile(
    path.join(tmp, 'tests/core/bugHunt.test.ts'),
    "import { buildBugHuntReport } from '../../src/core/bugHunt.js';\ntest('builds', () => expect(buildBugHuntReport(['a'])).toEqual(['A']));\n",
  );
  await git(['init']);
  await git(['config', 'user.email', 'projscan@example.test']);
  await git(['config', 'user.name', 'Projscan Test']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('passport renders JSON output with --intent', async () => {
  const result = await runCli([
    'passport',
    '--intent',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const passport = JSON.parse(result.stdout);
  expect(passport.schemaVersion).toBe(1);
  expect(passport.kind).toBe('agent-change-passport');
  expect(passport.boundary.allowedFiles).toContain('src/core/bugHunt.ts');
  expect(passport.receipt.scopeStatus).toBeDefined();
}, PASSPORT_CLI_TEST_TIMEOUT_MS);

test('passport renders markdown output with --intent', async () => {
  const result = await runCli([
    'passport',
    '--intent',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--format',
    'markdown',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('# Projscan Agent Change Passport');
  expect(result.stdout).toContain('## Boundary');
  expect(result.stdout).toContain('## Receipt');
  expect(result.stdout).toContain('## Next Commands');
}, PASSPORT_CLI_TEST_TIMEOUT_MS);

test('passport renders console output with --intent', async () => {
  const result = await runCli([
    'passport',
    '--intent',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('Projscan Passport:');
  expect(result.stdout).toContain('Reviewer');
  expect(result.stdout).toContain('Boundary');
  expect(result.stdout).toContain('Receipt');
  expect(result.stdout).toContain('Next Commands');
}, PASSPORT_CLI_TEST_TIMEOUT_MS);

test('passport supports --emit-baseframe with --task-id', async () => {
  const taskId = 'passport-cli-task-20261226-01';
  const result = await runCli([
    'passport',
    '--intent',
    'Implement password reset',
    '--emit-baseframe',
    '--task-id',
    taskId,
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const passport = JSON.parse(result.stdout);
  expect(passport.baseframe?.taskId).toBe(taskId);
  expect(passport.baseframe?.assessmentPath).toBe(
    `.baseframe/evidence/${taskId}/projscan-assessment.json`,
  );
  await expect(
    fs.access(path.join(tmp, '.baseframe', 'evidence', taskId, 'projscan-assessment.json')),
  ).resolves.toBeUndefined();
}, PASSPORT_CLI_TEST_TIMEOUT_MS);

test('passport refuses to overwrite corrupt non-JSON .projscan/passport.json', async () => {
  const passportPath = path.join(tmp, '.projscan', 'passport.json');
  await fs.mkdir(path.dirname(passportPath), { recursive: true });
  await fs.writeFile(passportPath, '{corrupt');

  const result = await runCli([
    'passport',
    '--intent',
    'split bugHunt.ts into ranking, evidence, and output modules',
    '--output',
    '.projscan/passport.json',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('Refusing to overwrite existing output that is not an Agent Change Passport');
  expect(await fs.readFile(passportPath, 'utf-8')).toBe('{corrupt');
}, PASSPORT_CLI_TEST_TIMEOUT_MS);

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp, maxBuffer: 4 * 1024 * 1024 });
}

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}
