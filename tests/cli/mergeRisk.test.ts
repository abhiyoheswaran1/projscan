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

let root: string;
let sibling: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-merge-risk-'));
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const value = 1;\n');
  await git(root, ['init', '-q', '-b', 'main']);
  await git(root, ['config', 'user.email', 'test@example.com']);
  await git(root, ['config', 'user.name', 'Test']);
  await git(root, ['add', '.']);
  await git(root, ['commit', '-q', '-m', 'base']);

  sibling = `${root}-wt`;
  await git(root, ['worktree', 'add', '-q', '-b', 'agent-b', sibling]);
});

afterEach(async () => {
  if (sibling) {
    await execFileAsync('git', ['worktree', 'remove', '--force', sibling], { cwd: root }).catch(
      () => {},
    );
    await fs.rm(sibling, { recursive: true, force: true });
  }
  if (root) {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('merge-risk --base-ref nonexistent reports available=false instead of a clean report', async () => {
  // Include an uncommitted edit so we also verify it doesn't mask the missing base ref.
  await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const value = 2;\n');

  const result = await spawnCli(
    cliPath,
    ['merge-risk', '--base-ref', 'nonexistent', '--format', 'json', '--quiet'],
    { cwd: root },
  );

  expect(result.exitCode).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.available).toBe(false);
  expect(report.reason).toContain('ref not found: nonexistent');
  expect(report.integrationOrder).toEqual([]);
});

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}
