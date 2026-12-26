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

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-refs-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
  await execFileAsync('git', ['init', '-q', '-b', 'main'], { cwd: tmp });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmp });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: tmp });
  await execFileAsync('git', ['add', '.'], { cwd: tmp });
  await execFileAsync('git', ['commit', '-q', '-m', 'init'], { cwd: tmp });
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('pr-diff and review reject leading-dash refs cleanly via CLI', async () => {
  for (const badRef of ['--all', '--output=/tmp/x']) {
    const prDiffRes = await spawnCli(
      cliPath,
      ['pr-diff', `--base=${badRef}`, '--format', 'json', '--quiet'],
      { cwd: tmp },
    );
    expect(prDiffRes.exitCode).toBe(0);
    const prDiffJson = JSON.parse(prDiffRes.stdout);
    expect(prDiffJson.prDiff.available).toBe(false);
    expect(prDiffJson.prDiff.reason).toContain(badRef);

    const reviewRes = await spawnCli(
      cliPath,
      ['review', `--base=${badRef}`, '--format', 'json', '--quiet'],
      { cwd: tmp },
    );
    expect(reviewRes.exitCode).toBe(0);
    const reviewJson = JSON.parse(reviewRes.stdout);
    expect(reviewJson.review.available).toBe(false);
    expect(reviewJson.review.reason).toContain(badRef);
  }
});
