import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  CI_ENV_VARS,
  WORK_HINT_LINE,
  isCiEnvironment,
  isTruthyEnvFlag,
  isWorkHintDisabledByEnv,
  maybePrintWorkHint,
  shouldShowWorkHint,
} from '../../src/cli/workHint.js';
import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

function cleanLocalEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of CI_ENV_VARS) {
    delete env[key];
  }
  delete env.BASEFRAME_NO_WORK_HINT;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

describe('workHint unit logic', () => {
  test('uses the exact static Baseframe Team hint line', () => {
    expect(WORK_HINT_LINE).toBe(
      'Using this at work? https://www.baseframelabs.com/team (set BASEFRAME_NO_WORK_HINT=1 to hide)',
    );
  });

  test('treats "0", "false", and empty strings as falsy CI env values', () => {
    expect(isTruthyEnvFlag(undefined)).toBe(false);
    expect(isTruthyEnvFlag('')).toBe(false);
    expect(isTruthyEnvFlag('0')).toBe(false);
    expect(isTruthyEnvFlag('false')).toBe(false);
    expect(isTruthyEnvFlag('FALSE')).toBe(false);
    expect(isTruthyEnvFlag(' false ')).toBe(false);
    expect(isTruthyEnvFlag('1')).toBe(true);
    expect(isTruthyEnvFlag('true')).toBe(true);
    expect(isTruthyEnvFlag('https://jenkins.example.com')).toBe(true);
  });

  test('detects all supported CI environment variables', () => {
    expect(isCiEnvironment({})).toBe(false);
    expect(isCiEnvironment({ CI: '0', GITHUB_ACTIONS: 'false' })).toBe(false);
    for (const key of CI_ENV_VARS) {
      expect(isCiEnvironment({ [key]: 'true' })).toBe(true);
      expect(isCiEnvironment({ [key]: '1' })).toBe(true);
      expect(isCiEnvironment({ [key]: 'false' })).toBe(false);
      expect(isCiEnvironment({ [key]: '0' })).toBe(false);
    }
  });

  test('honors BASEFRAME_NO_WORK_HINT values 1, true, and yes', () => {
    expect(isWorkHintDisabledByEnv({})).toBe(false);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: '0' })).toBe(false);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: 'false' })).toBe(false);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: '1' })).toBe(true);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: 'true' })).toBe(true);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: 'TRUE' })).toBe(true);
    expect(isWorkHintDisabledByEnv({ BASEFRAME_NO_WORK_HINT: 'yes' })).toBe(true);
  });

  test('shows hint for successful local human-readable runs and hides otherwise', () => {
    expect(
      shouldShowWorkHint({
        env: {},
        argv: ['privacy-check'],
        commandName: 'privacy-check',
        format: 'console',
        exitCode: 0,
      }),
    ).toBe(true);

    expect(
      shouldShowWorkHint({
        env: { CI: '0', GITHUB_ACTIONS: 'false' },
        argv: ['doctor'],
        commandName: 'doctor',
        format: 'console',
        exitCode: 0,
      }),
    ).toBe(true);

    expect(shouldShowWorkHint({ env: { CI: 'true' }, commandName: 'doctor', exitCode: 0 })).toBe(
      false,
    );
    expect(
      shouldShowWorkHint({ env: { GITHUB_ACTIONS: 'true' }, commandName: 'doctor', exitCode: 0 }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: { BASEFRAME_NO_WORK_HINT: '1' },
        commandName: 'doctor',
        exitCode: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: {},
        argv: ['doctor', '--no-work-hint'],
        commandName: 'doctor',
        exitCode: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: {},
        commandName: 'doctor',
        workHintOption: false,
        exitCode: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({ env: {}, argv: ['doctor', '--json'], commandName: 'doctor' }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: {},
        argv: ['doctor', '--format', 'json'],
        commandName: 'doctor',
        format: 'json',
      }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: {},
        argv: ['ci', '--format', 'sarif'],
        commandName: 'ci',
        format: 'sarif',
      }),
    ).toBe(false);
    expect(
      shouldShowWorkHint({
        env: {},
        argv: ['doctor', '--format=ndjson'],
        commandName: 'doctor',
      }),
    ).toBe(false);
    expect(shouldShowWorkHint({ env: {}, commandName: 'mcp' })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, commandName: 'badge' })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, argv: ['--version'] })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, argv: ['-V'] })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, argv: ['--help'] })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, argv: ['-h'] })).toBe(false);
    expect(shouldShowWorkHint({ env: {}, commandName: 'doctor', exitCode: 1 })).toBe(false);
  });

  test('maybePrintWorkHint writes the exact line once when allowed', () => {
    const printed: string[] = [];
    expect(
      maybePrintWorkHint(
        { env: {}, commandName: 'privacy-check', format: 'console', exitCode: 0 },
        (line) => printed.push(line),
      ),
    ).toBe(true);
    expect(printed).toEqual([WORK_HINT_LINE]);

    const skipped: string[] = [];
    expect(
      maybePrintWorkHint({ env: { CI: 'true' }, commandName: 'privacy-check' }, (line) =>
        skipped.push(line),
      ),
    ).toBe(false);
    expect(skipped).toEqual([]);
  });
});

describe('workHint CLI integration', () => {
  let tmp: string;
  let telemetryHome: string;

  beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-work-hint-')));
    telemetryHome = path.join(tmp, 'telemetry-home');
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({ name: 'fixture', version: '0.0.0' }),
    );
    await fs.writeFile(path.join(tmp, '.gitignore'), '.env\n');
    await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'src', 'index.ts'), 'export const value = 1;\n');
    await execFileAsync('git', ['init', '-q'], { cwd: tmp });
    await execFileAsync('git', ['add', '.gitignore', 'package.json', 'src/index.ts'], { cwd: tmp });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function runCli(
    args: string[],
    envOverrides: Record<string, string | undefined> = {},
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    return spawnCli(cliPath, args, {
      cwd: tmp,
      env: cleanLocalEnv({
        PROJSCAN_TELEMETRY_HOME: telemetryHome,
        PROJSCAN_OFFLINE: '1',
        ...envOverrides,
      }),
    });
  }

  test('prints the work hint once locally on a successful human-readable run', async () => {
    const result = await runCli(['privacy-check']);

    expect(result.exitCode).toBe(0);
    const occurrences = result.stdout
      .split('\n')
      .filter((line) => line.trim() === WORK_HINT_LINE);
    expect(occurrences).toHaveLength(1);
  });

  test('never prints the work hint when CI=true or GITHUB_ACTIONS=true', async () => {
    const ciResult = await runCli(['privacy-check'], { CI: 'true' });
    expect(ciResult.exitCode).toBe(0);
    expect(ciResult.stdout).not.toContain(WORK_HINT_LINE);
    expect(ciResult.stderr).not.toContain(WORK_HINT_LINE);

    const ghaResult = await runCli(['privacy-check'], { GITHUB_ACTIONS: 'true' });
    expect(ghaResult.exitCode).toBe(0);
    expect(ghaResult.stdout).not.toContain(WORK_HINT_LINE);
    expect(ghaResult.stderr).not.toContain(WORK_HINT_LINE);
  });

  test('hides the work hint when BASEFRAME_NO_WORK_HINT=1 is set', async () => {
    const result = await runCli(['privacy-check'], { BASEFRAME_NO_WORK_HINT: '1' });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain(WORK_HINT_LINE);
    expect(result.stderr).not.toContain(WORK_HINT_LINE);
  });

  test('hides the work hint when --no-work-hint is passed before or after the command', async () => {
    const afterCmd = await runCli(['privacy-check', '--no-work-hint']);
    expect(afterCmd.exitCode).toBe(0);
    expect(afterCmd.stdout).not.toContain(WORK_HINT_LINE);

    const beforeCmd = await runCli(['--no-work-hint', 'privacy-check']);
    expect(beforeCmd.exitCode).toBe(0);
    expect(beforeCmd.stdout).not.toContain(WORK_HINT_LINE);
  });

  test('hides the work hint on --format json output and never corrupts JSON', async () => {
    const result = await runCli(['privacy-check', '--format', 'json']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain(WORK_HINT_LINE);
    expect(result.stderr).not.toContain(WORK_HINT_LINE);
    const payload = JSON.parse(result.stdout);
    expect(payload.schemaVersion).toBe(1);
  });

  test('hides the work hint on --version, --help, badge, and non-zero exits', async () => {
    const versionResult = await runCli(['--version']);
    expect(versionResult.exitCode).toBe(0);
    expect(versionResult.stdout).not.toContain(WORK_HINT_LINE);

    const helpResult = await runCli(['--help']);
    expect(helpResult.exitCode).toBe(0);
    expect(helpResult.stdout).not.toContain(WORK_HINT_LINE);

    const badgeResult = await runCli(['badge']);
    expect(badgeResult.exitCode).toBe(0);
    expect(badgeResult.stdout).not.toContain(WORK_HINT_LINE);

    const errorResult = await runCli(['privacy-check', '--unknown-flag-for-test']);
    expect(errorResult.exitCode).not.toBe(0);
    expect(errorResult.stdout).not.toContain(WORK_HINT_LINE);
    expect(errorResult.stderr).not.toContain(WORK_HINT_LINE);
  });

  test('suppresses banner and work hint for machine-readable flags without --quiet', async () => {
    const startResume = await runCli(['start', '--resume-json']);
    expect(startResume.exitCode).toBe(0);
    expect(startResume.stdout).not.toContain(WORK_HINT_LINE);
    expect(startResume.stdout).not.toContain('projscan v');
    expect(() => JSON.parse(startResume.stdout)).not.toThrow();

    const reviewGatePr = await runCli(['review-gate', '--pr-comment']);
    expect(reviewGatePr.exitCode).toBe(0);
    expect(reviewGatePr.stdout).not.toContain(WORK_HINT_LINE);
    expect(reviewGatePr.stdout).not.toContain('projscan v');
    expect(reviewGatePr.stdout.trimStart().startsWith('## ')).toBe(true);

    const missionProofOut = path.join(tmp, 'mission-proof-out.json');
    const missionWrite = await runCli(['mission-proof', '--write', missionProofOut]);
    expect(missionWrite.exitCode).toBe(0);
    expect(missionWrite.stdout).not.toContain(WORK_HINT_LINE);
    expect(missionWrite.stdout).not.toContain('projscan v');
    const writeSummary = JSON.parse(missionWrite.stdout) as { writtenTo: string; format: string };
    expect(writeSummary.format).toBe('json');
    expect(writeSummary.writtenTo).toBe(missionProofOut);
  });
});
