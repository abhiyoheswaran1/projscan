import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;
let linkedWorktreePath: string;

function canonicalPath(value: string): string {
  try {
    return fsSync.realpathSync.native(value);
  } catch {
    return path.resolve(value);
  }
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-proof-broker-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    `${JSON.stringify(
      {
        name: 'billing-fixture',
        version: '1.0.0',
        type: 'module',
        scripts: {
          test: 'vitest run tests/billing/retryPolicy.test.ts',
          'test:billing': 'vitest run tests/billing/retryPolicy.test.ts',
          typecheck: 'tsc --noEmit',
        },
        devDependencies: { typescript: '^5.0.0', vitest: '^3.0.0' },
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(
    path.join(tmp, '.projscanrc.json'),
    `${JSON.stringify(
      {
        proofRecipes: [
          {
            id: 'billing-retry-safety',
            matches: ['src/billing/**'],
            requiredCommands: ['npm run test:billing', 'npm run typecheck'],
            requiredReviewers: ['@billing-platform'],
            forbiddenFiles: ['src/billing/paymentGateway.ts'],
            reason: 'Billing retry changes need focused regression proof and platform review.',
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(path.join(tmp, '.gitignore'), '.env\n.projscan-memory/\n');
  await fs.mkdir(path.join(tmp, 'src/billing'), { recursive: true });
  await fs.mkdir(path.join(tmp, 'tests/billing'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src/billing/retryPolicy.ts'),
    [
      'export function nextRetryDelay(attempt: number): number {',
      '  return Math.min(attempt * 1000, 5000);',
      '}',
      '',
    ].join('\n'),
  );
  await fs.writeFile(
    path.join(tmp, 'tests/billing/retryPolicy.test.ts'),
    "test('caps retry delay', () => undefined);\n",
  );
  await git(['init']);
  await git(['config', 'user.email', 'projscan@example.test']);
  await git(['config', 'user.name', 'Projscan Test']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial billing retry']);
  linkedWorktreePath = path.join(os.tmpdir(), `projscan-cli-proof-broker-linked-${Date.now()}`);
  await git(['worktree', 'add', '-q', '-b', 'agent-b', linkedWorktreePath]);
  await fs.writeFile(
    path.join(linkedWorktreePath, '.projscanrc.json'),
    `${JSON.stringify(
      {
        proofRecipes: [
          {
            id: 'linked-billing-proof',
            matches: ['src/billing/**'],
            requiredCommands: ['npm run test:billing'],
            requiredReviewers: ['@linked-billing'],
            forbiddenFiles: ['src/billing/paymentGateway.ts'],
            reason: 'Linked worktree proof policy.',
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(
    path.join(tmp, 'src/billing/retryPolicy.ts'),
    [
      'export function nextRetryDelay(attempt: number): number {',
      '  const exponential = 2 ** Math.max(attempt - 1, 0) * 250;',
      '  return Math.min(exponential, 8000);',
      '}',
      '',
    ].join('\n'),
  );
  await fs.writeFile(
    path.join(linkedWorktreePath, 'src/billing/retryPolicy.ts'),
    [
      'export function nextRetryDelay(attempt: number): number {',
      '  const exponential = 2 ** Math.max(attempt - 1, 0) * 500;',
      '  return Math.min(exponential, 9000);',
      '}',
      '',
    ].join('\n'),
  );
});

afterEach(async () => {
  if (linkedWorktreePath) {
    await execFileAsync('git', ['worktree', 'remove', '--force', linkedWorktreePath], { cwd: tmp }).catch(
      () => undefined,
    );
    await fs.rm(linkedWorktreePath, { recursive: true, force: true });
  }
  await fs.rm(tmp, { recursive: true, force: true });
});

test('proof-broker renders JSON, PR-comment markdown, and console handoff output', async () => {
  const json = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic?',
    '--save-contract',
    '.projscan/proof-contract.json',
    '--output-passport',
    '.projscan/passport.json',
    '--base-ref',
    'HEAD',
    '--ledger',
    '.projscan/proof-ledger.jsonl',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(json.exitCode).toBe(0);
  const report = JSON.parse(json.stdout);
  expect(report.kind).toBe('proof-broker');
  expect(report.status).toBe('needs-proof');
  expect(report.reviewer.action).toBe('run-proof');
  expect(report.requiredReviewers).toContain('@billing-platform');
  expect(report.requiredProof.map((row: { id: string }) => row.id)).toContain(
    'recipe:billing-retry-safety',
  );
  expect(report.artifacts.passportPath).toBe('.projscan/passport.json');

  const markdown = await runCli([
    'proof-broker',
    '--contract',
    '.projscan/proof-contract.json',
    '--pr-comment',
    '--base-ref',
    'HEAD',
    '--ledger',
    '.projscan/proof-ledger.jsonl',
    '--quiet',
  ]);
  expect(markdown.exitCode).toBe(0);
  expect(markdown.stdout).toContain('## Projscan PR Passport');
  expect(markdown.stdout).toContain('### Target');
  expect(markdown.stdout).toContain(canonicalPath(tmp));
  expect(markdown.stdout).toContain('Reviewer action');
  expect(markdown.stdout).toContain('npm run test:billing');
  expect(markdown.stdout).toContain('@billing-platform');

  const consoleResult = await runCli([
    'proof-broker',
    '--contract',
    '.projscan/proof-contract.json',
    '--quiet',
  ]);
  expect(consoleResult.exitCode).toBe(0);
  expect(consoleResult.stdout).toContain('Projscan Proof Broker');
  expect(consoleResult.stdout).toContain('Required Proof');
  expect(consoleResult.stdout).toContain('Recontract');
  expect(consoleResult.stdout).toContain('required: no');
  expect(consoleResult.stdout).toContain('reason: Current change is inside the approved boundary.');
  expect(consoleResult.stdout).toContain(`worktree: ${canonicalPath(tmp)}`);
  expect(consoleResult.stdout).toContain('recommended intent: is my agent allowed to change billing retry logic?');
  expect(consoleResult.stdout).toContain('recommended contract path: .projscan/proof-contract.json');
  expect(consoleResult.stdout).toContain('follow-up commands:');
  expect(consoleResult.stdout).toContain('npm run test:billing');
  expect(consoleResult.stdout).toContain('Next Commands');
});

test('proof-broker bootstrap renders JSON, markdown, and console bootstrap sections', async () => {
  const json = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic?',
    '--bootstrap-contract',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(json.exitCode).toBe(0);
  const report = JSON.parse(json.stdout);
  expect(report.bootstrap.contractPath).toBe('.projscan/proof-contract.json');
  expect(report.prPassport.markdown).toContain('### Bootstrap');
  expect(report.prPassport.markdown).toContain('**Contract path:** `.projscan/proof-contract.json`');

  const markdown = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic?',
    '--bootstrap-contract',
    '--pr-comment',
    '--quiet',
  ]);
  expect(markdown.exitCode).toBe(0);
  expect(markdown.stdout).toContain('### Bootstrap');
  expect(markdown.stdout).toContain('**Contract path:** `.projscan/proof-contract.json`');

  const consoleResult = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic?',
    '--bootstrap-contract',
    '--quiet',
  ]);
  expect(consoleResult.exitCode).toBe(0);
  expect(consoleResult.stdout).toContain('Bootstrap');
});

test('proof-broker bootstrap requires intent', async () => {
  const result = await runCli([
    'proof-broker',
    '--bootstrap-contract',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('proof-broker --bootstrap-contract requires --intent');
});

test('proof-broker bootstrap rejects --contract when bootstrapping a new contract', async () => {
  const result = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic?',
    '--bootstrap-contract',
    '--contract',
    '.projscan/proof-contract.json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(
    'proof-broker --bootstrap-contract cannot be used with --contract; use --save-contract to choose the output path',
  );
});

test('proof-broker targets the linked worktree when run from linked cwd', async () => {
  const result = await runCli(
    [
      'proof-broker',
      '--intent',
      'is my agent allowed to change billing retry logic from a linked worktree?',
      '--save-contract',
      '.projscan/proof-contract.json',
      '--format',
      'json',
      '--quiet',
    ],
    linkedWorktreePath,
  );

  expect(result.exitCode).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.target.effectiveWorktreePath).toBe(canonicalPath(linkedWorktreePath));
  expect(report.target.effectiveWorktreeBranch).toBe('agent-b');
  expect(report.target.gitCommonRoot).toBe(canonicalPath(tmp));
  expect(report.requiredReviewers).toContain('@linked-billing');
  expect(report.requiredProof.map((row: { id: string }) => row.id)).toContain('recipe:linked-billing-proof');
  expect(report.scope.changedFiles).toContain('src/billing/retryPolicy.ts');

  const consoleResult = await runCli(
    ['proof-broker', '--contract', '.projscan/proof-contract.json', '--quiet'],
    linkedWorktreePath,
  );
  expect(consoleResult.exitCode).toBe(0);
  expect(consoleResult.stdout).toContain('Target');
  expect(consoleResult.stdout).toContain(canonicalPath(linkedWorktreePath));
  expect(consoleResult.stdout).toContain('agent-b');
});

test('proof-broker honors --worktree override from the shared root', async () => {
  const result = await runCli([
    'proof-broker',
    '--intent',
    'is my agent allowed to change billing retry logic from the shared root?',
    '--save-contract',
    '.projscan/proof-contract.json',
    '--worktree',
    linkedWorktreePath,
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.target.effectiveWorktreePath).toBe(canonicalPath(linkedWorktreePath));
  expect(report.target.effectiveWorktreeBranch).toBe('agent-b');
  expect(report.target.gitCommonRoot).toBe(canonicalPath(tmp));
  expect(report.requiredReviewers).toContain('@linked-billing');
});

test('proof-broker fails cleanly for a non-worktree override path', async () => {
  const invalidPath = path.join(os.tmpdir(), `projscan-cli-proof-broker-invalid-${Date.now()}`);
  await fs.mkdir(invalidPath, { recursive: true });

  try {
    const result = await runCli([
      'proof-broker',
      '--contract',
      '.projscan/proof-contract.json',
      '--worktree',
      invalidPath,
      '--quiet',
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is not inside a git worktree');
  } finally {
    await fs.rm(invalidPath, { recursive: true, force: true });
  }
});

test('proof-broker falls back to cwd when run inside a non-git directory without --worktree/--root', async () => {
  const nonGitDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-proof-broker-nongit-'));
  await fs.writeFile(
    path.join(nonGitDir, 'package.json'),
    `${JSON.stringify({ name: 'nongit-fixture', version: '1.0.0', type: 'module' }, null, 2)}\n`,
  );
  await fs.mkdir(path.join(nonGitDir, 'src'), { recursive: true });
  await fs.writeFile(path.join(nonGitDir, 'src/index.ts'), 'export const value = 1;\n');

  try {
    const result = await runCli(
      ['proof-broker', '--intent', 'check non-git directory fallback', '--format', 'json', '--quiet'],
      nonGitDir,
    );

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.kind).toBe('proof-broker');
    expect(canonicalPath(report.target.effectiveWorktreePath)).toBe(canonicalPath(nonGitDir));
    expect(report.target.gitCommonRoot).toBeNull();
  } finally {
    await fs.rm(nonGitDir, { recursive: true, force: true });
  }
});

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}

async function runCli(
  args: string[],
  cwd = tmp,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd, maxBuffer: 4 * 1024 * 1024 });
}
