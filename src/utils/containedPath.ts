import fs from 'node:fs/promises';
import path from 'node:path';

export interface ResolveContainedReadPathOptions {
  rejectAbsolute?: boolean;
  label?: string;
}

/**
 * Resolve a user- or agent-supplied path for reading relative to `rootPath`
 * (never `process.cwd()`), enforcing strict containment inside `realpath(rootPath)`
 * and rejecting symlinks that escape the repository root.
 */
export async function resolveContainedReadPath(
  rootPath: string,
  inputPath: string,
  options: ResolveContainedReadPathOptions = {},
): Promise<string> {
  const label = options.label ?? 'Path';
  const trimmed = inputPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new Error(`${label} must be a non-empty path.`);
  }
  if (options.rejectAbsolute && isAbsoluteLike(trimmed)) {
    throw new Error(`${label} must be a repo-relative path inside the project root.`);
  }

  const rootResolved = path.resolve(rootPath);
  const rootReal = await resolveRealRoot(rootResolved);
  const candidate = path.resolve(rootResolved, trimmed);

  let baseRoot: string;
  if (isContainedRelative(rootResolved, candidate)) {
    baseRoot = rootResolved;
  } else if (!options.rejectAbsolute && isContainedRelative(rootReal, candidate)) {
    baseRoot = rootReal;
  } else {
    throw new Error(`${label} must stay inside the project root.`);
  }

  const relative = path.relative(baseRoot, candidate);
  if (relative) {
    await assertSegmentsContained(rootReal, relative, label);
  }
  return candidate;
}

export function isAbsoluteLike(value: string): boolean {
  return path.isAbsolute(value) || /^[A-Za-z]:/.test(value);
}

export function isLexicallyInsideRoot(rootPath: string, targetPath: string): boolean {
  return isContainedRelative(path.resolve(rootPath), path.resolve(rootPath, targetPath));
}

function isContainedRelative(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

async function resolveRealRoot(rootResolved: string): Promise<string> {
  try {
    return await fs.realpath(rootResolved);
  } catch (error) {
    if (isNodeErrorCode(error, 'ENOENT')) return rootResolved;
    throw error;
  }
}

async function assertSegmentsContained(
  rootReal: string,
  relative: string,
  label: string,
  visited: Set<string> = new Set(),
): Promise<void> {
  const segments = relative.split(path.sep).filter(Boolean);
  let current = rootReal;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if (isNodeErrorCode(error, 'ENOENT')) return;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      current = await resolveContainedSymlink(rootReal, current, label, visited);
    }
  }
}

async function resolveContainedSymlink(
  rootReal: string,
  linkPath: string,
  label: string,
  visited: Set<string>,
): Promise<string> {
  if (visited.has(linkPath)) {
    throw new Error(`${label} contains a symlink loop.`);
  }
  visited.add(linkPath);
  try {
    try {
      const resolvedTarget = await fs.realpath(linkPath);
      if (!isContainedRelative(rootReal, resolvedTarget)) {
        throw new Error(`${label} must stay inside the project root (symlink escape blocked).`);
      }
      return resolvedTarget;
    } catch (error) {
      if (!isNodeErrorCode(error, 'ENOENT')) throw error;
      const rawTarget = await fs.readlink(linkPath);
      const resolvedDangling = path.resolve(path.dirname(linkPath), rawTarget);
      if (!isContainedRelative(rootReal, resolvedDangling)) {
        throw new Error(`${label} must stay inside the project root (symlink escape blocked).`, {
          cause: error,
        });
      }
      const danglingRelative = path.relative(rootReal, resolvedDangling);
      if (danglingRelative) {
        await assertSegmentsContained(rootReal, danglingRelative, label, visited);
      }
      return resolvedDangling;
    }
  } finally {
    visited.delete(linkPath);
  }
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}
