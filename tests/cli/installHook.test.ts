import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { spawnCli } from '../helpers/cli.js';

const execFileAsync = promisify(execFile);
const cliPath = path.resolve(__dirname, '..', '..', 'dist', 'cli', 'index.js');

describe('install-hook CLI validation', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-install-hook-'));
    await execFileAsync('git', ['init', '-q'], { cwd: tmp });
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('rejects non-numeric and out-of-range --threshold values without writing a hook', async () => {
    const invalid = await spawnCli(cliPath, ['install-hook', '--threshold', 'abc', '--quiet'], {
      cwd: tmp,
    });
    expect(invalid.exitCode).toBe(1);
    expect(invalid.stderr).toContain('--threshold');

    const overRange = await spawnCli(cliPath, ['install-hook', '--threshold', '101', '--quiet'], {
      cwd: tmp,
    });
    expect(overRange.exitCode).toBe(1);
    expect(overRange.stderr).toContain('--threshold');

    await expect(fs.access(path.join(tmp, '.git', 'hooks', 'pre-commit'))).rejects.toThrow();
  });

  it('writes a valid hook script when --threshold is an integer in 0..100', async () => {
    const ok = await spawnCli(cliPath, ['install-hook', '--threshold', '0', '--quiet'], {
      cwd: tmp,
    });
    expect(ok.exitCode).toBe(0);
    const hookContent = await fs.readFile(path.join(tmp, '.git', 'hooks', 'pre-commit'), 'utf8');
    expect(hookContent).toContain('--min-score 0');
    expect(hookContent).not.toContain('NaN');
  });
});
