import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { parseAuditTimeout } from '../../src/cli/commands/audit.js';
import { spawnCli } from '../helpers/cli.js';

const cliPath = path.resolve(__dirname, '..', '..', 'dist', 'cli', 'index.js');

describe('audit --timeout', () => {
  it('validates timeout values and clamps values below 5000ms', () => {
    expect(parseAuditTimeout(undefined)).toBeUndefined();
    expect(parseAuditTimeout('1000')).toBe(5_000);
    expect(parseAuditTimeout(' 0 ')).toBe(5_000);
    expect(parseAuditTimeout('15000')).toBe(15_000);
    expect(parseAuditTimeout('2147483647')).toBe(2_147_483_647);

    expect(() => parseAuditTimeout('')).toThrow('--timeout');
    expect(() => parseAuditTimeout('abc')).toThrow('--timeout');
    expect(() => parseAuditTimeout('1000ms')).toThrow('--timeout');
    expect(() => parseAuditTimeout('-5000')).toThrow('--timeout');
    expect(() => parseAuditTimeout('2147483648')).toThrow('--timeout');
  });

  it('exits 1 for invalid --timeout values and succeeds cleanly for clamped values', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-audit-timeout-'));
    try {
      await fs.writeFile(
        path.join(tmp, 'package.json'),
        JSON.stringify({ name: 'fixture', version: '0.0.0' }),
      );
      await fs.writeFile(
        path.join(tmp, 'package-lock.json'),
        JSON.stringify({ lockfileVersion: 3, packages: {} }),
      );
      const env = { ...process.env, PROJSCAN_OFFLINE: '1' };

      const nanTimeout = await spawnCli(cliPath, ['audit', '--timeout', 'abc', '--format', 'json'], {
        cwd: tmp,
        env,
      });
      expect(nanTimeout.exitCode).toBe(1);
      expect(nanTimeout.stderr).toContain('--timeout');

      const overflowTimeout = await spawnCli(
        cliPath,
        ['audit', '--timeout', '2147483648', '--format', 'json'],
        { cwd: tmp, env },
      );
      expect(overflowTimeout.exitCode).toBe(1);
      expect(overflowTimeout.stderr).toContain('--timeout');

      const validClamped = await spawnCli(
        cliPath,
        ['audit', '--timeout', '1000', '--format', 'json'],
        { cwd: tmp, env },
      );
      expect(validClamped.exitCode).toBe(0);
      expect(validClamped.stderr).not.toContain('ERR_OUT_OF_RANGE');
      expect(validClamped.stderr).not.toContain('TimeoutOverflowWarning');
      const parsed = JSON.parse(validClamped.stdout) as { audit: { available: boolean } };
      expect(parsed.audit).toBeDefined();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
