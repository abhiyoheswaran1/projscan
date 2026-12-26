import ora from 'ora';
import chalk from 'chalk';

import {
  program,
  pkg,
  getRootPath,
  setupLogLevel,
  maybeCompactBanner,
  assertFormatSupported,
} from '../_shared.js';
import { runAudit, auditFindingsToIssues } from '../../core/auditRunner.js';
import { reportAudit } from '../../reporters/consoleReporter.js';
import { reportAuditJson } from '../../reporters/jsonReporter.js';
import { reportAuditMarkdown } from '../../reporters/markdownReporter.js';
import { issuesToSarif } from '../../reporters/sarifReporter.js';

const MIN_AUDIT_TIMEOUT_MS = 5_000;
const MAX_AUDIT_TIMEOUT_MS = 2_147_483_647;

export function parseAuditTimeout(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`--timeout must be an integer between 0 and ${MAX_AUDIT_TIMEOUT_MS}`);
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_AUDIT_TIMEOUT_MS) {
    throw new Error(`--timeout must be an integer between 0 and ${MAX_AUDIT_TIMEOUT_MS}`);
  }
  return Math.max(MIN_AUDIT_TIMEOUT_MS, parsed);
}

export function registerAudit(): void {
  program
    .command('audit')
    .description(
      'Run npm audit and surface vulnerabilities (SARIF supported; --package scopes findings to a single workspace)',
    )
    .option('--timeout <ms>', 'override npm audit timeout (default 60000)')
    .option('--package <name>', 'monorepo: scope findings to direct deps of one workspace package')
    .action(async (cmdOpts: { timeout?: string; package?: string }) => {
      setupLogLevel();
      maybeCompactBanner();
      const rootPath = getRootPath();
      const format = assertFormatSupported('audit');
      const spinner = format === 'console' ? ora('Running npm audit...').start() : null;

      try {
        const timeoutMs = parseAuditTimeout(cmdOpts.timeout);
        const auditOpts: import('../../core/auditRunner.js').AuditOptions = {};
        if (timeoutMs !== undefined) auditOpts.timeoutMs = timeoutMs;
        if (cmdOpts.package) auditOpts.packageFilter = cmdOpts.package;
        const report = await runAudit(rootPath, auditOpts);
        if (spinner) spinner.stop();

        switch (format) {
          case 'json':
            reportAuditJson(report);
            break;
          case 'markdown':
            reportAuditMarkdown(report);
            break;
          case 'sarif':
            console.log(
              JSON.stringify(issuesToSarif(auditFindingsToIssues(report), pkg.version), null, 2),
            );
            break;
          default:
            reportAudit(report);
        }
      } catch (error) {
        if (spinner) spinner.fail('Audit failed');
        console.error(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
      }
    });
}
