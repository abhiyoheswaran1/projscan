import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('node:child_process', () => ({
  execFile: vi.fn((_cmd, _args, _opts, callback) => {
    callback(null, {
      stdout: JSON.stringify({ vulnerabilities: {}, metadata: { vulnerabilities: {} } }),
      stderr: '',
    });
  }),
}));

import { runAudit } from '../../src/core/auditRunner.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-audit-offline-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0' }),
  );
  await fs.writeFile(
    path.join(tmp, 'package-lock.json'),
    JSON.stringify({ lockfileVersion: 3, packages: {} }),
  );
  vi.mocked(execFile).mockClear();
});

afterEach(async () => {
  delete process.env.PROJSCAN_OFFLINE;
  await fs.rm(tmp, { recursive: true, force: true });
});

test('offline mode returns unavailable without spawning npm audit', async () => {
  process.env.PROJSCAN_OFFLINE = '1';

  const report = await runAudit(tmp);

  expect(report.available).toBe(false);
  expect(report.reason).toContain('PROJSCAN_OFFLINE');
  expect(execFile).not.toHaveBeenCalled();
});

test('extracts url, cve/cwe, and advisory title from npm 7+ object via entries', async () => {
  vi.mocked(execFile).mockImplementationOnce(((_cmd: unknown, _args: unknown, _opts: unknown, callback: (err: Error | null, res: { stdout: string; stderr: string }) => void) => {
    callback(null, {
      stdout: JSON.stringify({
        vulnerabilities: {
          lodash: {
            name: 'lodash',
            severity: 'high',
            range: '<4.17.21',
            fixAvailable: true,
            via: [
              {
                source: 1096727,
                name: 'lodash',
                dependency: 'lodash',
                title: 'Prototype Pollution in lodash',
                url: 'https://github.com/advisories/GHSA-jf85-cpcp-j695',
                severity: 'high',
                cwe: ['CWE-1321'],
              },
            ],
          },
        },
        metadata: { vulnerabilities: { critical: 0, high: 1, moderate: 0, low: 0, info: 0 } },
      }),
      stderr: '',
    });
  }) as unknown as typeof execFile);

  const report = await runAudit(tmp);

  expect(report.available).toBe(true);
  expect(report.findings).toHaveLength(1);
  expect(report.findings[0]).toMatchObject({
    name: 'lodash',
    severity: 'high',
    title: 'Prototype Pollution in lodash',
    url: 'https://github.com/advisories/GHSA-jf85-cpcp-j695',
    cve: ['CWE-1321'],
    via: ['lodash'],
  });
});

test('returns unavailable when npm audit emits a JSON error payload instead of vulnerabilities', async () => {
  vi.mocked(execFile).mockImplementationOnce(((_cmd: unknown, _args: unknown, _opts: unknown, callback: (err: Error | null, res: { stdout: string; stderr: string }) => void) => {
    const err = Object.assign(new Error('Command failed'), {
      stdout: JSON.stringify({
        error: {
          code: 'ENOTFOUND',
          summary: 'request to https://registry.npmjs.org/-/npm/v1/security/audits failed',
        },
      }),
    });
    callback(err, { stdout: '', stderr: '' });
  }) as unknown as typeof execFile);

  const report = await runAudit(tmp);

  expect(report.available).toBe(false);
  expect(report.reason).toBe('request to https://registry.npmjs.org/-/npm/v1/security/audits failed');
  expect(report.findings).toEqual([]);
});

test('falls back to error.code or default message when npm audit error omits summary', async () => {
  vi.mocked(execFile).mockImplementationOnce(((_cmd: unknown, _args: unknown, _opts: unknown, callback: (err: Error | null, res: { stdout: string; stderr: string }) => void) => {
    callback(null, {
      stdout: JSON.stringify({ error: { code: 'ENOAUDIT' } }),
      stderr: '',
    });
  }) as unknown as typeof execFile);

  const withCode = await runAudit(tmp);
  expect(withCode.available).toBe(false);
  expect(withCode.reason).toBe('ENOAUDIT');

  vi.mocked(execFile).mockImplementationOnce(((_cmd: unknown, _args: unknown, _opts: unknown, callback: (err: Error | null, res: { stdout: string; stderr: string }) => void) => {
    callback(null, {
      stdout: JSON.stringify({ error: {} }),
      stderr: '',
    });
  }) as unknown as typeof execFile);

  const emptyErr = await runAudit(tmp);
  expect(emptyErr.available).toBe(false);
  expect(emptyErr.reason).toBe('npm audit returned an error');
});
