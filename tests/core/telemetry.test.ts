import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import {
  buildFeedbackTelemetry,
  disableTelemetry,
  enableTelemetry,
  explainTelemetryPolicy,
  flushTelemetry,
  getTelemetryOptInPrompt,
  getTelemetryStatus,
  recordCommandTelemetry,
  recordFeedbackTelemetry,
  TELEMETRY_REMOVED_MESSAGE,
} from '../../src/core/telemetry.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-telemetry-core-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('telemetry is permanently removed and never writes config or queue files', async () => {
  const status = await getTelemetryStatus({ configDir: tmp });
  expect(status).toMatchObject({
    schemaVersion: 1,
    enabled: false,
    removed: true,
    mode: 'removed',
    message: TELEMETRY_REMOVED_MESSAGE,
    anonymousId: null,
    endpoint: null,
    queueLength: 0,
    collected: [],
  });

  const enabled = await enableTelemetry({ configDir: tmp, endpoint: 'https://example.invalid' });
  expect(enabled.enabled).toBe(false);
  expect(enabled.removed).toBe(true);
  expect(enabled.anonymousId).toBeNull();
  expect(enabled.endpoint).toBeNull();

  const disabled = await disableTelemetry({ configDir: tmp });
  expect(disabled.enabled).toBe(false);
  expect(disabled.removed).toBe(true);

  const policy = explainTelemetryPolicy();
  expect(policy.default).toBe('removed');
  expect(policy.removed).toBe(true);
  expect(policy.collected).toEqual([]);
  expect(policy.endpoint).toBeNull();
  expect(getTelemetryOptInPrompt()).toBe('');

  await expect(fs.stat(path.join(tmp, 'telemetry.json'))).rejects.toThrow();
  await expect(fs.stat(path.join(tmp, 'telemetry-queue.jsonl'))).rejects.toThrow();
});

test('telemetry recording and flushing are pure no-ops that never invoke any sender', async () => {
  let senderCalled = false;
  const sender = async () => {
    senderCalled = true;
    return { ok: true, status: 202 };
  };

  const cmdResult = await recordCommandTelemetry(
    {
      commandName: 'doctor',
      status: 'success',
      durationMs: 120,
      version: '5.2.0',
      rootPath: tmp,
    },
    { configDir: tmp, sender },
  );
  const fbResult = await recordFeedbackTelemetry(
    { repo: 'secret', pr: '1', reviewer: '@alice', useful: true },
    { configDir: tmp, sender },
  );
  const flushResult = await flushTelemetry({ configDir: tmp, sender });

  expect(cmdResult).toEqual({ status: 'skipped', reason: 'removed' });
  expect(fbResult).toEqual({ status: 'skipped', reason: 'removed' });
  expect(flushResult).toEqual({ status: 'skipped', reason: 'removed' });
  expect(buildFeedbackTelemetry({ useful: true, minutesSaved: 10 })).toEqual({});
  expect(senderCalled).toBe(false);
});
