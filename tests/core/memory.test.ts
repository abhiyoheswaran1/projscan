import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  loadMemory,
  saveMemory,
  recordRun,
  findStableRules,
  forgetRule,
  recordHotspots,
  findAcceptedHotspots,
  forgetHotspot,
  computeRuleConfidence,
  computeSeverityDrift,
  computeRuleConfidenceScore,
  MEMORY_SCHEMA_VERSION,
  STABLE_RULE_RUN_COUNT,
  STABLE_RULE_DAYS,
  HOT_RUN_COUNT,
  HOT_DAYS,
} from '../../src/core/memory.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-memory-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('loadMemory', () => {
  it('returns a fresh empty memory when none exists', async () => {
    const m = await loadMemory(tmp);
    expect(m.schemaVersion).toBe(MEMORY_SCHEMA_VERSION);
    expect(m.totalRuns).toBe(0);
    expect(m.rules).toEqual({});
  });

  it('returns fresh memory on corrupt JSON', async () => {
    await fs.mkdir(path.join(tmp, '.projscan-memory'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.projscan-memory', 'memory.json'), '{not json', 'utf-8');
    const m = await loadMemory(tmp);
    expect(m.totalRuns).toBe(0);
  });

  it('returns fresh memory on unknown schema version', async () => {
    await fs.mkdir(path.join(tmp, '.projscan-memory'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, '.projscan-memory', 'memory.json'),
      JSON.stringify({
        schemaVersion: 999,
        lastUpdatedAt: new Date().toISOString(),
        rules: {
          foo: {
            ruleId: 'foo',
            firstSeenAt: '',
            lastSeenAt: '',
            runCount: 1,
            fixedCount: 0,
            suppressedInConfig: false,
          },
        },
        totalRuns: 5,
      }),
    );
    const m = await loadMemory(tmp);
    expect(m.totalRuns).toBe(0);
    expect(m.rules).toEqual({});
  });

  it('returns fresh memory when rules is null or an array', async () => {
    await fs.mkdir(path.join(tmp, '.projscan-memory'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, '.projscan-memory', 'memory.json'),
      JSON.stringify({
        schemaVersion: MEMORY_SCHEMA_VERSION,
        lastUpdatedAt: new Date().toISOString(),
        rules: null,
        totalRuns: 3,
      }),
    );
    const m = await loadMemory(tmp);
    expect(m.totalRuns).toBe(0);
    expect(m.rules).toEqual({});
  });

  it('returns fresh memory when totalRuns is non-finite or nested rules/hotspots entries are corrupt', async () => {
    const dir = path.join(tmp, '.projscan-memory');
    await fs.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, 'memory.json');
    const now = new Date().toISOString();

    const validRule = {
      ruleId: 'foo',
      firstSeenAt: now,
      lastSeenAt: now,
      runCount: 1,
      fixedCount: 0,
      suppressedInConfig: false,
    };

    for (const rawPayload of [
      JSON.stringify({
        schemaVersion: MEMORY_SCHEMA_VERSION,
        lastUpdatedAt: now,
        rules: { foo: null },
        hotspots: { 'a.ts': null },
        totalRuns: 3,
      }),
      JSON.stringify({
        schemaVersion: MEMORY_SCHEMA_VERSION,
        lastUpdatedAt: now,
        rules: { foo: { ...validRule, runCount: '1' } },
        totalRuns: 1,
      }),
      JSON.stringify({
        schemaVersion: MEMORY_SCHEMA_VERSION,
        lastUpdatedAt: now,
        rules: {},
        hotspots: { 'a.ts': null },
        totalRuns: 1,
      }),
      JSON.stringify({
        schemaVersion: MEMORY_SCHEMA_VERSION,
        lastUpdatedAt: now,
        rules: {},
        totalRuns: 'bad',
      }),
      `{"schemaVersion":${MEMORY_SCHEMA_VERSION},"lastUpdatedAt":"${now}","rules":{"__proto__":${JSON.stringify(validRule)}},"totalRuns":1}`,
    ]) {
      await fs.writeFile(filePath, rawPayload, 'utf-8');
      const m = await loadMemory(tmp);
      expect(m.totalRuns).toBe(0);
      expect(m.rules).toEqual({});
      expect(m.hotspots).toEqual({});
    }
  });
});

describe('recordRun', () => {
  it('inserts new rule observations on first run', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['unused-dependency-foo', 'cycle-detected-1']);
    expect(m.totalRuns).toBe(1);
    expect(m.rules['unused-dependency-foo'].runCount).toBe(1);
    expect(m.rules['unused-dependency-foo'].fixedCount).toBe(0);
    expect(m.rules['cycle-detected-1'].runCount).toBe(1);
  });

  it('increments runCount on repeat sightings', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['unused-dependency-foo']);
    recordRun(m, ['unused-dependency-foo']);
    recordRun(m, ['unused-dependency-foo']);
    expect(m.rules['unused-dependency-foo'].runCount).toBe(3);
    expect(m.totalRuns).toBe(3);
  });

  it('marks rules as suppressed when listed in suppressedIds', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['rule-a'], ['rule-a']);
    expect(m.rules['rule-a'].suppressedInConfig).toBe(true);
  });

  it('records suppression for a rule even if it did not fire this run', async () => {
    const m = await loadMemory(tmp);
    // First run: rule-a fires.
    recordRun(m, ['rule-a']);
    // Second run: user suppressed rule-a; it no longer surfaces.
    recordRun(m, [], ['rule-a']);
    expect(m.rules['rule-a'].suppressedInConfig).toBe(true);
  });
});

describe('findStableRules', () => {
  it('surfaces rules that pass the run-count + age threshold without being fixed', async () => {
    const m = await loadMemory(tmp);
    // Simulate `STABLE_RULE_RUN_COUNT` runs over enough time:
    const longAgo = new Date(
      Date.now() - (STABLE_RULE_DAYS + 1) * 24 * 60 * 60 * 1000,
    ).toISOString();
    m.rules['stable-rule'] = {
      ruleId: 'stable-rule',
      firstSeenAt: longAgo,
      lastSeenAt: new Date().toISOString(),
      runCount: STABLE_RULE_RUN_COUNT,
      fixedCount: 0,
      suppressedInConfig: false,
    };
    m.rules['recent-rule'] = {
      ruleId: 'recent-rule',
      firstSeenAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      runCount: STABLE_RULE_RUN_COUNT,
      fixedCount: 0,
      suppressedInConfig: false,
    };
    const stable = findStableRules(m);
    expect(stable.map((r) => r.ruleId)).toEqual(['stable-rule']);
  });

  it('excludes rules already suppressed in config', async () => {
    const m = await loadMemory(tmp);
    const longAgo = new Date(
      Date.now() - (STABLE_RULE_DAYS + 1) * 24 * 60 * 60 * 1000,
    ).toISOString();
    m.rules['x'] = {
      ruleId: 'x',
      firstSeenAt: longAgo,
      lastSeenAt: new Date().toISOString(),
      runCount: STABLE_RULE_RUN_COUNT,
      fixedCount: 0,
      suppressedInConfig: true,
    };
    expect(findStableRules(m)).toEqual([]);
  });

  it('excludes rules with any fix history', async () => {
    const m = await loadMemory(tmp);
    const longAgo = new Date(
      Date.now() - (STABLE_RULE_DAYS + 1) * 24 * 60 * 60 * 1000,
    ).toISOString();
    m.rules['x'] = {
      ruleId: 'x',
      firstSeenAt: longAgo,
      lastSeenAt: new Date().toISOString(),
      runCount: STABLE_RULE_RUN_COUNT,
      fixedCount: 1,
      suppressedInConfig: false,
    };
    expect(findStableRules(m)).toEqual([]);
  });
});

describe('saveMemory + load round-trip', () => {
  it('round-trips rules and totalRuns', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['rule-a', 'rule-b']);
    recordRun(m, ['rule-a']);
    await saveMemory(tmp, m);
    const reloaded = await loadMemory(tmp);
    expect(reloaded.totalRuns).toBe(2);
    expect(reloaded.rules['rule-a'].runCount).toBe(2);
    expect(reloaded.rules['rule-b'].runCount).toBe(1);
  });

  it('writes a local .gitignore so project memory is not committed', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['rule-a']);
    await saveMemory(tmp, m);

    await expect(
      fs.readFile(path.join(tmp, '.projscan-memory', '.gitignore'), 'utf-8'),
    ).resolves.toBe('*\n');
  });
});

describe('forgetRule', () => {
  it('drops a rule and returns true', async () => {
    const m = await loadMemory(tmp);
    recordRun(m, ['rule-a']);
    expect(forgetRule(m, 'rule-a')).toBe(true);
    expect(m.rules['rule-a']).toBeUndefined();
  });

  it('returns false for unknown rules', async () => {
    const m = await loadMemory(tmp);
    expect(forgetRule(m, 'never-existed')).toBe(false);
  });

  it('ignores Object.prototype keys like toString and __proto__', async () => {
    const m = await loadMemory(tmp);
    expect(forgetRule(m, 'toString')).toBe(false);
    expect(forgetRule(m, '__proto__')).toBe(false);
    expect(forgetHotspot(m, 'toString')).toBe(false);
    expect(forgetHotspot(m, '__proto__')).toBe(false);
    expect(computeRuleConfidence(m, 'toString')).toBe('medium');
    expect(computeSeverityDrift(m, 'toString')).toBe('stable');
    expect(computeRuleConfidenceScore(m, 'toString')).toBe(0.5);

    recordRun(m, ['toString', '__proto__'], ['constructor']);
    expect(Object.hasOwn(m.rules, 'toString')).toBe(true);
    expect(m.rules['toString'].runCount).toBe(1);
    expect(Object.hasOwn(m.rules, '__proto__')).toBe(false);
    expect(Object.hasOwn(m.rules, 'constructor')).toBe(false);
    expect('runCount' in Object.prototype.toString).toBe(false);
  });
});

describe('recordHotspots + findAcceptedHotspots (1.5+ second loop)', () => {
  it('inserts new hotspot observations on first sighting', async () => {
    const m = await loadMemory(tmp);
    recordHotspots(m, [
      { file: 'src/a.ts', cc: 50, churn: 12 },
      { file: 'src/b.ts', cc: 30, churn: 8 },
    ]);
    expect(m.hotspots?.['src/a.ts'].runCount).toBe(1);
    expect(m.hotspots?.['src/a.ts'].lastCc).toBe(50);
    expect(m.hotspots?.['src/b.ts'].runCount).toBe(1);
  });

  it('increments runCount and updates cc/churn on repeat sightings', async () => {
    const m = await loadMemory(tmp);
    recordHotspots(m, [{ file: 'src/a.ts', cc: 50, churn: 12 }]);
    recordHotspots(m, [{ file: 'src/a.ts', cc: 55, churn: 15 }]);
    recordHotspots(m, [{ file: 'src/a.ts', cc: 55, churn: 16 }]);
    expect(m.hotspots?.['src/a.ts'].runCount).toBe(3);
    expect(m.hotspots?.['src/a.ts'].lastCc).toBe(55);
    expect(m.hotspots?.['src/a.ts'].lastChurn).toBe(16);
  });

  it('findAcceptedHotspots returns files that pass run-count + age threshold', async () => {
    const m = await loadMemory(tmp);
    const longAgo = new Date(Date.now() - (HOT_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    m.hotspots = {
      'src/old.ts': {
        file: 'src/old.ts',
        firstSeenAt: longAgo,
        lastSeenAt: new Date().toISOString(),
        runCount: HOT_RUN_COUNT,
        lastCc: 60,
        lastChurn: 20,
      },
      'src/recent.ts': {
        file: 'src/recent.ts',
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
        runCount: HOT_RUN_COUNT,
        lastCc: 60,
        lastChurn: 20,
      },
    };
    const accepted = findAcceptedHotspots(m);
    expect(accepted.map((o) => o.file)).toEqual(['src/old.ts']);
  });

  it('findAcceptedHotspots returns empty when memory has no hotspots field (old save)', async () => {
    const m = await loadMemory(tmp);
    delete m.hotspots;
    expect(findAcceptedHotspots(m)).toEqual([]);
  });

  it('forgetHotspot drops a single file and returns true', async () => {
    const m = await loadMemory(tmp);
    recordHotspots(m, [{ file: 'src/a.ts', cc: 30, churn: 5 }]);
    expect(forgetHotspot(m, 'src/a.ts')).toBe(true);
    expect(m.hotspots?.['src/a.ts']).toBeUndefined();
  });

  it('forgetHotspot returns false for unknown files', async () => {
    const m = await loadMemory(tmp);
    expect(forgetHotspot(m, 'src/never-existed.ts')).toBe(false);
  });
});
