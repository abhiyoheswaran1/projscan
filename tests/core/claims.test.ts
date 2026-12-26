import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  addClaim,
  listClaims,
  releaseClaim,
  isClaimActive,
  pruneClaims,
  findContendedClaims,
} from '../../src/core/claims.js';

const execFileAsync = promisify(execFile);

let root: string;
let sibling: string;
const cleanup: string[] = [];

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-claims-'));
  cleanup.push(root);
  await git(root, 'init', '-q', '-b', 'main');
  await git(root, 'config', 'user.email', 't@t.t');
  await git(root, 'config', 'user.name', 't');
  await fs.writeFile(path.join(root, 'README.md'), '# fixture\n');
  await git(root, 'add', '.');
  await git(root, 'commit', '-q', '-m', 'base');
  sibling = `${root}-wt`;
  cleanup.push(sibling);
  await git(root, 'worktree', 'add', '-q', '-b', 'agent-b', sibling);
});

afterEach(async () => {
  await execFileAsync('git', ['worktree', 'remove', '--force', sibling], { cwd: root }).catch(
    () => {},
  );
  await Promise.all(cleanup.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('claims', () => {
  it('records a claim and lists it back', async () => {
    const { claim, contention } = await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    expect(claim.target).toBe('src/auth.ts');
    expect(claim.agent).toBe('agent-a');
    expect(contention).toEqual([]);
    const claims = await listClaims(root);
    expect(claims.map((c) => c.target)).toContain('src/auth.ts');
  });

  it('is visible across worktrees (shared store in the git common dir)', async () => {
    await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    // A sibling worktree (a second agent) sees the same claim store.
    const fromSibling = await listClaims(sibling);
    expect(fromSibling.map((c) => c.target)).toContain('src/auth.ts');
  });

  it('flags contention when another agent claims an overlapping target', async () => {
    await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    const { contention } = await addClaim(sibling, { target: 'src/auth.ts', agent: 'agent-b' });
    expect(contention.map((c) => c.agent)).toContain('agent-a');
  });

  it('treats a directory claim as contending with a file under it', async () => {
    await addClaim(root, { target: 'src/auth', agent: 'agent-a' });
    const { contention } = await addClaim(sibling, {
      target: 'src/auth/login.ts',
      agent: 'agent-b',
    });
    expect(contention.map((c) => c.target)).toContain('src/auth');
  });

  it('does not flag the same agent re-claiming its own target', async () => {
    await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    const { contention } = await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    expect(contention).toEqual([]);
  });

  it('does not flag unrelated targets', async () => {
    await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    const { contention } = await addClaim(sibling, { target: 'src/billing.ts', agent: 'agent-b' });
    expect(contention).toEqual([]);
  });

  it('releases a claim by id', async () => {
    const { claim } = await addClaim(root, { target: 'src/auth.ts', agent: 'agent-a' });
    const released = await releaseClaim(root, { id: claim.id });
    expect(released.map((c) => c.id)).toEqual([claim.id]);
    expect(await listClaims(root)).toEqual([]);
  });

  it('releases all claims for an agent', async () => {
    await addClaim(root, { target: 'src/a.ts', agent: 'agent-a' });
    await addClaim(root, { target: 'src/b.ts', agent: 'agent-a' });
    await addClaim(root, { target: 'src/c.ts', agent: 'agent-b' });
    const released = await releaseClaim(root, { agent: 'agent-a' });
    expect(released.length).toBe(2);
    expect((await listClaims(root)).map((c) => c.agent)).toEqual(['agent-b']);
  });
});

describe('claim leases (TTL / staleness)', () => {
  const T0 = '2026-06-05T00:00:00.000Z';
  const thunk = (iso: string) => () => new Date(iso);
  const D = (iso: string) => new Date(iso);

  it('sets expiresAt when a ttl is given', async () => {
    const { claim } = await addClaim(
      root,
      { target: 'src/a.ts', agent: 'a', ttlSeconds: 600 },
      thunk(T0),
    );
    expect(claim.expiresAt).toBe('2026-06-05T00:10:00.000Z');
  });

  it('isClaimActive reflects expiry; no ttl never expires', async () => {
    const { claim } = await addClaim(
      root,
      { target: 'src/a.ts', agent: 'a', ttlSeconds: 600 },
      thunk(T0),
    );
    expect(isClaimActive(claim, D(T0))).toBe(true);
    expect(isClaimActive(claim, D('2026-06-05T00:10:01.000Z'))).toBe(false);
    const { claim: permanent } = await addClaim(
      root,
      { target: 'src/b.ts', agent: 'a' },
      thunk(T0),
    );
    expect(isClaimActive(permanent, D('2030-01-01T00:00:00.000Z'))).toBe(true);
  });

  it('an expired claim does not cause contention', async () => {
    await addClaim(root, { target: 'src/auth.ts', agent: 'a', ttlSeconds: 60 }, thunk(T0));
    // Another agent claims the same target two minutes later — the first lease has expired.
    const { contention } = await addClaim(
      sibling,
      { target: 'src/auth.ts', agent: 'b' },
      thunk('2026-06-05T00:02:00.000Z'),
    );
    expect(contention).toEqual([]);
  });

  it('prunes expired claims and keeps active ones', async () => {
    await addClaim(root, { target: 'src/old.ts', agent: 'a', ttlSeconds: 60 }, thunk(T0));
    await addClaim(root, { target: 'src/live.ts', agent: 'a', ttlSeconds: 3600 }, thunk(T0));
    await addClaim(root, { target: 'src/forever.ts', agent: 'a' }, thunk(T0));
    const pruned = await pruneClaims(root, D('2026-06-05T00:02:00.000Z'));
    expect(pruned.map((c) => c.target)).toEqual(['src/old.ts']);
    expect((await listClaims(root)).map((c) => c.target).sort()).toEqual([
      'src/forever.ts',
      'src/live.ts',
    ]);
  });

  it('findContendedClaims ignores expired leases paired with an active claim', async () => {
    const { claim: expired } = await addClaim(
      root,
      { target: 'src/auth.ts', agent: 'a', ttlSeconds: 60 },
      thunk(T0),
    );
    const { claim: active } = await addClaim(
      sibling,
      { target: 'src/auth.ts', agent: 'b' },
      thunk('2026-06-05T00:02:00.000Z'),
    );
    expect(findContendedClaims([expired, active], D('2026-06-05T00:02:00.000Z'))).toEqual([]);
    expect(findContendedClaims([expired, active], D('2026-06-05T00:00:30.000Z')).length).toBe(2);
  });

  it('rejects non-finite and out-of-range ttlSeconds cleanly', async () => {
    await expect(
      addClaim(root, { target: 'src/a.ts', agent: 'a', ttlSeconds: Number.POSITIVE_INFINITY }),
    ).rejects.toThrow(/finite number/i);
    await expect(
      addClaim(root, { target: 'src/a.ts', agent: 'a', ttlSeconds: Number.NaN }),
    ).rejects.toThrow(/finite number/i);
    await expect(
      addClaim(root, { target: 'src/a.ts', agent: 'a', ttlSeconds: 1e15 }),
    ).rejects.toThrow(/valid date range/i);
  });
});

describe('claim concurrency and lock recovery', () => {
  async function claimsFilePath(cwd: string): Promise<string> {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--git-common-dir'], { cwd });
    return path.join(path.resolve(cwd, stdout.trim()), 'projscan', 'claims.json');
  }

  it('retains all concurrent claims across root and sibling worktrees and surfaces contention', async () => {
    const results = await Promise.all([
      addClaim(root, { target: 'src/shared.ts', agent: 'agent-1' }),
      addClaim(sibling, { target: 'src/shared.ts', agent: 'agent-2' }),
      addClaim(root, { target: 'src/shared.ts', agent: 'agent-3' }),
      addClaim(sibling, { target: 'src/shared.ts', agent: 'agent-4' }),
    ]);

    const stored = await listClaims(root);
    expect(stored).toHaveLength(4);
    expect(new Set(stored.map((c) => c.agent))).toEqual(
      new Set(['agent-1', 'agent-2', 'agent-3', 'agent-4']),
    );
    // Only the first writer sees zero contention; all subsequent writers see prior claims.
    const contendedCounts = results.map((r) => r.contention.length).sort((a, b) => a - b);
    expect(contendedCounts).toEqual([0, 1, 2, 3]);
  });

  it('recovers from an expired pre-existing lockfile', async () => {
    const file = await claimsFilePath(root);
    const lockPath = `${file}.lock`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      lockPath,
      JSON.stringify({ pid: process.pid, createdAt: Date.now() - 60_000, token: 'stale-marker' }),
    );
    const oldTime = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, oldTime, oldTime);

    const { claim } = await addClaim(root, { target: 'src/recovered.ts', agent: 'agent-a' });
    expect(claim.target).toBe('src/recovered.ts');
    expect((await listClaims(root)).map((c) => c.id)).toEqual([claim.id]);
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it('recovers from a lockfile left by a dead PID even when mtime is fresh', async () => {
    const file = await claimsFilePath(root);
    const lockPath = `${file}.lock`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    // PID 999999 is not a running process in test environments.
    await fs.writeFile(
      lockPath,
      JSON.stringify({ pid: 999999, createdAt: Date.now(), token: 'dead-pid-marker' }),
    );

    const { claim } = await addClaim(sibling, { target: 'src/dead-lock.ts', agent: 'agent-b' });
    expect(claim.target).toBe('src/dead-lock.ts');
    await expect(fs.access(lockPath)).rejects.toThrow();
  });
});

describe('claim store validation and corruption handling', () => {
  async function writeRawStore(content: string): Promise<string> {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--git-common-dir'], { cwd: root });
    const file = path.join(path.resolve(root, stdout.trim()), 'projscan', 'claims.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, 'utf-8');
    return file;
  }

  it('throws on corrupt JSON without clobbering claims.json', async () => {
    const raw = '{not-valid-json';
    const file = await writeRawStore(raw);
    await expect(listClaims(root)).rejects.toThrow(/Corrupt claims store/);
    await expect(addClaim(root, { target: 'src/a.ts', agent: 'a' })).rejects.toThrow(
      /Corrupt claims store/,
    );
    expect(await fs.readFile(file, 'utf-8')).toBe(raw);
  });

  it('throws on null JSON without clobbering claims.json', async () => {
    const raw = 'null\n';
    const file = await writeRawStore(raw);
    await expect(listClaims(root)).rejects.toThrow(/expected a JSON object/);
    await expect(pruneClaims(root)).rejects.toThrow(/expected a JSON object/);
    expect(await fs.readFile(file, 'utf-8')).toBe(raw);
  });

  it('throws on unsupported schemaVersion without clobbering claims.json', async () => {
    const raw = JSON.stringify({ schemaVersion: 2, claims: [] });
    const file = await writeRawStore(raw);
    await expect(listClaims(root)).rejects.toThrow(/Unsupported claims store schemaVersion/);
    await expect(releaseClaim(root, { agent: 'a' })).rejects.toThrow(
      /Unsupported claims store schemaVersion/,
    );
    expect(await fs.readFile(file, 'utf-8')).toBe(raw);
  });

  it('throws on malformed expiresAt or empty required fields without clobbering claims.json', async () => {
    const badExpiry = JSON.stringify({
      schemaVersion: 1,
      claims: [
        {
          id: 'c1',
          target: 'src/a.ts',
          agent: 'a',
          claimedAt: '2026-06-05T00:00:00.000Z',
          expiresAt: 'not-a-date',
        },
      ],
    });
    const file = await writeRawStore(badExpiry);
    await expect(listClaims(root)).rejects.toThrow(/invalid claim entry/);
    expect(await fs.readFile(file, 'utf-8')).toBe(badExpiry);

    const emptyAgent = JSON.stringify({
      schemaVersion: 1,
      claims: [
        {
          id: 'c1',
          target: 'src/a.ts',
          agent: '   ',
          claimedAt: '2026-06-05T00:00:00.000Z',
        },
      ],
    });
    await fs.writeFile(file, emptyAgent, 'utf-8');
    await expect(listClaims(root)).rejects.toThrow(/invalid claim entry/);
    expect(await fs.readFile(file, 'utf-8')).toBe(emptyAgent);
  });
});
