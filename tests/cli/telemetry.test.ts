import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;
let telemetryHome: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-telemetry-'));
  telemetryHome = path.join(tmp, 'telemetry-home');
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.writeFile(path.join(tmp, 'README.md'), '# fixture\n');
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('telemetry enable, disable, status, and explain are non-breaking no-ops printing removal notice', async () => {
  for (const args of [
    ['telemetry'],
    ['telemetry', 'status'],
    ['telemetry', 'enable'],
    ['telemetry', 'disable'],
    ['telemetry', 'explain'],
  ]) {
    const consoleRun = await runCli([...args, '--quiet']);
    expect(consoleRun.exitCode).toBe(0);
    expect(consoleRun.stdout).toContain('telemetry was removed in this version');

    const jsonRun = await runCli([...args, '--format', 'json', '--quiet']);
    expect(jsonRun.exitCode).toBe(0);
    const parsed = JSON.parse(jsonRun.stdout);
    expect(parsed.removed).toBe(true);
    expect(parsed.message).toBe('telemetry was removed in this version');
    if ('enabled' in parsed) {
      expect(parsed.enabled).toBe(false);
    }
  }

  await expect(fs.stat(telemetryHome)).rejects.toThrow();
});

test('init team does not prompt for telemetry or include telemetry onboarding steps', async () => {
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
  const payload = JSON.parse(result.stdout);
  expect(payload.team.onboarding.map((step: { id: string }) => step.id)).not.toContain(
    'telemetry-opt-in',
  );
  expect(payload.team.nextCommands).not.toContain('projscan telemetry explain');
  expect(payload.telemetry).toBeUndefined();
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, {
    cwd: tmp,
    env: {
      ...process.env,
      PROJSCAN_TELEMETRY_HOME: telemetryHome,
    },
  });
}
