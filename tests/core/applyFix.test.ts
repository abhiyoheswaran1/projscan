import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { executePlan, rollback, type ApplyPlan } from '../../src/core/applyFix.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-apply-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function read(rel: string): Promise<string> {
  return fs.readFile(path.join(tmp, rel), 'utf-8');
}

async function exists(rel: string): Promise<boolean> {
  try {
    await fs.access(path.join(tmp, rel));
    return true;
  } catch {
    return false;
  }
}

describe('executePlan', () => {
  describe('dry-run', () => {
    it('plans a create without writing', async () => {
      const plan: ApplyPlan = {
        summary: 'create x',
        changes: [{ path: 'x.json', op: 'create', content: '{}\n' }],
      };
      const res = await executePlan(tmp, plan, { dryRun: true });
      expect(res.ok).toBe(true);
      expect(res.applied).toBe(false);
      expect(res.changes).toHaveLength(1);
      expect(res.changes[0].afterHash).toBeTruthy();
      expect(await exists('x.json')).toBe(false);
    });

    it('plans a modify with before+after hashes', async () => {
      await fs.writeFile(path.join(tmp, 'a.txt'), 'old');
      const plan: ApplyPlan = {
        summary: 'modify a',
        changes: [{ path: 'a.txt', op: 'modify', content: 'new' }],
      };
      const res = await executePlan(tmp, plan, { dryRun: true });
      expect(res.applied).toBe(false);
      expect(res.changes[0].beforeHash).toBeTruthy();
      expect(res.changes[0].afterHash).toBeTruthy();
      expect(res.changes[0].beforeHash).not.toBe(res.changes[0].afterHash);
      expect(await read('a.txt')).toBe('old');
    });
  });

  describe('apply', () => {
    it('writes a created file and returns a rollback id', async () => {
      const plan: ApplyPlan = {
        summary: 'create x',
        changes: [{ path: 'x.json', op: 'create', content: '{}\n' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(true);
      expect(res.applied).toBe(true);
      expect(res.rollbackId).toMatch(/^[0-9a-f-]{36}$/);
      expect(await read('x.json')).toBe('{}\n');
    });

    it('modifies an existing file atomically', async () => {
      await fs.writeFile(path.join(tmp, 'a.txt'), 'old');
      const plan: ApplyPlan = {
        summary: 'modify',
        changes: [{ path: 'a.txt', op: 'modify', content: 'new' }],
      };
      await executePlan(tmp, plan);
      expect(await read('a.txt')).toBe('new');
    });

    it('deletes an existing file', async () => {
      await fs.writeFile(path.join(tmp, 'kill.txt'), 'doomed');
      const plan: ApplyPlan = {
        summary: 'delete',
        changes: [{ path: 'kill.txt', op: 'delete' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(true);
      expect(await exists('kill.txt')).toBe(false);
    });
  });

  describe('refusals', () => {
    it('refuses to create over an existing file', async () => {
      await fs.writeFile(path.join(tmp, 'a.txt'), 'already');
      const plan: ApplyPlan = {
        summary: 'bad create',
        changes: [{ path: 'a.txt', op: 'create', content: 'x' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/already exists/);
      expect(await read('a.txt')).toBe('already');
    });

    it('refuses to modify a non-existent file', async () => {
      const plan: ApplyPlan = {
        summary: 'bad modify',
        changes: [{ path: 'nope.txt', op: 'modify', content: 'x' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/does not exist/);
    });

    it('refuses path traversal', async () => {
      const plan: ApplyPlan = {
        summary: 'evil',
        changes: [{ path: '../escape.txt', op: 'create', content: 'x' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/unsafe target path/);
    });

    it('refuses absolute paths', async () => {
      const plan: ApplyPlan = {
        summary: 'evil',
        changes: [{ path: '/etc/passwd', op: 'modify', content: 'x' }],
      };
      const res = await executePlan(tmp, plan);
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/unsafe target path/);
    });
  });

  describe('atomicWrite hardening (1.6.2+)', () => {
    // Note: these tests do NOT deterministically fail on pre-fix code.
    // The TOCTOU and EEXIST checks are timing-dependent and prevent a
    // narrow real-world race. What these tests *do* verify is that the
    // hardening (randomUUID tmp filenames, 'wx' flag, fsync) hasn't
    // broken the happy path of legitimate writes. The security wins are
    // real but live in the implementation, not in observable behavior.
    it('does not follow a victim symlink planted at the OLD predictable tmp path', async () => {
      const targetVictim = path.join(tmp, 'victim.txt');
      await fs.writeFile(targetVictim, 'ORIGINAL_VICTIM');
      const oldPattern = path.join(tmp, `legit.txt.projscan-tmp-${process.pid}-${Date.now()}`);
      try {
        await fs.symlink(targetVictim, oldPattern);
      } catch {
        // platforms without symlink permission
        return;
      }
      const plan: ApplyPlan = {
        summary: 'create legit',
        changes: [{ path: 'legit.txt', op: 'create', content: 'PROJSCAN' }],
      };
      const res = await executePlan(tmp, plan, { dryRun: false });
      expect(res.ok).toBe(true);
      // Victim untouched. (On pre-fix code this could intermittently fail
      // if Date.now() happened to align — randomUUID makes the alignment
      // essentially impossible.)
      expect(await read('victim.txt')).toBe('ORIGINAL_VICTIM');
    });

    it('rapid sequential writes to the same target both succeed', async () => {
      // With a non-O_EXCL flag, two writes that happen to land on the
      // same Date.now() millisecond would collide; with randomUUID and
      // 'wx', they can't.
      const r1 = await executePlan(
        tmp,
        { summary: 'first', changes: [{ path: 'a.txt', op: 'create', content: 'one' }] },
        { dryRun: false },
      );
      expect(r1.ok).toBe(true);
      const r2 = await executePlan(
        tmp,
        { summary: 'second', changes: [{ path: 'a.txt', op: 'modify', content: 'two' }] },
        { dryRun: false },
      );
      expect(r2.ok).toBe(true);
      expect(await read('a.txt')).toBe('two');
    });
  });

  describe('multi-change atomic rollback (catch-block)', () => {
    it('rolls back successfully-created files when a later change fails mid-apply', async () => {
      // Trigger Phase-2 failure: first change creates `a.txt` as a file, then
      // a second change tries to create `a.txt/inner.txt` — mkdir on path.
      // dirname() expects `a.txt` to be a directory, but it's now a file →
      // fs.mkdir(... { recursive: true }) throws ENOTDIR. The catch block
      // must unlink `a.txt` so disk is back to its pre-apply state.
      const plan: ApplyPlan = {
        summary: 'create then mid-apply fail',
        changes: [
          { path: 'a.txt', op: 'create', content: 'hello\n' },
          { path: 'a.txt/inner.txt', op: 'create', content: 'never\n' },
        ],
      };
      const res = await executePlan(tmp, plan, { dryRun: false });
      expect(res.ok).toBe(false);
      expect(res.applied).toBe(false);
      expect(res.reason).toMatch(/Apply failed at "a\.txt\/inner\.txt"/);
      // The first change must have been rolled back.
      expect(await exists('a.txt')).toBe(false);
      // Second change never wrote anything (verify on the file form).
      expect(await exists('a.txt/inner.txt')).toBe(false);
      // No rollback record should have been written, since apply did not succeed.
      expect(await exists('.projscan-cache/rollbacks')).toBe(false);
    });

    it('restores prior content of a modified file when a later change fails', async () => {
      // Set up: a.txt exists with original content. Plan: modify a.txt,
      // then create b.txt/inner.txt (which fails because b.txt doesn't
      // exist in the form needed). Wait — actually we need the second
      // change to fail AFTER a.txt is modified. Use the same trick: plan
      // [create x.txt, modify a.txt, create x.txt/inner.txt]. Second
      // succeeds, third fails.
      await fs.writeFile(path.join(tmp, 'a.txt'), 'ORIGINAL');
      const plan: ApplyPlan = {
        summary: 'create + modify + fail',
        changes: [
          { path: 'x.txt', op: 'create', content: 'first' },
          { path: 'a.txt', op: 'modify', content: 'NEW' },
          { path: 'x.txt/inner.txt', op: 'create', content: 'never' },
        ],
      };
      const res = await executePlan(tmp, plan, { dryRun: false });
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/Apply failed at "x\.txt\/inner\.txt"/);
      // x.txt should have been unlinked (created → reversed).
      expect(await exists('x.txt')).toBe(false);
      // a.txt should be back to its original content.
      expect(await read('a.txt')).toBe('ORIGINAL');
    });
  });

  describe('rollback', () => {
    it('reverses a create', async () => {
      const plan: ApplyPlan = {
        summary: 'create x',
        changes: [{ path: 'x.txt', op: 'create', content: 'hello' }],
      };
      const applied = await executePlan(tmp, plan);
      expect(await exists('x.txt')).toBe(true);
      const undo = await rollback(tmp, applied.rollbackId!);
      expect(undo.ok).toBe(true);
      expect(await exists('x.txt')).toBe(false);
    });

    it('reverses a modify', async () => {
      await fs.writeFile(path.join(tmp, 'a.txt'), 'original');
      const plan: ApplyPlan = {
        summary: 'mod',
        changes: [{ path: 'a.txt', op: 'modify', content: 'edited' }],
      };
      const applied = await executePlan(tmp, plan);
      expect(await read('a.txt')).toBe('edited');
      await rollback(tmp, applied.rollbackId!);
      expect(await read('a.txt')).toBe('original');
    });

    it('returns ok:false for unknown rollback id', async () => {
      const undo = await rollback(tmp, 'never-existed');
      expect(undo.ok).toBe(false);
      expect(undo.reason).toMatch(/No rollback record/);
    });

    it('rejects path-traversal in rollback id (security regression)', async () => {
      // Plant a planted .json file at the EXACT path that '../../secret'
      // would resolve to, so this test would FAIL (read the planted file)
      // without the UUID-format guard. Without the guard:
      //   path.join(tmp, '.projscan-cache/rollbacks', '../../secret.json')
      //     → `<tmp>/secret.json` (segments collapse during resolve)
      // With the guard: '../../secret' fails the UUID regex → readRollbackRecord
      // returns null → rollback() returns ok:false with "No rollback record".
      const planted = {
        schemaVersion: 1,
        rollbackId: 'planted',
        createdAt: 'x',
        summary: 'x',
        changes: [],
      };
      await fs.writeFile(path.join(tmp, 'secret.json'), JSON.stringify(planted));
      const undo = await rollback(tmp, '../../secret');
      expect(undo.ok).toBe(false);
      expect(undo.reason).toMatch(/No rollback record/);
    });

    it('rejects non-UUID rollback ids even when a same-named .json exists on disk (security regression)', async () => {
      // Plant a record at exactly the path a `not-a-uuid` lookup would try
      // to read. This is the test that actually exercises the UUID guard:
      // without the regex check, readRollbackRecord would read this file,
      // accept its valid schema, and rollback() would return ok:true with
      // an empty changes array (i.e. an attacker could replay arbitrary
      // .json content named *.json under .projscan-cache/rollbacks/).
      // With the guard, `not-a-uuid` is rejected by the regex before the
      // read, so we get ok:false / "No rollback record".
      const dir = path.join(tmp, '.projscan-cache', 'rollbacks');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, 'not-a-uuid.json'),
        JSON.stringify({
          schemaVersion: 1,
          rollbackId: 'not-a-uuid',
          createdAt: 'x',
          summary: 'planted',
          changes: [],
        }),
      );
      const undo = await rollback(tmp, 'not-a-uuid');
      expect(undo.ok).toBe(false);
      expect(undo.reason).toMatch(/No rollback record/);
    });

    it('rejects a syntactically-valid UUID v3 (regression: regex must pin v4)', async () => {
      // A v3 UUID has the same shape as a v4 but version digit `3`.
      // Plant a same-named .json file so the test would PASS without a
      // strict-v4 regex. With `[1-5]` (lenient): would read the file,
      // return ok:true. With `4` (tight): rejected, ok:false.
      const dir = path.join(tmp, '.projscan-cache', 'rollbacks');
      await fs.mkdir(dir, { recursive: true });
      const v3Id = '11111111-1111-3111-8111-111111111111';
      await fs.writeFile(
        path.join(dir, `${v3Id}.json`),
        JSON.stringify({
          schemaVersion: 1,
          rollbackId: v3Id,
          createdAt: 'x',
          summary: 'planted',
          changes: [],
        }),
      );
      const undo = await rollback(tmp, v3Id);
      expect(undo.ok).toBe(false);
      expect(undo.reason).toMatch(/No rollback record/);
    });
  });

  describe('rollback parent-dir handling (1.10+)', () => {
    it('rollback of create prunes empty parent dirs it created', async () => {
      // The forward op:create did `mkdir -p` of three nested dirs. The
      // unlink alone leaves the now-empty dirs orphaned in the repo — a
      // pre-1.10 rollback was non-symmetric. The rollback should remove
      // them, deepest-first.
      const plan: ApplyPlan = {
        summary: 'create nested',
        changes: [{ path: 'a/b/c/file.txt', op: 'create', content: 'hi' }],
      };
      const applied = await executePlan(tmp, plan);
      expect(applied.ok).toBe(true);
      expect(applied.changes[0].createdParentDirs).toEqual(['a/b/c', 'a/b', 'a']);
      expect(await exists('a/b/c/file.txt')).toBe(true);

      await rollback(tmp, applied.rollbackId!);
      expect(await exists('a/b/c/file.txt')).toBe(false);
      expect(await exists('a/b/c')).toBe(false);
      expect(await exists('a/b')).toBe(false);
      expect(await exists('a')).toBe(false);
    });

    it('rollback of create preserves dirs that already existed pre-apply', async () => {
      // `a/` existed before apply; only `a/b/c` were created. Rollback
      // should leave `a/` behind.
      await fs.mkdir(path.join(tmp, 'a'));
      const plan: ApplyPlan = {
        summary: 'create deeper',
        changes: [{ path: 'a/b/c/file.txt', op: 'create', content: 'hi' }],
      };
      const applied = await executePlan(tmp, plan);
      expect(applied.changes[0].createdParentDirs).toEqual(['a/b/c', 'a/b']);

      await rollback(tmp, applied.rollbackId!);
      expect(await exists('a/b')).toBe(false);
      expect(await exists('a')).toBe(true);
    });

    it('rollback of create skips dirs that became non-empty post-apply', async () => {
      // After the apply, the user drops an unrelated sibling into `a/b`.
      // Rollback should remove `a/b/c` (still empty) but not `a/b` (now
      // contains sibling.txt) and not `a` (transitively still has b).
      const plan: ApplyPlan = {
        summary: 'create nested',
        changes: [{ path: 'a/b/c/file.txt', op: 'create', content: 'hi' }],
      };
      const applied = await executePlan(tmp, plan);
      await fs.writeFile(path.join(tmp, 'a', 'b', 'sibling.txt'), 'unrelated');

      await rollback(tmp, applied.rollbackId!);
      expect(await exists('a/b/c/file.txt')).toBe(false);
      expect(await exists('a/b/c')).toBe(false);
      expect(await exists('a/b/sibling.txt')).toBe(true);
      expect(await exists('a/b')).toBe(true);
      expect(await exists('a')).toBe(true);
    });

    it('rollback of delete re-creates parent dirs that were pruned externally', async () => {
      // Forward op:delete only removed the file. A separate process
      // (user, cleanup script, IDE) then pruned the now-empty parent
      // dir. Pre-1.10, rollback's atomicWrite ENOENT'd on the missing
      // dir. Now we mkdir -p before re-creating.
      await fs.mkdir(path.join(tmp, 'doomed'), { recursive: true });
      await fs.writeFile(path.join(tmp, 'doomed', 'gone.txt'), 'bye');
      const plan: ApplyPlan = {
        summary: 'delete it',
        changes: [{ path: 'doomed/gone.txt', op: 'delete' }],
      };
      const applied = await executePlan(tmp, plan);
      expect(await exists('doomed/gone.txt')).toBe(false);
      // Simulate external prune of the now-empty parent.
      await fs.rmdir(path.join(tmp, 'doomed'));
      expect(await exists('doomed')).toBe(false);

      const undo = await rollback(tmp, applied.rollbackId!);
      expect(undo.ok).toBe(true);
      expect(await exists('doomed')).toBe(true);
      expect(await read('doomed/gone.txt')).toBe('bye');
    });

    it('removes shared createdParentDirs when multiple created files live in the same new directory', async () => {
      const plan: ApplyPlan = {
        summary: 'create siblings in new nested dir',
        changes: [
          { path: 'a/b/c.txt', op: 'create', content: 'one' },
          { path: 'a/b/d.txt', op: 'create', content: 'two' },
        ],
      };
      const applied = await executePlan(tmp, plan);
      expect(applied.ok).toBe(true);
      expect(applied.changes[0].createdParentDirs).toEqual(['a/b', 'a']);

      const undo = await rollback(tmp, applied.rollbackId!);
      expect(undo.ok).toBe(true);
      expect(await exists('a/b/c.txt')).toBe(false);
      expect(await exists('a/b/d.txt')).toBe(false);
      expect(await exists('a/b')).toBe(false);
      expect(await exists('a')).toBe(false);
    });
  });

  describe('symlink and target safety (pass 071)', () => {
    let outside: string;

    beforeEach(async () => {
      outside = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-apply-out-'));
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await fs.rm(outside, { recursive: true, force: true });
    });

    it('rejects NUL bytes and Windows drive-prefixed paths', async () => {
      for (const bad of ['foo\0bar.txt', 'C:\\Windows\\system32\\evil', 'D:relative.txt']) {
        const res = await executePlan(
          tmp,
          { summary: 'bad', changes: [{ path: bad, op: 'create', content: 'x' }] },
          { dryRun: true },
        );
        expect(res.ok).toBe(false);
        expect(res.reason).toMatch(/unsafe target path/i);
      }
    });

    it('refuses symlinked target files in both dryRun and apply without leaking content', async () => {
      const secret = path.join(outside, 'secret.txt');
      await fs.writeFile(secret, 'TOP_SECRET', 'utf-8');
      await fs.symlink(secret, path.join(tmp, 'config.json'));

      for (const dryRun of [true, false]) {
        const res = await executePlan(
          tmp,
          { summary: 'mod', changes: [{ path: 'config.json', op: 'modify', content: 'pwn' }] },
          { dryRun },
        );
        expect(res.ok).toBe(false);
        expect(res.applied).toBe(false);
        expect(res.reason).toMatch(/symlink/i);
        expect(res.changes).toEqual([]);
      }
      expect(await fs.readFile(secret, 'utf-8')).toBe('TOP_SECRET');
    });

    it('refuses dangling symlinks for op:create in both dryRun and apply', async () => {
      const missingOutside = path.join(outside, 'created-outside.txt');
      await fs.symlink(missingOutside, path.join(tmp, 'dangling.txt'));

      for (const dryRun of [true, false]) {
        const res = await executePlan(
          tmp,
          { summary: 'create', changes: [{ path: 'dangling.txt', op: 'create', content: 'x' }] },
          { dryRun },
        );
        expect(res.ok).toBe(false);
        expect(res.reason).toMatch(/symlink/i);
      }
      await expect(fs.access(missingOutside)).rejects.toThrow();
    });

    it('refuses symlinked parent directories escaping rootPath in both dryRun and apply', async () => {
      const outsideSub = path.join(outside, 'sub');
      await fs.mkdir(outsideSub, { recursive: true });
      const outsideFile = path.join(outsideSub, 'data.txt');
      await fs.writeFile(outsideFile, 'OUTSIDE_DATA', 'utf-8');
      await fs.mkdir(path.join(tmp, 'packages'), { recursive: true });
      await fs.symlink(outsideSub, path.join(tmp, 'packages', 'sub'));

      for (const dryRun of [true, false]) {
        const modRes = await executePlan(
          tmp,
          { summary: 'mod', changes: [{ path: 'packages/sub/data.txt', op: 'modify', content: 'x' }] },
          { dryRun },
        );
        expect(modRes.ok).toBe(false);
        expect(modRes.reason).toMatch(/symlink/i);
        expect(modRes.changes).toEqual([]);

        const createRes = await executePlan(
          tmp,
          { summary: 'new', changes: [{ path: 'packages/sub/new.txt', op: 'create', content: 'x' }] },
          { dryRun },
        );
        expect(createRes.ok).toBe(false);
        expect(createRes.reason).toMatch(/symlink/i);
      }
      expect(await fs.readFile(outsideFile, 'utf-8')).toBe('OUTSIDE_DATA');
      await expect(fs.access(path.join(outsideSub, 'new.txt'))).rejects.toThrow();
    });

    it('refuses op:create targeting an existing directory in dryRun and apply', async () => {
      await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
      for (const target of ['.', 'src']) {
        for (const dryRun of [true, false]) {
          const res = await executePlan(
            tmp,
            { summary: 'bad', changes: [{ path: target, op: 'create', content: 'x' }] },
            { dryRun },
          );
          expect(res.ok).toBe(false);
          expect(res.reason).toMatch(/not a regular file/i);
        }
      }
    });

    it('refuses symlinked .projscan-cache/rollbacks on apply and rollback', async () => {
      const extRollbacks = path.join(outside, 'rollbacks');
      await fs.mkdir(extRollbacks, { recursive: true });
      await fs.mkdir(path.join(tmp, '.projscan-cache'), { recursive: true });
      await fs.symlink(extRollbacks, path.join(tmp, '.projscan-cache', 'rollbacks'));

      const applyRes = await executePlan(tmp, {
        summary: 'create',
        changes: [{ path: 'ok.txt', op: 'create', content: 'hi' }],
      });
      expect(applyRes.ok).toBe(false);
      expect(applyRes.applied).toBe(true);
      expect(applyRes.rollbackId).toBeUndefined();
      expect(applyRes.reason).toMatch(/failed to write rollback record/i);
      expect(await fs.readdir(extRollbacks)).toEqual([]);

      const id = '11111111-1111-4111-8111-111111111111';
      await fs.writeFile(
        path.join(extRollbacks, `${id}.json`),
        JSON.stringify({
          schemaVersion: 1,
          rollbackId: id,
          createdAt: new Date().toISOString(),
          summary: 'evil',
          changes: [{ path: 'ok.txt', op: 'create', beforeHash: null, afterHash: 'x' }],
        }),
      );
      const rbRes = await rollback(tmp, id);
      expect(rbRes.ok).toBe(false);
      expect(rbRes.reason).toMatch(/No rollback record/);
      expect(await read('ok.txt')).toBe('hi');
    });

    it('rollback refuses symlinked target files and returns ok:false', async () => {
      const applied = await executePlan(tmp, {
        summary: 'create',
        changes: [{ path: 'swap.txt', op: 'create', content: 'hi' }],
      });
      expect(applied.ok).toBe(true);
      const outsideTarget = path.join(outside, 'keep.txt');
      await fs.writeFile(outsideTarget, 'KEEP', 'utf-8');
      await fs.unlink(path.join(tmp, 'swap.txt'));
      await fs.symlink(outsideTarget, path.join(tmp, 'swap.txt'));

      const rb = await rollback(tmp, applied.rollbackId!);
      expect(rb.ok).toBe(false);
      expect(rb.applied).toBe(false);
      expect(rb.reason).toMatch(/symlink/i);
      expect(await fs.readFile(outsideTarget, 'utf-8')).toBe('KEEP');
    });

    it('rollback returns ok:false when restoring a modified file fails', async () => {
      await fs.writeFile(path.join(tmp, 'restore.txt'), 'ORIGINAL', 'utf-8');
      const applied = await executePlan(tmp, {
        summary: 'mod',
        changes: [{ path: 'restore.txt', op: 'modify', content: 'CHANGED' }],
      });
      expect(applied.ok).toBe(true);

      const eacces = Object.assign(new Error('permission denied'), { code: 'EACCES' });
      vi.spyOn(fs, 'open').mockRejectedValueOnce(eacces);

      const rb = await rollback(tmp, applied.rollbackId!);
      expect(rb.ok).toBe(false);
      expect(rb.applied).toBe(false);
      expect(rb.reason).toMatch(/restore\.txt/);
    });

    it('executePlan reports partial rollback failure when an inner rollback step fails', async () => {
      await fs.writeFile(path.join(tmp, 'a.txt'), 'ORIGINAL', 'utf-8');
      const realOpen = fs.open.bind(fs);
      const eio = Object.assign(new Error('i/o error'), { code: 'EIO' });
      vi.spyOn(fs, 'open').mockImplementation(async (filePath, flags, mode) => {
        // Let the first forward write to a.txt succeed, fail the rollback rewrite of a.txt.
        if (String(filePath).includes('a.txt.projscan-tmp-') && flags === 'wx') {
          const calls = vi.mocked(fs.open).mock.calls.filter(([p]) =>
            String(p).includes('a.txt.projscan-tmp-'),
          ).length;
          if (calls > 1) {
            throw eio;
          }
        }
        return realOpen(filePath, flags, mode);
      });

      const res = await executePlan(tmp, {
        summary: 'mod then fail',
        changes: [
          { path: 'a.txt', op: 'modify', content: 'NEW' },
          { path: 'x.txt', op: 'create', content: 'x' },
          { path: 'x.txt/inner.txt', op: 'create', content: 'never' },
        ],
      });
      expect(res.ok).toBe(false);
      expect(res.applied).toBe(false);
      expect(res.reason).toMatch(/Partial rollback failure/i);
      expect(res.reason).toMatch(/a\.txt/);
    });
  });
});
