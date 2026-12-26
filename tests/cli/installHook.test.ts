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

  it('writes a valid executable hook script when --threshold is an integer in 0..100', async () => {
    const hookPath = path.join(tmp, '.git', 'hooks', 'pre-commit');
    const ok = await spawnCli(cliPath, ['install-hook', '--threshold', '0', '--quiet'], {
      cwd: tmp,
    });
    expect(ok.exitCode).toBe(0);
    const hookContent = await fs.readFile(hookPath, 'utf8');
    expect(hookContent).toContain('--min-score 0');
    expect(hookContent).not.toContain('NaN');
    const stat = await fs.stat(hookPath);
    expect(stat.mode & 0o777).toBe(0o755);
  });

  it('preserves an existing pre-commit hook without --force and overwrites with --force', async () => {
    const hooksDir = path.join(tmp, '.git', 'hooks');
    await fs.mkdir(hooksDir, { recursive: true });
    const hookPath = path.join(hooksDir, 'pre-commit');
    const existing = '#!/bin/sh\necho custom-hook\n';
    await fs.writeFile(hookPath, existing, 'utf8');
    await fs.chmod(hookPath, 0o644);

    const refused = await spawnCli(cliPath, ['install-hook', '--threshold', '85', '--quiet'], {
      cwd: tmp,
    });
    expect(refused.exitCode).toBe(0);
    expect(refused.stdout).toContain('Refusing to overwrite');
    expect(await fs.readFile(hookPath, 'utf8')).toBe(existing);
    expect((await fs.stat(hookPath)).mode & 0o777).toBe(0o644);

    const forced = await spawnCli(
      cliPath,
      ['install-hook', '--threshold', '85', '--force', '--quiet'],
      { cwd: tmp },
    );
    expect(forced.exitCode).toBe(0);
    const updated = await fs.readFile(hookPath, 'utf8');
    expect(updated).toContain('--min-score 85');
    expect((await fs.stat(hookPath)).mode & 0o777).toBe(0o755);
  });

  it('exits with code 1 when .git/ is absent', async () => {
    const nonGit = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-install-hook-nogit-'));
    try {
      const result = await spawnCli(cliPath, ['install-hook', '--quiet'], { cwd: nonGit });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('Not a git repository');
    } finally {
      await fs.rm(nonGit, { recursive: true, force: true });
    }
  });

  it('refuses a dangling symlink at .git/hooks/pre-commit with and without --force', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-hook-outside-'));
    try {
      const target = path.join(outsideDir, 'dangling-target');
      const hooksDir = path.join(tmp, '.git', 'hooks');
      await fs.mkdir(hooksDir, { recursive: true });
      const hookPath = path.join(hooksDir, 'pre-commit');
      await fs.symlink(target, hookPath);

      const withoutForce = await spawnCli(cliPath, ['install-hook', '--quiet'], { cwd: tmp });
      expect(withoutForce.exitCode).toBe(1);
      expect(withoutForce.stderr).toContain('symlink');
      await expect(fs.lstat(target)).rejects.toThrow();

      const withForce = await spawnCli(cliPath, ['install-hook', '--force', '--quiet'], {
        cwd: tmp,
      });
      expect(withForce.exitCode).toBe(1);
      expect(withForce.stderr).toContain('symlink');
      await expect(fs.lstat(target)).rejects.toThrow();
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('refuses a live symlink at .git/hooks/pre-commit with and without --force', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-hook-outside-'));
    try {
      const target = path.join(outsideDir, 'live-target');
      const original = '#!/bin/sh\necho untouched\n';
      await fs.writeFile(target, original, 'utf8');
      await fs.chmod(target, 0o600);

      const hooksDir = path.join(tmp, '.git', 'hooks');
      await fs.mkdir(hooksDir, { recursive: true });
      await fs.symlink(target, path.join(hooksDir, 'pre-commit'));

      const withoutForce = await spawnCli(cliPath, ['install-hook', '--quiet'], { cwd: tmp });
      expect(withoutForce.exitCode).toBe(1);
      expect(withoutForce.stderr).toContain('symlink');

      const withForce = await spawnCli(cliPath, ['install-hook', '--force', '--quiet'], {
        cwd: tmp,
      });
      expect(withForce.exitCode).toBe(1);
      expect(withForce.stderr).toContain('symlink');

      expect(await fs.readFile(target, 'utf8')).toBe(original);
      expect((await fs.stat(target)).mode & 0o777).toBe(0o600);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('refuses a symlinked .git/hooks directory with and without --force', async () => {
    const outsideHooks = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-hooks-outside-'));
    try {
      const hooksDir = path.join(tmp, '.git', 'hooks');
      await fs.rm(hooksDir, { recursive: true, force: true });
      await fs.symlink(outsideHooks, hooksDir);

      const withoutForce = await spawnCli(cliPath, ['install-hook', '--quiet'], { cwd: tmp });
      expect(withoutForce.exitCode).toBe(1);
      expect(withoutForce.stderr).toContain('symlink');

      const withForce = await spawnCli(cliPath, ['install-hook', '--force', '--quiet'], {
        cwd: tmp,
      });
      expect(withForce.exitCode).toBe(1);
      expect(withForce.stderr).toContain('symlink');

      await expect(fs.lstat(path.join(outsideHooks, 'pre-commit'))).rejects.toThrow();
    } finally {
      await fs.rm(outsideHooks, { recursive: true, force: true });
    }
  });

  it('refuses a symlinked .git directory and a non-file pre-commit path', async () => {
    const hooksDir = path.join(tmp, '.git', 'hooks');
    await fs.mkdir(path.join(hooksDir, 'pre-commit'), { recursive: true });
    const dirResult = await spawnCli(cliPath, ['install-hook', '--force', '--quiet'], {
      cwd: tmp,
    });
    expect(dirResult.exitCode).toBe(1);
    expect(dirResult.stderr).toContain('not a regular file');

    const outsideGit = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-git-outside-'));
    const symlinkRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-git-symlink-repo-'));
    try {
      await fs.symlink(outsideGit, path.join(symlinkRepo, '.git'));
      const gitResult = await spawnCli(cliPath, ['install-hook', '--force', '--quiet'], {
        cwd: symlinkRepo,
      });
      expect(gitResult.exitCode).toBe(1);
      expect(gitResult.stderr).toContain('symlink');
      await expect(fs.lstat(path.join(outsideGit, 'hooks'))).rejects.toThrow();
    } finally {
      await fs.rm(outsideGit, { recursive: true, force: true });
      await fs.rm(symlinkRepo, { recursive: true, force: true });
    }
  });
});
