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
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_EMAIL: 'fixture@example.com',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.com',
  GIT_COMMITTER_NAME: 'Fixture',
};

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-init-'));
  await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify({ name: 'fixture' }));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('init preserves existing .gitignore content and ignores project memory', async () => {
  await fs.writeFile(path.join(tmp, '.gitignore'), 'node_modules/\n');

  const result = await runCli(['init', '--quiet']);

  expect(result.exitCode).toBe(0);
  await expect(fs.access(path.join(tmp, '.projscanrc.json'))).resolves.toBeUndefined();
  const gitignore = await fs.readFile(path.join(tmp, '.gitignore'), 'utf-8');
  expect(gitignore).toContain('node_modules/\n');
  expect(gitignore).toContain('.projscan-memory/\n');

  await runCli(['init', '--quiet']);
  const lines = (await fs.readFile(path.join(tmp, '.gitignore'), 'utf-8'))
    .split(/\r?\n/)
    .filter((line) => line === '.projscan-memory/');
  expect(lines).toHaveLength(1);
});

test('init preserves existing .projscanrc.json without --force and overwrites with --force', async () => {
  const rcPath = path.join(tmp, '.projscanrc.json');
  const custom = JSON.stringify({ minScore: 95, ignore: ['generated/**'] }, null, 2) + '\n';
  await fs.writeFile(rcPath, custom, 'utf-8');

  const refused = await runCli(['init', '--quiet']);
  expect(refused.exitCode).toBe(0);
  expect(refused.stdout).toContain('Refusing to overwrite');
  expect(await fs.readFile(rcPath, 'utf-8')).toBe(custom);

  const forced = await runCli(['init', '--force', '--quiet']);
  expect(forced.exitCode).toBe(0);
  const parsed = JSON.parse(await fs.readFile(rcPath, 'utf-8')) as { minScore: number };
  expect(parsed.minScore).toBe(70);
});

test('init refuses dangling and live symlinks at .projscanrc.json with and without --force', async () => {
  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-init-outside-'));
  const rcPath = path.join(tmp, '.projscanrc.json');
  try {
    const danglingTarget = path.join(outsideDir, 'dangling.json');
    await fs.symlink(danglingTarget, rcPath);

    const danglingNoForce = await runCli(['init', '--quiet']);
    expect(danglingNoForce.exitCode).toBe(1);
    expect(danglingNoForce.stderr).toContain('symlink');
    await expect(fs.lstat(danglingTarget)).rejects.toThrow();

    const danglingForce = await runCli(['init', '--force', '--quiet']);
    expect(danglingForce.exitCode).toBe(1);
    expect(danglingForce.stderr).toContain('symlink');
    await expect(fs.lstat(danglingTarget)).rejects.toThrow();

    await fs.unlink(rcPath);
    const liveTarget = path.join(outsideDir, 'live.json');
    const original = '{"custom":true}\n';
    await fs.writeFile(liveTarget, original, 'utf-8');
    await fs.symlink(liveTarget, rcPath);

    const liveNoForce = await runCli(['init', '--quiet']);
    expect(liveNoForce.exitCode).toBe(1);
    expect(liveNoForce.stderr).toContain('symlink');
    expect(await fs.readFile(liveTarget, 'utf-8')).toBe(original);

    const liveForce = await runCli(['init', '--force', '--quiet']);
    expect(liveForce.exitCode).toBe(1);
    expect(liveForce.stderr).toContain('symlink');
    expect(await fs.readFile(liveTarget, 'utf-8')).toBe(original);
  } finally {
    await fs.rm(outsideDir, { recursive: true, force: true });
  }
});

test('init refuses a directory at .projscanrc.json', async () => {
  await fs.mkdir(path.join(tmp, '.projscanrc.json'), { recursive: true });
  const result = await runCli(['init', '--force', '--quiet']);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain('not a regular file');
});

test('init team keeps generated project memory out of git status', async () => {
  await fs.writeFile(path.join(tmp, '.gitignore'), 'node_modules/\n');
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
  await git(['init', '-q']);
  await git(['add', 'package.json', '.gitignore', 'src/index.ts']);
  await git(['commit', '-q', '-m', 'initial']);

  const result = await runCli([
    'init',
    'team',
    '--team',
    'platform',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  await expect(
    fs.access(path.join(tmp, '.projscan-memory', 'memory.json')),
  ).resolves.toBeUndefined();
  expect(await gitStatus()).not.toContain('.projscan-memory');
  expect(await fs.readFile(path.join(tmp, '.gitignore'), 'utf-8')).toContain('.projscan-memory/\n');
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp, maxBuffer: 1024 * 1024 * 4 });
}

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp, env: gitEnv });
}

async function gitStatus(): Promise<string> {
  const result = await execFileAsync('git', ['status', '--short'], { cwd: tmp });
  return result.stdout;
}
