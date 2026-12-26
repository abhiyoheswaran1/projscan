import { describe, it, expect, afterEach } from 'vitest';
import { walkFiles, getDefaultIgnorePatterns } from '../../src/utils/fileWalker.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

describe('fileWalker', () => {
  let tmpDir: string;

  async function createTmpDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-test-'));
    return dir;
  }

  async function createFile(dir: string, relativePath: string, content = ''): Promise<void> {
    const fullPath = path.join(dir, relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, 'utf-8');
  }

  afterEach(async () => {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
      tmpDir = '';
    }
  });

  it('should find all files in a directory', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'index.ts', 'export {}');
    await createFile(tmpDir, 'utils/helper.ts', 'export {}');
    await createFile(tmpDir, 'styles/main.css', 'body {}');

    const files = await walkFiles(tmpDir);
    expect(files).toHaveLength(3);

    const paths = files.map((f) => f.relativePath).sort();
    expect(paths).toContain('index.ts');
    expect(paths).toContain('utils/helper.ts');
    expect(paths).toContain('styles/main.css');
  });

  it('should ignore node_modules by default', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'index.ts', 'export {}');
    await createFile(tmpDir, 'node_modules/pkg/index.js', 'module.exports = {}');

    const files = await walkFiles(tmpDir);
    expect(files).toHaveLength(1);
    expect(files[0].relativePath).toBe('index.ts');
  });

  it('should return correct file extensions', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'app.tsx', '');
    await createFile(tmpDir, 'style.scss', '');
    await createFile(tmpDir, 'data.json', '{}');

    const files = await walkFiles(tmpDir);
    const extensions = files.map((f) => f.extension).sort();
    expect(extensions).toEqual(['.json', '.scss', '.tsx']);
  });

  it('should filter by extensions when provided', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'index.ts', '');
    await createFile(tmpDir, 'style.css', '');
    await createFile(tmpDir, 'data.json', '{}');

    const files = await walkFiles(tmpDir, { extensions: ['.ts'] });
    expect(files).toHaveLength(1);
    expect(files[0].extension).toBe('.ts');
  });

  it('should return default ignore patterns', () => {
    const patterns = getDefaultIgnorePatterns();
    expect(patterns).toContain('**/node_modules/**');
    expect(patterns).toContain('**/.git/**');
    expect(patterns).toContain('**/dist/**');
  });

  it('should ignore Python virtualenv and cache dirs by default', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'app.py', 'x = 1');
    await createFile(tmpDir, 'venv/lib/site-packages/requests/__init__.py', '');
    await createFile(tmpDir, '.venv/lib/site-packages/flask/__init__.py', '');
    await createFile(tmpDir, '__pycache__/app.cpython-312.pyc', '');
    await createFile(tmpDir, '.pytest_cache/v/cache/lastfailed', '');
    await createFile(tmpDir, '.mypy_cache/3.12/builtins.meta.json', '');
    await createFile(tmpDir, '.ruff_cache/0.1.0/foo.bin', '');
    await createFile(tmpDir, 'my_pkg.egg-info/PKG-INFO', '');

    const files = await walkFiles(tmpDir);
    expect(files).toHaveLength(1);
    expect(files[0].relativePath).toBe('app.py');
  });

  it('should ignore projscan local state and OS metadata by default', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'src/index.ts', 'export const value = 1;');
    await createFile(tmpDir, '.DS_Store', 'metadata');
    await createFile(tmpDir, 'docs/.DS_Store', 'metadata');
    await createFile(tmpDir, '.projscan-cache/graph.json', '{}');
    await createFile(tmpDir, '.projscan-memory/memory.json', '{}');

    const files = await walkFiles(tmpDir);
    expect(files.map((f) => f.relativePath)).toEqual(['src/index.ts']);
  });

  it('should expose the new Python ignore patterns via the public helper', () => {
    const patterns = getDefaultIgnorePatterns();
    expect(patterns).toContain('**/venv/**');
    expect(patterns).toContain('**/__pycache__/**');
    expect(patterns).toContain('**/*.egg-info/**');
    expect(patterns).toContain('**/.projscan-cache/**');
    expect(patterns).toContain('**/.projscan-memory/**');
    expect(patterns).toContain('**/.DS_Store');
  });

  it('should return an empty array for empty options.paths', async () => {
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'src/index.ts', 'export const a = 1;');

    const files = await walkFiles(tmpDir, { paths: [] });
    expect(files).toEqual([]);
  });

  it('should return an empty array for a non-existent rootPath', async () => {
    const missing = path.join(os.tmpdir(), `projscan-missing-${Date.now()}`);
    const files = await walkFiles(missing);
    expect(files).toEqual([]);
  });

  it('should reject escaping and absolute entries in options.paths while preserving literal brackets and parens', async () => {
    const parent = await createTmpDir();
    tmpDir = parent;
    const repoRoot = path.join(parent, 'repo');
    const outsideFile = path.join(parent, 'outside.ts');

    await createFile(repoRoot, 'src/app/[id]/page.tsx', 'export default 1;');
    await createFile(repoRoot, 'src/app/(auth)/login/page.tsx', 'export default 2;');
    await createFile(repoRoot, 'node_modules/pkg/index.js', 'module.exports = {};');
    await createFile(parent, 'outside.ts', 'export const secret = true;');

    const files = await walkFiles(repoRoot, {
      paths: [
        'src/app/[id]/page.tsx',
        'src/app/(auth)/login/page.tsx',
        'node_modules/pkg/index.js',
        '../outside.ts',
        'src/../../outside.ts',
        '..\\outside.ts',
        outsideFile,
        'C:\\secret.ts',
      ],
    });

    expect(files.map((f) => f.relativePath).sort()).toEqual([
      'src/app/(auth)/login/page.tsx',
      'src/app/[id]/page.tsx',
    ]);
  });

  it('should not follow symlinked directories or symlink loops', async () => {
    const parent = await createTmpDir();
    tmpDir = parent;
    const repoRoot = path.join(parent, 'repo');
    const externalDir = path.join(parent, 'external');

    await createFile(repoRoot, 'src/index.ts', 'export const ok = true;');
    await createFile(externalDir, 'secret.ts', 'export const secret = true;');
    await fs.symlink(externalDir, path.join(repoRoot, 'external-link'));
    await fs.symlink(repoRoot, path.join(repoRoot, 'self-loop'));

    const files = await walkFiles(repoRoot);
    expect(files.map((f) => f.relativePath)).toEqual(['src/index.ts']);
  });

  it('should skip unreadable subdirectories when walking a readable root', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    tmpDir = await createTmpDir();
    await createFile(tmpDir, 'readable.ts', 'export const ok = true;');
    const lockedDir = path.join(tmpDir, 'locked');
    await createFile(lockedDir, 'hidden.ts', 'export const hidden = true;');
    await fs.chmod(lockedDir, 0o000);

    try {
      const files = await walkFiles(tmpDir);
      expect(files.map((f) => f.relativePath)).toEqual(['readable.ts']);
    } finally {
      await fs.chmod(lockedDir, 0o755);
    }
  });

  it('should surface EACCES when rootPath itself is unreadable', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    tmpDir = await createTmpDir();
    const lockedRoot = path.join(tmpDir, 'locked-root');
    await createFile(lockedRoot, 'index.ts', 'export const ok = true;');
    await fs.chmod(lockedRoot, 0o000);

    try {
      await expect(walkFiles(lockedRoot)).rejects.toMatchObject({ code: 'EACCES' });
    } finally {
      await fs.chmod(lockedRoot, 0o755);
    }
  });
});
