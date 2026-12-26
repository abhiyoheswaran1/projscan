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
import { detectOutdated } from '../../core/outdatedDetector.js';
import { detectWorkspaces } from '../../core/monorepo.js';
import { reportOutdated } from '../../reporters/consoleReporter.js';
import { reportOutdatedJson } from '../../reporters/jsonReporter.js';
import { reportOutdatedMarkdown } from '../../reporters/markdownReporter.js';
import { issuesToSarif } from '../../reporters/sarifReporter.js';
import type { Issue, IssueSeverity, OutdatedReport } from '../../types.js';

export function outdatedReportToIssues(report: OutdatedReport): Issue[] {
  if (!report.available) {
    return [
      {
        id: 'outdated-unavailable',
        title: 'Outdated dependency check unavailable',
        description: report.reason ?? 'Unable to inspect package.json for outdated dependencies.',
        severity: 'info',
        category: 'dependencies',
        fixAvailable: false,
        locations: [{ file: 'package.json' }],
      },
    ];
  }

  const workspacePaths = new Map<string, string>();
  for (const ws of report.byWorkspace ?? []) {
    workspacePaths.set(ws.workspace, ws.relativePath);
  }

  const issues: Issue[] = [];
  for (const entry of report.packages) {
    const relDir = entry.workspace ? workspacePaths.get(entry.workspace) : undefined;
    const normalizedDir = relDir ? relDir.replace(/\\/g, '/') : '';
    const file = normalizedDir ? `${normalizedDir}/package.json` : 'package.json';
    const scopeLabel = entry.scope === 'devDependency' ? ' [dev]' : '';
    const workspaceLabel = entry.workspace ? ` (workspace: ${entry.workspace})` : '';

    if (!entry.installed) {
      issues.push({
        id: 'outdated-dependency-missing',
        title: 'Declared dependency is not installed',
        description: `${entry.name} (${entry.declared})${scopeLabel}${workspaceLabel} is missing from node_modules.`,
        severity: 'warning',
        category: 'dependencies',
        fixAvailable: false,
        locations: [{ file }],
      });
      continue;
    }

    if (entry.drift === 'major' || entry.drift === 'minor' || entry.drift === 'patch') {
      const severity: IssueSeverity =
        entry.drift === 'major' ? 'error' : entry.drift === 'minor' ? 'warning' : 'info';
      issues.push({
        id: `outdated-dependency-${entry.drift}`,
        title: `Outdated dependency (${entry.drift} drift)`,
        description: `${entry.name}${scopeLabel}${workspaceLabel} declared as ${entry.declared} but installed is ${entry.installed} (${entry.drift} drift).`,
        severity,
        category: 'dependencies',
        fixAvailable: false,
        locations: [{ file }],
      });
    }
  }

  return issues;
}

export function registerOutdated(): void {
  program
    .command('outdated')
    .description(
      'Detect outdated dependencies (offline - compares declared vs installed). Workspace-aware in monorepos.',
    )
    .option('--package <name>', 'monorepo: scope to a single workspace package')
    .action(async (cmdOpts) => {
      setupLogLevel();
      maybeCompactBanner();
      const rootPath = getRootPath();
      const format = assertFormatSupported('outdated');
      const spinner = format === 'console' ? ora('Checking dependencies...').start() : null;

      try {
        const workspaces = await detectWorkspaces(rootPath);
        const report = await detectOutdated(rootPath, {
          workspaces,
          ...(cmdOpts.package ? { workspaceFilter: cmdOpts.package } : {}),
        });
        if (spinner) spinner.stop();

        switch (format) {
          case 'json':
            reportOutdatedJson(report);
            break;
          case 'markdown':
            reportOutdatedMarkdown(report);
            break;
          case 'sarif':
            console.log(
              JSON.stringify(issuesToSarif(outdatedReportToIssues(report), pkg.version), null, 2),
            );
            break;
          default:
            reportOutdated(report);
        }
      } catch (error) {
        if (spinner) spinner.fail('Outdated check failed');
        console.error(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
      }
    });
}
