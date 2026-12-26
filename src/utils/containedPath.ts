import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface ResolveContainedReadPathOptions {
  rejectAbsolute?: boolean;
  label?: string;
}

export interface ResolveNoSymlinkPathOptions {
  label?: string;
}

export interface ResolvedNoSymlinkPath {
  absPath: string;
  rootReal: string;
  stat: Stats | null;
}

/**
 * Return true if `p` is a non-empty, repo-relative path without NUL bytes,
 * absolute or Windows drive-prefixed forms, or `..` traversal segments.
 */
export function isSafeRelativeRepoPath(p: string): boolean {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (p.includes('\0')) return false;
  if (isAbsoluteLike(p)) return false;
  if (p.split(/[/\\]/).some((seg) => seg === '..')) return false;
  return true;
}

/**
 * Resolve a repo-relative path strictly inside `realpath(rootPath)`, walking
 * every existing segment with `lstat` and refusing ANY symlink (including
 * internal symlinks and dangling symlinks). Returns the resolved absolute path
 * under `rootReal`, `rootReal`, and the `lstat` result for the final segment
 * (or `null` when it or an ancestor does not exist yet). Non-ENOENT errors
 * (e.g. `EACCES`, `ENOTDIR`, `ELOOP`) are rethrown.
 */
export async function resolveNoSymlinkPath(
  rootPath: string,
  relPath: string,
  options: ResolveNoSymlinkPathOptions = {},
): Promise<ResolvedNoSymlinkPath> {
  const label = options.label ?? 'Path';
  if (!isSafeRelativeRepoPath(relPath)) {
    throw new Error(
      `Refused unsafe ${label.toLowerCase()} "${relPath}". Targets must be repo-relative; absolute paths, drive prefixes, NUL bytes, and ".." segments are rejected.`,
    );
  }
  const rootResolved = path.resolve(rootPath);
  const rootReal = await fs.realpath(rootResolved);
  const candidate = path.resolve(rootReal, relPath);
  if (!isContainedRelative(rootReal, candidate)) {
    throw new Error(`Refused unsafe ${label.toLowerCase()} "${relPath}": escapes project root.`);
  }
  const relative = path.relative(rootReal, candidate);
  if (!relative) {
    const stat = await fs.lstat(rootReal);
    return { absPath: rootReal, rootReal, stat };
  }
  const segments = relative.split(path.sep).filter(Boolean);
  let current = rootReal;
  let finalStat: Stats | null = null;
  for (let i = 0; i < segments.length; i++) {
    current = path.join(current, segments[i]);
    let stat: Stats;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if (isNodeErrorCode(error, 'ENOENT')) {
        return { absPath: candidate, rootReal, stat: null };
      }
      throw error;
    }
    if (stat.isSymbolicLink()) {
      const linkRel = path.relative(rootReal, current).split(path.sep).join('/');
      throw new Error(
        `Refused symlink ${label.toLowerCase()} "${relPath}" (symlink at "${linkRel}").`,
      );
    }
    if (i === segments.length - 1) {
      finalStat = stat;
    }
  }
  return { absPath: candidate, rootReal, stat: finalStat };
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
  } else if (!options.rejectAbsolute && path.isAbsolute(trimmed)) {
    // Handle symlinked ancestors of root (e.g. /var -> /private/var on macOS)
    // when rootPath is already realpath-resolved (process.cwd()).
    const resolvedCandidate = await resolveExistingAncestorRealpath(candidate);
    if (!isContainedRelative(rootReal, resolvedCandidate)) {
      throw new Error(`${label} must stay inside the project root.`);
    }
    const relative = path.relative(rootReal, resolvedCandidate);
    if (relative) {
      await assertSegmentsContained(rootReal, relative, label);
    }
    return resolvedCandidate;
  } else {
    throw new Error(`${label} must stay inside the project root.`);
  }

  const relative = path.relative(baseRoot, candidate);
  if (relative) {
    await assertSegmentsContained(rootReal, relative, label);
  }
  return candidate;
}

const SAFE_PKG_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;

/**
 * Return true if `name` is a safe npm package name without path traversal
 * segments, separators beyond a single `@scope/name`, backslashes, NUL bytes,
 * or leading dots/slashes.
 */
export function isSafePackageName(name: string): boolean {
  if (typeof name !== 'string' || name.length === 0 || name.length > 214) return false;
  if (name.includes('\0') || name.includes('\\')) return false;
  if (name.startsWith('@')) {
    const parts = name.split('/');
    if (parts.length !== 2) return false;
    const scope = parts[0].slice(1);
    const pkg = parts[1];
    return SAFE_PKG_SEGMENT_RE.test(scope) && SAFE_PKG_SEGMENT_RE.test(pkg);
  }
  if (name.includes('/')) return false;
  return SAFE_PKG_SEGMENT_RE.test(name);
}

/**
 * Resolve an installed package directory strictly inside `realpath(nodeModulesDir)`,
 * rejecting unsafe package names and symlinks that escape `node_modules`.
 * Returns `null` if the package name is unsafe, missing, or escapes `node_modules`.
 */
export async function resolveContainedPackageDir(
  nodeModulesDir: string,
  packageName: string,
): Promise<string | null> {
  if (!isSafePackageName(packageName)) return null;
  try {
    const nodeModulesReal = await fs.realpath(nodeModulesDir);
    const candidate = path.resolve(nodeModulesReal, ...packageName.split('/'));
    if (!isContainedRelative(nodeModulesReal, candidate) || candidate === nodeModulesReal) {
      return null;
    }
    const pkgReal = await fs.realpath(candidate);
    if (!isContainedRelative(nodeModulesReal, pkgReal) || pkgReal === nodeModulesReal) {
      return null;
    }
    return pkgReal;
  } catch {
    return null;
  }
}

/**
 * Resolve a file strictly inside a previously-contained package directory,
 * rejecting symlinks that escape that package directory.
 */
export async function resolveContainedPackageFile(
  pkgRealDir: string,
  fileName: string,
): Promise<string | null> {
  if (!isSafeRelativeRepoPath(fileName)) return null;
  try {
    const candidate = path.resolve(pkgRealDir, fileName);
    if (!isContainedRelative(pkgRealDir, candidate) || candidate === pkgRealDir) {
      return null;
    }
    const fileReal = await fs.realpath(candidate);
    if (!isContainedRelative(pkgRealDir, fileReal) || fileReal === pkgRealDir) {
      return null;
    }
    return fileReal;
  } catch {
    return null;
  }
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

async function resolveExistingAncestorRealpath(candidate: string): Promise<string> {
  const trailing: string[] = [];
  let current = candidate;
  while (true) {
    try {
      const real = await fs.realpath(current);
      return trailing.length > 0 ? path.join(real, ...trailing.reverse()) : real;
    } catch (error) {
      if (!isNodeErrorCode(error, 'ENOENT')) throw error;
      const parent = path.dirname(current);
      if (parent === current) return candidate;
      trailing.push(path.basename(current));
      current = parent;
    }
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
