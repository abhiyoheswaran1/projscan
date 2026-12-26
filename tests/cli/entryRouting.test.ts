import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');
const sharedPath = path.join(repoRoot, 'dist', 'cli', '_shared.js');

// eslint-disable-next-line no-control-regex
const stripAnsi = (value: string): string => value.replace(/\x1b\[[0-9;]*m/g, '');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-entry-routing-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.writeFile(path.join(tmp, 'README.md'), '# fixture\n');
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('CLI entry, routing, and help output', () => {
  test('rejects unknown subcommands instead of falling through to analyze', async () => {
    const result = await spawnCli(cliPath, ['unknown-cmd-for-test'], { cwd: tmp });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toLowerCase()).toContain('too many arguments');
    expect(result.stdout).toBe('');
    expect(result.stdout).not.toContain('Baseframe');
  });

  test('rejects unexpected positional arguments passed to analyze', async () => {
    const result = await spawnCli(cliPath, ['analyze', 'unexpected-arg'], { cwd: tmp });

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toLowerCase()).toContain('too many arguments');
    expect(result.stdout).toBe('');
  });

  test('lists actual global options in projscan help and keeps command-specific flags out of Global Options', async () => {
    const result = await spawnCli(cliPath, ['help'], { cwd: tmp });
    const plain = stripAnsi(result.stdout);

    expect(result.exitCode).toBe(0);

    const globalHeaderIdx = plain.indexOf('Global Options');
    const formatHeaderIdx = plain.indexOf('Format Support');
    expect(globalHeaderIdx).toBeGreaterThan(-1);
    expect(formatHeaderIdx).toBeGreaterThan(globalHeaderIdx);

    const usageSection = plain.slice(0, globalHeaderIdx);
    const globalSection = plain.slice(globalHeaderIdx, formatHeaderIdx);

    for (const option of [
      '--format <type>',
      '--config <path>',
      '--include-ignored',
      '--scan-env-values',
      '--offline',
      '--verbose',
      '--quiet',
      '--no-work-hint',
      '--version',
    ]) {
      expect(globalSection).toContain(option);
    }

    expect(globalSection).not.toContain('--changed-only');
    expect(globalSection).not.toContain('--base-ref');
    expect(usageSection).toContain('--changed-only');
    expect(usageSection).toContain('--base-ref');
  });

  test('formats uncaught async command rejections cleanly without UnhandledPromiseRejection', async () => {
    const driverPath = path.join(tmp, 'run-boom.mjs');
    const script = [
      `import { program } from ${JSON.stringify(pathToFileURL(sharedPath).href)};`,
      `program.command('boom').action(async () => { throw new Error('kaboom async failure'); });`,
      `await import(${JSON.stringify(pathToFileURL(cliPath).href)});`,
    ].join('\n');
    await fs.writeFile(driverPath, script);

    const runScript = async (args: string[]) => {
      try {
        const res = await execFileAsync(process.execPath, [driverPath, ...args], {
          cwd: tmp,
        });
        return { stdout: res.stdout, stderr: res.stderr, exitCode: 0 };
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; code?: number };
        return {
          stdout: e.stdout ?? '',
          stderr: e.stderr ?? '',
          exitCode: typeof e.code === 'number' ? e.code : 1,
        };
      }
    };

    const result = await runScript(['boom']);
    expect(result.exitCode).toBe(1);
    expect(stripAnsi(result.stderr)).toContain('kaboom async failure');
    expect(result.stderr).not.toContain('UnhandledPromiseRejection');
    expect(result.stderr).not.toContain('ERR_UNHANDLED_REJECTION');
    expect(result.stderr).not.toContain('at async ');

    const verboseResult = await runScript(['--verbose', 'boom']);
    expect(verboseResult.exitCode).toBe(1);
    expect(stripAnsi(verboseResult.stderr)).toContain('kaboom async failure');
    expect(stripAnsi(verboseResult.stderr)).toContain('Error: kaboom async failure');
    expect(verboseResult.stderr).not.toContain('UnhandledPromiseRejection');
  });
});
