import fg from 'fast-glob';
import { constants as fsConstants, type Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileEntry } from '../types.js';
import { isAbsoluteLike, isLexicallyInsideRoot } from './containedPath.js';

export interface WalkOptions {
  ignore?: string[];
  extensions?: string[];
  paths?: string[];
}

const DEFAULT_IGNORE = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/coverage/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.cache/**',
  '**/.projscan-cache/**',
  '**/.projscan-memory/**',
  '**/.turbo/**',
  '**/.output/**',
  '**/.DS_Store',
  '**/Thumbs.db',
  // Python noise. Without these, a repo with a committed virtualenv
  // or interpreter bytecode cache would scan thousands of third-party
  // files and tank the health score.
  '**/venv/**',
  '**/.venv/**',
  '**/env/**',
  '**/.env/**/*',
  '**/__pycache__/**',
  '**/.tox/**',
  '**/.pytest_cache/**',
  '**/.mypy_cache/**',
  '**/.ruff_cache/**',
  '**/.eggs/**',
  '**/*.egg-info/**',
];

async function assertRootReadable(rootPath: string): Promise<boolean> {
  let stat: Stats;
  try {
    stat = await fs.stat(rootPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
  const mode = stat.isDirectory() ? fsConstants.R_OK | fsConstants.X_OK : fsConstants.R_OK;
  await fs.access(rootPath, mode);
  return true;
}

export async function walkFiles(rootPath: string, options?: WalkOptions): Promise<FileEntry[]> {
  const ignore = options?.ignore ?? DEFAULT_IGNORE;

  let pattern: string | string[] = '**/*';
  if (options?.paths) {
    if (options.paths.length === 0) return [];
    const safePaths = options.paths.filter((filePath) => {
      if (!filePath || filePath.includes('\0') || isAbsoluteLike(filePath)) return false;
      const normalized = filePath.replace(/\\/g, '/');
      return isLexicallyInsideRoot(rootPath, normalized);
    });
    if (safePaths.length === 0) return [];
    // fast-glob's escapePath keeps literal bracket/paren segments (e.g. Next.js
    // `[id]` or `(group)`) exact and preserves full picomatch ignore semantics,
    // even though escaped characters make fast-glob treat them as dynamic patterns.
    pattern = safePaths.map((filePath) => fg.escapePath(filePath));
  } else if (options?.extensions?.length) {
    const exts = options.extensions.map((e) => e.replace(/^\./, ''));
    pattern = exts.length === 1 ? `**/*.${exts[0]}` : `**/*.{${exts.join(',')}}`;
  }

  if (!(await assertRootReadable(rootPath))) {
    return [];
  }

  const entries = await fg(pattern, {
    cwd: rootPath,
    absolute: false,
    dot: true,
    ignore,
    stats: true,
    onlyFiles: true,
    followSymbolicLinks: false,
    suppressErrors: true,
  });

  return entries.map((entry) => {
    const relativePath = typeof entry === 'string' ? entry : entry.path;
    const stats = typeof entry === 'string' ? undefined : entry.stats;

    return {
      relativePath,
      absolutePath: path.resolve(rootPath, relativePath),
      extension: path.extname(relativePath).toLowerCase(),
      sizeBytes: stats?.size ?? 0,
      directory: path.dirname(relativePath),
    };
  });
}

export function getDefaultIgnorePatterns(): string[] {
  return [...DEFAULT_IGNORE];
}
