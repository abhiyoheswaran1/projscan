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
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-claim-'));
  await execFileAsync('git', ['init', '-q', '-b', 'main'], { cwd: tmp });
  await fs.mkdir(path.join(tmp, '.git', 'projscan'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('claim list surfaces corrupt claims.json cleanly in json and console formats', async () => {
  const storePath = path.join(tmp, '.git', 'projscan', 'claims.json');
  await fs.writeFile(storePath, '{bad-json', 'utf-8');

  const jsonRes = await spawnCli(cliPath, ['claim', 'list', '--format', 'json', '--quiet'], {
    cwd: tmp,
  });
  expect(jsonRes.exitCode).toBe(1);
  const parsed = JSON.parse(jsonRes.stdout);
  expect(parsed.ok).toBe(false);
  expect(parsed.error).toMatch(/Corrupt claims store/);

  const consoleRes = await spawnCli(cliPath, ['claim', 'list', '--quiet'], { cwd: tmp });
  expect(consoleRes.exitCode).toBe(1);
  expect(consoleRes.stderr).toMatch(/Corrupt claims store/);

  expect(await fs.readFile(storePath, 'utf-8')).toBe('{bad-json');
});

test('claim list does not report contention when one overlapping claim is expired', async () => {
  const storePath = path.join(tmp, '.git', 'projscan', 'claims.json');
  await fs.writeFile(
    storePath,
    JSON.stringify({
      schemaVersion: 1,
      claims: [
        {
          id: 'expired-1',
          target: 'src/auth.ts',
          agent: 'agent-a',
          claimedAt: '2020-01-01T00:00:00.000Z',
          expiresAt: '2020-01-01T00:05:00.000Z',
        },
        {
          id: 'active-1',
          target: 'src/auth.ts',
          agent: 'agent-b',
          claimedAt: '2026-01-01T00:00:00.000Z',
          expiresAt: '2099-01-01T00:00:00.000Z',
        },
      ],
    }),
    'utf-8',
  );

  const res = await spawnCli(cliPath, ['claim', 'list', '--quiet'], { cwd: tmp });
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toContain('expired');
  expect(res.stdout).not.toContain('claimed by more than one agent');
});
