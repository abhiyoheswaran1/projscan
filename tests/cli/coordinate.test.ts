import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createCoordinateWatchLoop } from '../../src/cli/commands/coordinate.js';
import type { CoordinationSummary } from '../../src/core/coordination.js';
import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-coordinate-'));
  await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify({ name: 'fixture' }));
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
  await git(['init']);
  await git(['config', 'user.email', 'test@example.com']);
  await git(['config', 'user.name', 'Test']);
  await git(['add', '.']);
  await git(['commit', '-m', 'init']);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('coordinate console surfaces local evidence and validation commands', async () => {
  const result = await runCli(['coordinate', '--quiet']);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('Swarm coordination');
  expect(result.stdout).toContain('Evidence');
  expect(result.stdout).toContain('local-only');
  expect(result.stdout).toContain('projscan coordinate --format json');
  expect(result.stdout).toContain('projscan coordinate --watch --interval 5 --format json');
  expect(result.stdout).toContain('projscan agent-brief --format json');
  expect(result.stdout).toContain(
    'Current worktree evidence is read from local git/worktree state during this command.',
  );
  expect(result.stdout).toContain(
    'Remembered session context is read separately through projscan session and agent-brief coordination hints.',
  );
});

test('createCoordinateWatchLoop skips overlapping ticks while one is in flight', async () => {
  vi.useFakeTimers();
  try {
    let active = 0;
    let maxActive = 0;
    let calls = 0;
    let releaseFirst: (() => void) | undefined;
    const summary: CoordinationSummary = {
      schemaVersion: 1,
      available: true,
      worktreeCount: 1,
      collisions: { total: 0, high: 0, medium: 0 },
      claims: { total: 0, contendedTargets: 0 },
      mergeRisk: { hotspotCount: 0, integrationOrder: [] },
      readiness: 'clear',
      summary: [],
    };
    const onChange = vi.fn();
    const onError = vi.fn();

    const loop = createCoordinateWatchLoop({
      intervalMs: 2000,
      run: () => {
        calls += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        if (calls === 1) {
          return new Promise<CoordinationSummary>((resolve) => {
            releaseFirst = () => {
              active -= 1;
              resolve(summary);
            };
          });
        }
        active -= 1;
        return Promise.resolve(summary);
      },
      onChange,
      onError,
    });

    const started = loop.start();
    expect(calls).toBe(1);
    expect(active).toBe(1);

    // Trigger overlapping ticks while the first run is still pending.
    await loop.tick();
    await loop.tick();
    expect(calls).toBe(1);
    expect(maxActive).toBe(1);

    releaseFirst?.();
    await started;
    expect(onChange).toHaveBeenCalledTimes(1);

    // Advance interval — once released, subsequent ticks proceed normally.
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(2);
    expect(maxActive).toBe(1);
    expect(onError).not.toHaveBeenCalled();

    loop.stop();
  } finally {
    vi.useRealTimers();
  }
});

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}

async function runCli(args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp });
}
