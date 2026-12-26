import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveGitWorktreeTarget, type GitWorktreeTarget } from './gitWorktreeTarget.js';

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_REFS = ['origin/main', 'origin/master', 'main', 'master'];

// projscan writes these directories itself (graph/session/workspace caches,
// trust memory) as a side effect of running. They are never the user's work,
// so they must never be reported as changed files — otherwise projscan counts
// its own scratch output as uncommitted user changes, which is wrong on its
// own terms and races non-deterministically against the git-status snapshot.
// Paths here are already normalized to POSIX separators by normalizePath.
const PROJSCAN_ARTIFACT_PREFIXES = ['.projscan-cache/', '.projscan-memory/'];

function isProjscanArtifactPath(file: string): boolean {
  return PROJSCAN_ARTIFACT_PREFIXES.some((prefix) => file.startsWith(prefix));
}

export interface ChangedFilesResult {
  available: boolean;
  reason?: string;
  baseRef: string | null;
  files: string[];
  uncommittedFiles: string[];
  effectiveWorktreePath?: string;
  effectiveWorktreeBranch?: string | null;
  effectiveWorktreeHead?: string | null;
  gitCommonRoot?: string | null;
}

/** Reject git refs that start with `-` or contain ASCII control characters or whitespace. */
export function isValidGitRef(ref: string): boolean {
  if (typeof ref !== 'string' || ref.length === 0 || ref.startsWith('-')) return false;
  // eslint-disable-next-line no-control-regex
  return !/[\x00-\x1f\x7f]/.test(ref) && !/\s/.test(ref);
}

/**
 * Return files changed since a git base ref. Uses three-dot diff semantics
 * (merge-base…headRef) to surface "new in this branch" changes. Falls back
 * across a list of common base refs, then HEAD~1 if none exist.
 *
 * When an explicit headRef is supplied and is not 'HEAD', uncommitted
 * working-tree changes are excluded so the result matches ref-to-ref diffs.
 *
 * Returned paths are relative (POSIX-style) to rootPath, matching FileEntry.relativePath.
 */
export async function getChangedFiles(
  rootPath: string,
  explicitBaseRef?: string,
  explicitHeadRef?: string,
): Promise<ChangedFilesResult> {
  const target = await resolveGitWorktreeTarget(rootPath).catch(() => null);
  const gitCwd = target?.effectiveWorktreePath ?? rootPath;
  const subPrefix = subdirectoryPrefixFor(target);
  const isRepo = await isGitRepo(gitCwd);
  if (!isRepo) {
    return withTargetMetadata(
      {
      available: false,
      reason: 'not a git repository',
      baseRef: null,
      files: [],
      uncommittedFiles: [],
      },
      target,
    );
  }

  const explicitBase = explicitBaseRef !== undefined;
  const explicitHead = explicitHeadRef !== undefined;
  const headRef = explicitHeadRef ?? 'HEAD';

  if (explicitBase && !isValidGitRef(explicitBaseRef)) {
    return withTargetMetadata(
      {
        available: false,
        reason: `invalid git ref: ${explicitBaseRef}`,
        baseRef: null,
        files: [],
        uncommittedFiles: [],
      },
      target,
    );
  }
  if (explicitHead && !isValidGitRef(explicitHeadRef)) {
    return withTargetMetadata(
      {
        available: false,
        reason: `invalid git ref: ${explicitHeadRef}`,
        baseRef: null,
        files: [],
        uncommittedFiles: [],
      },
      target,
    );
  }
  if (explicitHead && !(await refExists(gitCwd, headRef))) {
    return withTargetMetadata(
      {
        available: false,
        reason: `ref not found: ${headRef}`,
        baseRef: null,
        files: [],
        uncommittedFiles: [],
      },
      target,
    );
  }

  const explicit = explicitBase || explicitHead;
  const includeUncommitted = !explicitHead || headRef === 'HEAD';
  const candidates = explicitBaseRef ? [explicitBaseRef] : [...DEFAULT_BASE_REFS, 'HEAD~1'];
  let lastError: string | null = null;

  for (const ref of candidates) {
    const exists = await refExists(gitCwd, ref);
    if (!exists) {
      lastError = `ref not found: ${ref}`;
      continue;
    }
    const resolvesToHead = await refResolvesToHead(gitCwd, ref, headRef);
    if (resolvesToHead) {
      const reason = `base ref "${ref}" resolves to ${headRef} and would hide committed changes`;
      if (explicitBase) {
        return withTargetMetadata(
          {
          available: false,
          reason,
          baseRef: null,
          files: [],
          uncommittedFiles: [],
          },
          target,
        );
      }
      lastError = reason;
      continue;
    }
    try {
      const raw = await diffNames(gitCwd, ref, headRef, includeUncommitted);
      const files = scopeToSubdirectory(raw.files, subPrefix);
      const uncommittedFiles = scopeToSubdirectory(raw.uncommittedFiles, subPrefix);
      return withTargetMetadata(
        { available: true, baseRef: ref, files, uncommittedFiles },
        target,
      );
    } catch (err) {
      // 1.10+ — surface stdio-too-large explicitly instead of letting it
      // fall through to the generic "no usable base ref" path. The ref
      // exists; the diff against it is just too big to fit in our 10MB
      // buffer (typical when HEAD has diverged from the base by 100K+
      // files). The user needs a closer base ref or a streaming reader,
      // not a missing-ref diagnosis.
      if (isMaxBufferError(err)) {
        return withTargetMetadata(
          {
          available: false,
          reason:
            `git diff against "${ref}" exceeded the 10MB output buffer ` +
            '(typically > 100K files changed). Use --base-ref to pin a closer ref.',
          baseRef: null,
          files: [],
          uncommittedFiles: [],
          },
          target,
        );
      }
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Last resort: include uncommitted changes only when no explicit ref was specified.
  if (!explicit) {
    try {
      const files = scopeToSubdirectory(await statusNames(gitCwd), subPrefix);
      if (files.length > 0) {
        return withTargetMetadata(
          { available: true, baseRef: '(working tree)', files, uncommittedFiles: files },
          target,
        );
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return withTargetMetadata(
    {
    available: false,
    reason: lastError ?? 'no usable base ref found',
    baseRef: null,
    files: [],
    uncommittedFiles: [],
    },
    target,
  );
}

function subdirectoryPrefixFor(target: GitWorktreeTarget | null): string | null {
  if (!target) return null;
  const rel = path.relative(target.effectiveWorktreePath, target.requestedPath);
  if (!rel || rel === '.' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return null;
  }
  return `${rel.split(path.sep).join('/')}/`;
}

function scopeToSubdirectory(files: string[], subPrefix: string | null): string[] {
  if (!subPrefix) return files;
  return files
    .filter((file) => file.startsWith(subPrefix))
    .map((file) => file.slice(subPrefix.length))
    .filter((file) => !isProjscanArtifactPath(file));
}

function withTargetMetadata(
  result: ChangedFilesResult,
  target: GitWorktreeTarget | null,
): ChangedFilesResult {
  if (!target) return result;
  return {
    ...result,
    effectiveWorktreePath: target.effectiveWorktreePath,
    effectiveWorktreeBranch: target.branch,
    effectiveWorktreeHead: target.head,
    gitCommonRoot: target.gitCommonRoot,
  };
}

async function refResolvesToHead(
  rootPath: string,
  ref: string,
  headRef = 'HEAD',
): Promise<boolean> {
  try {
    const [head, candidate] = await Promise.all([
      resolveRef(rootPath, headRef),
      resolveRef(rootPath, ref),
    ]);
    return head === candidate;
  } catch {
    return false;
  }
}

async function resolveRef(rootPath: string, ref: string): Promise<string> {
  if (!isValidGitRef(ref)) throw new Error(`invalid git ref: ${ref}`);
  const { stdout } = await execFileAsync(
    'git',
    ['rev-parse', '--verify', '--end-of-options', ref],
    { cwd: rootPath },
  );
  return stdout.trim();
}

async function isGitRepo(rootPath: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['rev-parse', '--git-dir'], { cwd: rootPath });
    return true;
  } catch {
    return false;
  }
}

async function refExists(rootPath: string, ref: string): Promise<boolean> {
  if (!isValidGitRef(ref)) return false;
  try {
    await execFileAsync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', ref], {
      cwd: rootPath,
    });
    return true;
  } catch {
    return false;
  }
}

async function diffNames(
  rootPath: string,
  baseRef: string,
  headRef = 'HEAD',
  includeUncommitted = true,
): Promise<{ files: string[]; uncommittedFiles: string[] }> {
  if (!isValidGitRef(baseRef)) throw new Error(`invalid git ref: ${baseRef}`);
  if (!isValidGitRef(headRef)) throw new Error(`invalid git ref: ${headRef}`);
  const { stdout } = await execFileAsync(
    'git',
    ['diff', '-z', '--name-only', '--end-of-options', `${baseRef}...${headRef}`, '--'],
    { cwd: rootPath, encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
  );

  // Also include uncommitted changes so PR-style runs cover work-in-progress edits.
  let uncommitted: string[] = [];
  if (includeUncommitted) {
    try {
      uncommitted = await statusNames(rootPath);
    } catch {
      // ignore
    }
  }

  const set = new Set<string>();
  for (const file of parseNulList(stdout)) {
    if (!file) continue;
    const normalized = normalizePath(file);
    if (isProjscanArtifactPath(normalized)) continue;
    set.add(normalized);
  }
  for (const f of uncommitted) set.add(f);

  return { files: [...set].sort(), uncommittedFiles: uncommitted };
}

async function statusNames(rootPath: string): Promise<string[]> {
  const { stdout } = await execFileAsync(
    'git',
    ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { cwd: rootPath, encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
  );
  const out = new Set<string>();
  const entries = parseNulList(stdout);
  for (let index = 0; index < entries.length; index += 1) {
    const raw = entries[index];
    if (!raw) continue;
    const status = raw.slice(0, 2);
    const file = raw.slice(3);
    if (!file) continue;
    const normalized = normalizePath(file);
    if (!isProjscanArtifactPath(normalized)) out.add(normalized);
    if (isRenameOrCopyStatus(status)) index += 1;
  }
  return [...out];
}

function parseNulList(stdout: string | Buffer): string[] {
  const value = Buffer.isBuffer(stdout) ? stdout.toString('utf-8') : stdout;
  return value.split('\0').filter((entry) => entry.length > 0);
}

function isRenameOrCopyStatus(status: string): boolean {
  return status.includes('R') || status.includes('C');
}

function normalizePath(p: string): string {
  return p.split(path.sep).join('/');
}

function isMaxBufferError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return true;
  if (typeof e.message === 'string' && /maxBuffer length exceeded/i.test(e.message)) return true;
  return false;
}
