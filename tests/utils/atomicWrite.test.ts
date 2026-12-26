import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile } from '../../src/utils/atomicWrite.js';

describe('atomicWriteFile', () => {
  let tmpDir: string | undefined;

  async function createTmpDir(): Promise<string> {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-atomic-'));
    return tmpDir;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
      tmpDir = undefined;
    }
  });

  it('writes content atomically without leaving temp files', async () => {
    const dir = await createTmpDir();
    const target = path.join(dir, 'data.json');

    await atomicWriteFile(target, '{"ok":true}\n');

    expect(await fs.readFile(target, 'utf-8')).toBe('{"ok":true}\n');
    const entries = await fs.readdir(dir);
    expect(entries).toEqual(['data.json']);
  });

  it('cleans up temp file and rethrows when writeFile fails', async () => {
    const dir = await createTmpDir();
    const target = path.join(dir, 'data.json');
    const realOpen = fs.open.bind(fs);
    const enospc = Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });

    vi.spyOn(fs, 'open').mockImplementation(async (filePath, flags, mode) => {
      const handle = await realOpen(filePath, flags, mode);
      if (String(filePath).includes('.projscan-tmp-')) {
        vi.spyOn(handle, 'writeFile').mockRejectedValueOnce(enospc);
      }
      return handle;
    });

    await expect(atomicWriteFile(target, 'payload')).rejects.toThrow('no space left on device');

    const entries = await fs.readdir(dir);
    expect(entries.filter((name) => name.includes('.projscan-tmp-'))).toEqual([]);
    expect(entries).toEqual([]);
  });

  it('cleans up temp file and rethrows when sync fails', async () => {
    const dir = await createTmpDir();
    const target = path.join(dir, 'data.json');
    const realOpen = fs.open.bind(fs);
    const eio = Object.assign(new Error('i/o error'), { code: 'EIO' });

    vi.spyOn(fs, 'open').mockImplementation(async (filePath, flags, mode) => {
      const handle = await realOpen(filePath, flags, mode);
      if (String(filePath).includes('.projscan-tmp-')) {
        vi.spyOn(handle, 'sync').mockRejectedValueOnce(eio);
      }
      return handle;
    });

    await expect(atomicWriteFile(target, 'payload')).rejects.toThrow('i/o error');

    const entries = await fs.readdir(dir);
    expect(entries.filter((name) => name.includes('.projscan-tmp-'))).toEqual([]);
    expect(entries).toEqual([]);
  });

  it('cleans up temp file and rethrows when rename fails', async () => {
    const dir = await createTmpDir();
    const target = path.join(dir, 'data.json');
    const eacces = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(eacces);

    await expect(atomicWriteFile(target, 'payload')).rejects.toThrow('permission denied');

    const entries = await fs.readdir(dir);
    expect(entries.filter((name) => name.includes('.projscan-tmp-'))).toEqual([]);
  });
});
