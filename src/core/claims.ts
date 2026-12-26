import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../utils/atomicWrite.js';

const execFileAsync = promisify(execFile);

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 10_000;
const LOCK_RETRY_MIN_MS = 10;
const LOCK_RETRY_MAX_MS = 50;

interface LockMetadata {
  pid: number;
  createdAt: number;
  token: string;
}

/**
 * Swarm claims / leases (4.x coordination arc).
 *
 * An agent can claim a file, directory, or symbol so the rest of the swarm sees
 * who is working where. Claims are advisory (not a hard lock) — claiming an
 * already-claimed target still succeeds, but returns the contending claims so
 * the agent can coordinate.
 *
 * The store is shared across all git worktrees of the repo: it lives under the
 * **git common dir** (`git rev-parse --git-common-dir`), not the per-worktree
 * `.projscan-cache`, because two agents coordinating are in different worktrees
 * of the same repo. Strictly local-first — no network, no server.
 */

export interface Claim {
  id: string;
  /** Claimed target: a repo-relative file/dir path, or a symbol name. */
  target: string;
  /** Who holds the claim. */
  agent: string;
  note?: string;
  /** ISO timestamp. */
  claimedAt: string;
  /** ISO expiry (lease). Absent = never expires. */
  expiresAt?: string;
}

export interface AddClaimResult {
  claim: Claim;
  /** Existing claims by OTHER agents whose target overlaps this one. */
  contention: Claim[];
}

interface ClaimStore {
  schemaVersion: 1;
  claims: Claim[];
}

async function claimStorePath(rootPath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--git-common-dir'], {
      cwd: rootPath,
    });
    // --git-common-dir is the SAME directory for every worktree of the repo, so
    // the claim store is shared across the swarm. It may be relative to cwd.
    return path.join(path.resolve(rootPath, stdout.trim()), 'projscan', 'claims.json');
  } catch {
    // Not a git repo — fall back to the local cache (single-worktree only).
    return path.join(rootPath, '.projscan-cache', 'claims.json');
  }
}

/** Normalize a target for comparison: POSIX separators, no trailing slash. */
function normalizeTarget(target: string): string {
  const t = target.trim().split('\\').join('/');
  return t.endsWith('/') && t.length > 1 ? t.slice(0, -1) : t;
}

/** Two targets overlap if equal, or one is a directory ancestor of the other. */
export function claimTargetsOverlap(a: string, b: string): boolean {
  const na = normalizeTarget(a);
  const nb = normalizeTarget(b);
  if (na === nb) return true;
  return nb.startsWith(`${na}/`) || na.startsWith(`${nb}/`);
}

/** Active claims held by more than one agent on overlapping targets (contention). */
export function findContendedClaims(claims: Claim[], now: Date = new Date()): Claim[] {
  const active = claims.filter((c) => isClaimActive(c, now));
  const contended = new Set<Claim>();
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      if (
        active[i].agent !== active[j].agent &&
        claimTargetsOverlap(active[i].target, active[j].target)
      ) {
        contended.add(active[i]);
        contended.add(active[j]);
      }
    }
  }
  return [...contended];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isWellShapedClaim(value: unknown): value is Claim {
  if (!isPlainObject(value)) return false;
  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.target) ||
    !isNonEmptyString(value.agent) ||
    !isValidIsoDateString(value.claimedAt)
  ) {
    return false;
  }
  if (value.note !== undefined && typeof value.note !== 'string') return false;
  if (value.expiresAt !== undefined && !isValidIsoDateString(value.expiresAt)) return false;
  return true;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (isNodeErrorCode(err, 'ESRCH')) return false;
    return true;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(): number {
  return (
    LOCK_RETRY_MIN_MS + Math.floor(Math.random() * (LOCK_RETRY_MAX_MS - LOCK_RETRY_MIN_MS + 1))
  );
}

async function isLockStale(lockPath: string): Promise<boolean> {
  try {
    const [raw, stat] = await Promise.all([
      fs.readFile(lockPath, 'utf-8'),
      fs.stat(lockPath),
    ]);
    const ageByMtime = Date.now() - stat.mtimeMs;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        const meta = parsed as Partial<LockMetadata>;
        if (typeof meta.pid === 'number' && Number.isInteger(meta.pid) && meta.pid > 0) {
          if (!isProcessAlive(meta.pid)) return true;
        }
        if (typeof meta.createdAt === 'number' && Number.isFinite(meta.createdAt)) {
          if (Date.now() - meta.createdAt > LOCK_STALE_MS) return true;
        }
        return ageByMtime > LOCK_STALE_MS;
      }
    } catch {
      // Lockfile may be mid-write between open('wx') and writeFile; only treat as stale by age.
    }
    return ageByMtime > LOCK_STALE_MS;
  } catch (err) {
    if (isNodeErrorCode(err, 'ENOENT')) return false;
    throw err;
  }
}

async function releaseLock(lockPath: string, token: string): Promise<void> {
  try {
    const raw = await fs.readFile(lockPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && parsed.token !== token) {
      return;
    }
  } catch (err) {
    if (isNodeErrorCode(err, 'ENOENT')) return;
    // If metadata can't be read/parsed, still avoid leaving our own lock behind.
  }
  await fs.unlink(lockPath).catch(() => {});
}

async function withClaimStoreLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const lockPath = `${filePath}.lock`;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const token = randomUUID();
  const deadline = Date.now() + LOCK_TIMEOUT_MS;

  let acquired = false;
  while (!acquired) {
    try {
      const handle = await fs.open(lockPath, 'wx');
      try {
        const meta: LockMetadata = {
          pid: process.pid,
          createdAt: Date.now(),
          token,
        };
        await handle.writeFile(JSON.stringify(meta) + '\n', 'utf-8');
      } catch (writeErr) {
        await handle.close().catch(() => {});
        await fs.unlink(lockPath).catch(() => {});
        throw writeErr;
      }
      await handle.close();
      acquired = true;
    } catch (err) {
      if (!isNodeErrorCode(err, 'EEXIST')) throw err;
      if (await isLockStale(lockPath)) {
        await fs.unlink(lockPath).catch(() => {});
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for claims lock at ${lockPath}.`, { cause: err });
      }
      await sleep(retryDelayMs());
    }
  }

  try {
    return await fn();
  } finally {
    await releaseLock(lockPath, token);
  }
}

async function readStoreFromFile(filePath: string): Promise<ClaimStore> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if (isNodeErrorCode(err, 'ENOENT')) {
      return { schemaVersion: 1, claims: [] };
    }
    throw err;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Corrupt claims store at ${filePath}: invalid JSON (${detail}).`, {
      cause: err,
    });
  }

  if (!isPlainObject(parsed)) {
    throw new Error(`Corrupt claims store at ${filePath}: expected a JSON object.`);
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error(
      `Unsupported claims store schemaVersion (${String(parsed.schemaVersion)}) in ${filePath}; expected 1.`,
    );
  }
  if (!Array.isArray(parsed.claims)) {
    throw new Error(`Corrupt claims store at ${filePath}: expected a "claims" array.`);
  }
  const invalidIndex = parsed.claims.findIndex((entry) => !isWellShapedClaim(entry));
  if (invalidIndex !== -1) {
    throw new Error(
      `Corrupt claims store at ${filePath}: invalid claim entry at index ${invalidIndex}.`,
    );
  }

  return { schemaVersion: 1, claims: parsed.claims as Claim[] };
}

async function writeStoreToFile(filePath: string, store: ClaimStore): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await atomicWriteFile(filePath, JSON.stringify(store, null, 2) + '\n');
}

/** All claims (including unpruned expired leases), shared across the repo's worktrees. */
export async function listClaims(rootPath: string): Promise<Claim[]> {
  return (await readStoreFromFile(await claimStorePath(rootPath))).claims;
}

/**
 * Record a claim. Returns the new claim plus any contending claims (held by a
 * different agent on an overlapping target). The claim is recorded regardless —
 * it's advisory; contention is surfaced for the agent to act on.
 */
export async function addClaim(
  rootPath: string,
  input: { target: string; agent: string; note?: string; ttlSeconds?: number },
  now: () => Date = () => new Date(),
): Promise<AddClaimResult> {
  const target = normalizeTarget(input.target);
  const agent = input.agent.trim();
  if (!target || !agent) {
    throw new Error('Claim requires non-empty target and agent.');
  }
  const filePath = await claimStorePath(rootPath);
  return withClaimStoreLock(filePath, async () => {
    const at = now();
    const store = await readStoreFromFile(filePath);
    // Only ACTIVE claims (not expired leases) by a different agent contend.
    const contention = store.claims.filter(
      (c) => c.agent !== agent && isClaimActive(c, at) && claimTargetsOverlap(c.target, target),
    );
    let expiresAt: string | undefined;
    if (input.ttlSeconds !== undefined) {
      if (!Number.isFinite(input.ttlSeconds)) {
        throw new Error('Claim ttlSeconds must be a finite number.');
      }
      if (input.ttlSeconds > 0) {
        const expiry = new Date(at.getTime() + input.ttlSeconds * 1000);
        if (!Number.isFinite(expiry.getTime())) {
          throw new Error('Claim ttlSeconds exceeds valid date range.');
        }
        expiresAt = expiry.toISOString();
      }
    }
    const claim: Claim = {
      id: randomUUID(),
      target,
      agent,
      ...(input.note ? { note: input.note } : {}),
      claimedAt: at.toISOString(),
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    };
    store.claims.push(claim);
    await writeStoreToFile(filePath, store);
    return { claim, contention };
  });
}

/** A claim is active unless its lease (expiresAt) has passed. No expiry = active. */
export function isClaimActive(claim: Claim, now: Date = new Date()): boolean {
  if (!claim.expiresAt) return true;
  return new Date(claim.expiresAt).getTime() > now.getTime();
}

/** Remove expired-lease claims. Returns the claims that were pruned. */
export async function pruneClaims(rootPath: string, now: Date = new Date()): Promise<Claim[]> {
  const filePath = await claimStorePath(rootPath);
  return withClaimStoreLock(filePath, async () => {
    const store = await readStoreFromFile(filePath);
    const pruned = store.claims.filter((c) => !isClaimActive(c, now));
    if (pruned.length === 0) return [];
    store.claims = store.claims.filter((c) => isClaimActive(c, now));
    await writeStoreToFile(filePath, store);
    return pruned;
  });
}

/**
 * Release claims by id, by target (optionally scoped to an agent), or all of an
 * agent's claims. Returns the claims that were removed.
 */
export async function releaseClaim(
  rootPath: string,
  selector: { id?: string; target?: string; agent?: string },
): Promise<Claim[]> {
  const filePath = await claimStorePath(rootPath);
  return withClaimStoreLock(filePath, async () => {
    const store = await readStoreFromFile(filePath);
    const target = selector.target !== undefined ? normalizeTarget(selector.target) : undefined;
    const matches = (c: Claim): boolean => {
      if (selector.id !== undefined) return c.id === selector.id;
      if (target !== undefined)
        return c.target === target && (selector.agent === undefined || c.agent === selector.agent);
      if (selector.agent !== undefined) return c.agent === selector.agent;
      return false;
    };
    const removed = store.claims.filter(matches);
    if (removed.length === 0) return [];
    store.claims = store.claims.filter((c) => !matches(c));
    await writeStoreToFile(filePath, store);
    return removed;
  });
}
