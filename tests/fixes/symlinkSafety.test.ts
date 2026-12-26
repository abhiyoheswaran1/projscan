import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
}));

import { execFileSync } from 'node:child_process';
import { editorconfigFix } from '../../src/fixes/editorconfigFix.js';
import { eslintFix } from '../../src/fixes/eslintFix.js';
import { prettierFix } from '../../src/fixes/prettierFix.js';
import { testFix } from '../../src/fixes/testFix.js';

describe('legacy fixers symlink safety', () => {
  let root: string;
  let outside: string;
  let victimFile: string;
  let outsideDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-fix-root-'));
    outside = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-fix-out-'));
    victimFile = path.join(outside, 'victim.txt');
    outsideDir = path.join(outside, 'ext-tests');
    await fs.writeFile(victimFile, 'DO_NOT_OVERWRITE', 'utf-8');
    await fs.mkdir(outsideDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  });

  it('editorconfigFix refuses symlinked .editorconfig without modifying target', async () => {
    await fs.symlink(victimFile, path.join(root, '.editorconfig'));
    await expect(editorconfigFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('eslintFix refuses symlinked .eslintrc.json without running npm or modifying target', async () => {
    await fs.symlink(victimFile, path.join(root, '.eslintrc.json'));
    await expect(eslintFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('prettierFix refuses symlinked .prettierrc without running npm or modifying target', async () => {
    await fs.symlink(victimFile, path.join(root, '.prettierrc'));
    await expect(prettierFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('prettierFix refuses symlinked package.json without running npm or modifying target', async () => {
    await fs.symlink(victimFile, path.join(root, 'package.json'));
    await expect(prettierFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('testFix refuses symlinked package.json without running npm or modifying target', async () => {
    await fs.symlink(victimFile, path.join(root, 'package.json'));
    await expect(testFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('testFix refuses symlinked tests directory without running npm or writing outside', async () => {
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'ok' }), 'utf-8');
    await fs.symlink(outsideDir, path.join(root, 'tests'));
    await expect(testFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(await fs.readdir(outsideDir)).toEqual([]);
  });

  it('testFix refuses symlinked tests/example.test.js without modifying target', async () => {
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'ok' }), 'utf-8');
    await fs.mkdir(path.join(root, 'tests'), { recursive: true });
    await fs.symlink(victimFile, path.join(root, 'tests', 'example.test.js'));
    await expect(testFix.apply(root)).rejects.toThrow(/symlink/i);
    expect(await fs.readFile(victimFile, 'utf-8')).toBe('DO_NOT_OVERWRITE');
  });

  it('writes regular files cleanly via atomicWriteFile on real temp dir', async () => {
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'ok' }), 'utf-8');
    await editorconfigFix.apply(root);
    await prettierFix.apply(root);
    await testFix.apply(root);

    expect(await fs.readFile(path.join(root, '.editorconfig'), 'utf-8')).toContain('root = true');
    expect(await fs.readFile(path.join(root, '.prettierrc'), 'utf-8')).toContain('"singleQuote": true');
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf-8'));
    expect(pkg.scripts.format).toBe('prettier --write .');
    expect(pkg.scripts.test).toBe('vitest run');
    expect(await fs.readFile(path.join(root, 'tests', 'example.test.js'), 'utf-8')).toContain('vitest');
  });
});
