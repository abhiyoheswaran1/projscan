import {
  disableTelemetry,
  enableTelemetry,
  explainTelemetryPolicy,
  getTelemetryStatus,
  TELEMETRY_REMOVED_MESSAGE,
} from '../../core/telemetry.js';
import { assertFormatSupported, maybeCompactBanner, program, setupLogLevel } from '../_shared.js';

export function registerTelemetry(): void {
  const telemetry = program
    .command('telemetry')
    .description('Legacy telemetry command (no-op; telemetry was removed in 5.2.0)')
    .action(async () => {
      await runRemovedNoop('telemetry', () => getTelemetryStatus());
    });

  telemetry
    .command('status')
    .description('Legacy telemetry status command (no-op; telemetry was removed)')
    .action(async () => {
      await runRemovedNoop('telemetry status', () => getTelemetryStatus());
    });

  telemetry
    .command('enable')
    .description('Legacy telemetry enable command (no-op; telemetry was removed)')
    .option('--endpoint <url>', 'ignored; telemetry was removed')
    .action(async () => {
      await runRemovedNoop('telemetry enable', () => enableTelemetry());
    });

  telemetry
    .command('disable')
    .description('Legacy telemetry disable command (no-op; telemetry was removed)')
    .action(async () => {
      await runRemovedNoop('telemetry disable', () => disableTelemetry());
    });

  telemetry
    .command('explain')
    .description('Legacy telemetry explain command (no-op; telemetry was removed)')
    .action(async () => {
      await runRemovedNoop('telemetry explain', async () => explainTelemetryPolicy());
    });
}

async function runRemovedNoop(
  commandName:
    | 'telemetry'
    | 'telemetry status'
    | 'telemetry enable'
    | 'telemetry disable'
    | 'telemetry explain',
  getPayload: () => Promise<unknown>,
): Promise<void> {
  setupLogLevel();
  maybeCompactBanner();
  const format = assertFormatSupported(commandName);
  const payload = await getPayload();
  if (format === 'json') {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  console.log(TELEMETRY_REMOVED_MESSAGE);
}
