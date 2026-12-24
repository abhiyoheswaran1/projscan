import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { getToolHandler } from '../../src/mcp/tools.js';
import type { StartReport } from '../../src/types/start.js';
import { makeTempProject } from '../helpers/startProject.js';

let tmp: string;
beforeEach(async () => {
  tmp = await makeTempProject();
});

test('projscan_start returns alternative routes for mixed intents', async () => {
  const handler = getToolHandler('projscan_start');
  expect(handler).toBeDefined();

  const result = (await handler?.(
    {
      intent: 'is it safe to commit and what breaks if I rename the auth token loader',
    },
    tmp,
  )) as { start: StartReport };

  expect(result.start.missionControl.routedIntent?.tool).toBe('projscan_impact');
  expect(result.start.mode).toBe('before_commit');
  expect(result.start.modeSource).toBe('intent');
  expect(result.start.missionControl.alternatives?.map((route) => route.tool)).toContain(
    'projscan_preflight',
  );
  expect(result.start.missionControl.alternatives?.[0]).toEqual(
    expect.objectContaining({
      tool: 'projscan_preflight',
      cli: 'projscan preflight',
    }),
  );
});

test('projscan_start rejects traversal, absolute paths, and escaping symlinks for mission_dir', async () => {
  const handler = getToolHandler('projscan_start');
  expect(handler).toBeDefined();

  await expect(handler?.({ mission_dir: '../outside-mission' }, tmp)).rejects.toThrow(
    /project root/i,
  );

  await expect(
    handler?.({ mission_dir: path.join(tmp, '.projscan/mission') }, tmp),
  ).rejects.toThrow(/repo-relative/i);

  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-start-outside-'));
  try {
    await fs.mkdir(path.join(outsideDir, 'proof-logs'), { recursive: true });
    await fs.writeFile(
      path.join(outsideDir, 'proof-logs', 'summary.json'),
      JSON.stringify({ status: 'passed' }),
    );
    await fs.symlink(outsideDir, path.join(tmp, 'escaped-mission'));

    await expect(handler?.({ mission_dir: 'escaped-mission' }, tmp)).rejects.toThrow(
      /project root/i,
    );
  } finally {
    await fs.rm(outsideDir, { recursive: true, force: true });
  }
});
