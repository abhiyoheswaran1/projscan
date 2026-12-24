import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  BASEFRAME_SUITE_CONFIG_PATH,
  buildDefaultSuiteConfig,
  readSuiteConfig,
  validateSuiteConfig,
  writeSuiteConfig,
} from '../../src/core/suiteConfig.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-suite-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('Baseframe suite shared config (.baseframe/config.json)', () => {
  it('returns null when .baseframe/config.json does not exist', async () => {
    const dir = await makeTempDir();
    expect(await readSuiteConfig(dir)).toBeNull();
  });

  it('auto-detects package.json verification commands and writes idempotently', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo-repo',
        scripts: {
          typecheck: 'tsc --noEmit',
          lint: 'eslint .',
          test: 'vitest run',
          build: 'tsc',
        },
      }),
      'utf8',
    );

    const first = await writeSuiteConfig(dir);
    expect(first.created).toBe(true);
    expect(first.path).toBe(BASEFRAME_SUITE_CONFIG_PATH);
    expect(first.config.schemaVersion).toBe('1.0');
    expect(first.config.suite).toBe('baseframe-verify');
    expect(first.config.verification.commands).toEqual([
      'npm run typecheck',
      'npm run lint',
      'npm test',
      'npm run build',
    ]);
    expect(first.config.tools.tokentrace).toEqual({ enabled: false, mode: 'read-only' });

    const second = await writeSuiteConfig(dir);
    expect(second.created).toBe(false);
    expect(second.config).toEqual(first.config);

    const readBack = await readSuiteConfig(dir);
    expect(readBack).toEqual(first.config);
  });

  it('ignores npm init placeholder test script and keeps native tool configs untouched', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'fresh-repo',
        scripts: {
          test: 'echo "Error: no test specified" && exit 1',
        },
      }),
      'utf8',
    );
    await fs.writeFile(path.join(dir, '.projscanrc.json'), '{"minScore": 80}\n', 'utf8');

    const config = await buildDefaultSuiteConfig(dir);
    expect(config.verification.commands).toEqual([]);

    await writeSuiteConfig(dir);
    expect(await fs.readFile(path.join(dir, '.projscanrc.json'), 'utf8')).toBe(
      '{"minScore": 80}\n',
    );
  });

  it('rejects unsupported schemaVersion and path traversal in tool configPath', () => {
    expect(() =>
      validateSuiteConfig({
        schemaVersion: '2.0',
        suite: 'baseframe-verify',
      }),
    ).toThrow(/schemaVersion/);

    expect(() =>
      validateSuiteConfig({
        schemaVersion: '1.0',
        suite: 'baseframe-verify',
        taskPrefix: 'task',
        tools: {
          projscan: { enabled: true, configPath: '../escape.json' },
          agentloopkit: { enabled: true },
          agentflight: { enabled: true },
          veriskit: { enabled: true },
          tokentrace: { enabled: false },
        },
        verification: { commands: [] },
        gate: { requireVeris: true, requireAgentFlight: true, partialOk: false },
      }),
    ).toThrow(/safe repo-relative path/);
  });

  it('rejects symlinked .baseframe/config.json', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    const target = path.join(outside, 'evil.json');
    await fs.writeFile(target, '{}', 'utf8');
    await fs.mkdir(path.join(dir, '.baseframe'), { recursive: true });
    await fs.symlink(target, path.join(dir, BASEFRAME_SUITE_CONFIG_PATH));

    await expect(readSuiteConfig(dir)).rejects.toThrow(/symlinked/);
    await expect(writeSuiteConfig(dir, { overwrite: true })).rejects.toThrow(/symlinked/);
  });

  it('rejects symlinked .baseframe directory pointing outside the repository', async () => {
    const dir = await makeTempDir();
    const outside = await makeTempDir();
    await fs.writeFile(
      path.join(outside, 'config.json'),
      JSON.stringify({
        schemaVersion: '1.0',
        suite: 'baseframe-verify',
        taskPrefix: 'task',
        tools: {
          projscan: { enabled: true },
          agentloopkit: { enabled: true },
          agentflight: { enabled: true },
          veriskit: { enabled: true },
          tokentrace: { enabled: false },
        },
        verification: { commands: [] },
        gate: { requireVeris: true, requireAgentFlight: true, partialOk: false },
      }),
      'utf8',
    );
    await fs.symlink(outside, path.join(dir, '.baseframe'));

    await expect(readSuiteConfig(dir)).rejects.toThrow(/symlinked/i);
  });
});
