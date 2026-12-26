import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  isAbsoluteLike,
  isLexicallyInsideRoot,
  resolveContainedReadPath,
} from '../../src/utils/containedPath.js';

describe('containedPath', () => {
  const tmpDirs: string[] = [];

  async function createTmpDir(prefix = 'projscan-contained-'): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    tmpDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    await Promise.all(
      tmpDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
    );
  });

  describe('isAbsoluteLike', () => {
    it('detects POSIX and Windows drive-letter paths', () => {
      expect(isAbsoluteLike('/etc/passwd')).toBe(true);
      expect(isAbsoluteLike('C:\\Windows\\System32')).toBe(true);
      expect(isAbsoluteLike('c:/temp/file.txt')).toBe(true);
      expect(isAbsoluteLike('C:foo.txt')).toBe(true);
      expect(isAbsoluteLike('src/index.ts')).toBe(false);
      expect(isAbsoluteLike('./src/index.ts')).toBe(false);
      expect(isAbsoluteLike('../outside.ts')).toBe(false);
    });
  });

  describe('isLexicallyInsideRoot', () => {
    it('allows root and nested paths while rejecting traversal', () => {
      const root = path.resolve('/tmp/project-root');
      expect(isLexicallyInsideRoot(root, '.')).toBe(true);
      expect(isLexicallyInsideRoot(root, 'src/index.ts')).toBe(true);
      expect(isLexicallyInsideRoot(root, 'src/../README.md')).toBe(true);
      expect(isLexicallyInsideRoot(root, '..')).toBe(false);
      expect(isLexicallyInsideRoot(root, '../project-root-sibling/file.ts')).toBe(false);
      expect(isLexicallyInsideRoot(root, 'src/../../outside.ts')).toBe(false);
      expect(isLexicallyInsideRoot(root, '/etc/passwd')).toBe(false);
    });
  });

  describe('resolveContainedReadPath', () => {
    it('rejects empty, whitespace-only, and null-byte paths', async () => {
      const root = await createTmpDir();
      await expect(resolveContainedReadPath(root, '')).rejects.toThrow(/non-empty/);
      await expect(resolveContainedReadPath(root, '   \t\n  ')).rejects.toThrow(/non-empty/);
      await expect(resolveContainedReadPath(root, 'src/file\0.ts')).rejects.toThrow(/non-empty/);
      await expect(resolveContainedReadPath(root, ' ', { label: 'feedbackPath' })).rejects.toThrow(
        /feedbackPath must be a non-empty path/,
      );
    });

    it('rejects absolute and Windows drive-letter paths when rejectAbsolute is set', async () => {
      const root = await createTmpDir();
      await expect(
        resolveContainedReadPath(root, '/etc/passwd', { rejectAbsolute: true }),
      ).rejects.toThrow(/repo-relative/);
      await expect(
        resolveContainedReadPath(root, 'C:\\secret.txt', { rejectAbsolute: true }),
      ).rejects.toThrow(/repo-relative/);
      await expect(
        resolveContainedReadPath(root, 'C:foo.txt', { rejectAbsolute: true }),
      ).rejects.toThrow(/repo-relative/);
    });

    it('rejects lexical traversal and sibling-prefix escapes', async () => {
      const parent = await createTmpDir();
      const root = path.join(parent, 'repo');
      const sibling = path.join(parent, 'repo-other');
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(sibling, { recursive: true });

      await expect(resolveContainedReadPath(root, '../repo-other/secret.txt')).rejects.toThrow(
        /inside the project root/,
      );
      await expect(resolveContainedReadPath(root, 'a/../../outside.txt')).rejects.toThrow(
        /inside the project root/,
      );
    });

    it('resolves valid paths and inside symlinks', async () => {
      const root = await createTmpDir();
      const realDir = path.join(root, 'src');
      await fs.mkdir(realDir, { recursive: true });
      const realFile = path.join(realDir, 'index.ts');
      await fs.writeFile(realFile, 'export {}');
      await fs.symlink(realFile, path.join(root, 'alias.ts'));

      await expect(resolveContainedReadPath(root, 'src/index.ts')).resolves.toBe(realFile);
      await expect(resolveContainedReadPath(root, 'alias.ts')).resolves.toBe(
        path.join(root, 'alias.ts'),
      );
      await expect(resolveContainedReadPath(root, 'src/missing.ts')).resolves.toBe(
        path.join(root, 'src/missing.ts'),
      );
    });

    it('blocks direct and multi-hop symlink escapes', async () => {
      const parent = await createTmpDir();
      const root = path.join(parent, 'repo');
      const outside = path.join(parent, 'outside');
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(outside, { recursive: true });
      const secret = path.join(outside, 'secret.txt');
      await fs.writeFile(secret, 'top-secret');

      await fs.symlink(secret, path.join(root, 'direct-escape.txt'));
      await fs.symlink(path.join(root, 'direct-escape.txt'), path.join(root, 'hop1.txt'));
      await fs.symlink(path.join(root, 'hop1.txt'), path.join(root, 'hop2.txt'));

      await expect(resolveContainedReadPath(root, 'direct-escape.txt')).rejects.toThrow(
        /symlink escape blocked/,
      );
      await expect(resolveContainedReadPath(root, 'hop2.txt')).rejects.toThrow(
        /symlink escape blocked/,
      );
    });

    it('blocks direct and chained dangling symlinks that escape the root', async () => {
      const parent = await createTmpDir();
      const root = path.join(parent, 'repo');
      const outside = path.join(parent, 'outside');
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(outside, { recursive: true });

      // Direct dangling escape
      await fs.symlink(path.join(outside, 'missing.txt'), path.join(root, 'dangling-direct'));
      await expect(resolveContainedReadPath(root, 'dangling-direct')).rejects.toThrow(
        /symlink escape blocked/,
      );

      // Chained dangling escape via an intermediate symlink pointing outside
      await fs.symlink(outside, path.join(root, 'escape-dir'));
      await fs.symlink('escape-dir/missing.txt', path.join(root, 'dangling-chain'));
      await expect(resolveContainedReadPath(root, 'dangling-chain')).rejects.toThrow(
        /symlink escape blocked/,
      );

      // Dangling symlink pointing to an existing non-symlink dir inside root stays allowed
      await fs.mkdir(path.join(root, 'inside'), { recursive: true });
      await fs.symlink('inside/missing.txt', path.join(root, 'dangling-inside'));
      await expect(resolveContainedReadPath(root, 'dangling-inside')).resolves.toBe(
        path.join(root, 'dangling-inside'),
      );
    });

    it('rejects symlink loops with ELOOP', async () => {
      const root = await createTmpDir();
      await fs.symlink(path.join(root, 'b'), path.join(root, 'a'));
      await fs.symlink(path.join(root, 'a'), path.join(root, 'b'));

      await expect(resolveContainedReadPath(root, 'a')).rejects.toMatchObject({ code: 'ELOOP' });
    });

    it('allows absolute paths inside realpath(root) when rejectAbsolute is false', async () => {
      const root = await createTmpDir();
      const realRoot = await fs.realpath(root);
      const target = path.join(realRoot, 'notes.md');
      await fs.writeFile(target, 'hi');

      await expect(resolveContainedReadPath(root, target)).resolves.toBe(target);
    });

    it('allows symlinked-alias absolute paths resolving inside realpath(root)', async () => {
      const parent = await createTmpDir();
      const realRoot = path.join(parent, 'real-repo');
      const aliasRoot = path.join(parent, 'alias-repo');
      await fs.mkdir(realRoot, { recursive: true });
      await fs.symlink(realRoot, aliasRoot);

      const resolvedRoot = await fs.realpath(realRoot);
      const targetViaAlias = path.join(aliasRoot, 'docs', 'handoff.md');
      await expect(resolveContainedReadPath(resolvedRoot, targetViaAlias)).resolves.toBe(
        path.join(resolvedRoot, 'docs', 'handoff.md'),
      );

      // Escaping target through alias must still be rejected.
      const outside = path.join(parent, 'outside');
      await fs.mkdir(outside, { recursive: true });
      await fs.symlink(outside, path.join(realRoot, 'escape-dir'));
      await expect(
        resolveContainedReadPath(resolvedRoot, path.join(aliasRoot, 'escape-dir', 'evil.md')),
      ).rejects.toThrow(/inside the project root/);
    });
  });
});
