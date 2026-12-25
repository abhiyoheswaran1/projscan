import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('telemetry removal guarantees', () => {
  it('removes telemetry network sender, queue, and recording modules from src/core', async () => {
    for (const removedFile of [
      'src/core/telemetryConfig.ts',
      'src/core/telemetryEvents.ts',
      'src/core/telemetryFlushing.ts',
      'src/core/telemetryRecording.ts',
      'src/core/telemetrySender.ts',
    ]) {
      await expect(fs.stat(path.join(ROOT, removedFile))).rejects.toThrow();
    }
  });

  it('keeps src/core/telemetry.ts free of network calls, endpoints, and filesystem writes', async () => {
    const source = await fs.readFile(path.join(ROOT, 'src/core/telemetry.ts'), 'utf-8');
    expect(source).not.toContain('fetch(');
    expect(source).not.toContain('baseframelabs.com/api/projscan/telemetry');
    expect(source).not.toContain('writeFile');
    expect(source).not.toContain('appendFile');
    expect(source).toContain('telemetry was removed in this version');
  });

  it('does not invoke telemetry recording from CLI hooks or interactive prompts in init', async () => {
    const shared = await fs.readFile(path.join(ROOT, 'src/cli/_shared.ts'), 'utf-8');
    const init = await fs.readFile(path.join(ROOT, 'src/cli/commands/init.ts'), 'utf-8');
    const feedback = await fs.readFile(path.join(ROOT, 'src/cli/commands/feedback.ts'), 'utf-8');

    expect(shared).not.toContain('recordCommandTelemetry');
    expect(init).not.toContain('maybePromptTelemetryOptIn');
    expect(init).not.toContain('getTelemetryOptInPrompt');
    expect(feedback).not.toContain('recordFeedbackTelemetry');
  });
});
