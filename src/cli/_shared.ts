import { Command } from 'commander';
import path from 'node:path';
import readline from 'node:readline';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { explainFile as explainProjectFile } from '../core/fileInspector.js';
import { setLogLevel } from '../utils/logger.js';
import { showBanner, showCompactBanner } from '../utils/banner.js';
import { recordCommandTelemetry } from '../core/telemetry.js';
import { enableOfflineMode } from '../core/privacy.js';
import { formatList } from '../utils/formatSupport.js';
import type { PluginReporterCommand } from '../core/plugins.js';
import { filterIssuesByChangedFilesForCli } from './changedOnly.js';
import { loadCliProjectConfig } from './projectConfig.js';
import { renderCliPluginReporterIfRequested } from './pluginReporter.js';
import { cliCommandPath } from './commandPath.js';
import { renderCliBanner, type CliBannerDisplayOptions } from './bannerDisplay.js';
import { assertCliFormatSupported, resolveCliFormat } from './formatOptions.js';
import { maybePrintWorkHint } from './workHint.js';
import {
  resolveGitWorktreeTarget,
  type GitWorktreeTarget,
} from '../utils/gitWorktreeTarget.js';
import type { ProjscanConfig, ReportFormat } from '../types/config.js';
import type { FileExplanation, Issue } from '../types.js';

export { buildArchitectureLayers } from './architectureLayers.js';
export { sliceCliTree } from './treeSlice.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'));

export const program = new Command();

program
  .name('projscan')
  .description('Instant codebase insights - doctor, x-ray, and architecture map for any repository')
  .version(pkg.version)
  .option('--format <type>', `output format: ${formatList()} (command-dependent)`, 'console')
  .option('--config <path>', 'path to .projscanrc config file')
  .option('--include-ignored', 'explicitly include files ignored by .gitignore')
  .option('--scan-env-values', 'explicitly read .env* file contents during secret checks')
  .option('--offline', 'block all projscan network-capable features for this run')
  .option('--verbose', 'enable verbose output')
  .option('--quiet', 'suppress non-essential output')
  .option('--no-work-hint', 'hide the Baseframe Team footer line');

let activeTelemetryRun: { commandName: string; startedAt: number } | null = null;
let workHintPrinted = false;

program.hook('preAction', (_thisCommand, actionCommand) => {
  const opts = program.opts();
  if (opts.offline) enableOfflineMode();
  if (opts.includeIgnored) process.env.PROJSCAN_INCLUDE_IGNORED = '1';
  if (opts.scanEnvValues) process.env.PROJSCAN_SCAN_ENV_VALUES = '1';
  activeTelemetryRun = { commandName: cliCommandPath(actionCommand), startedAt: Date.now() };
});

program.hook('postAction', async (_thisCommand, actionCommand) => {
  const run = activeTelemetryRun ?? {
    commandName: cliCommandPath(actionCommand),
    startedAt: Date.now(),
  };
  activeTelemetryRun = null;

  if (!workHintPrinted) {
    const opts = program.opts();
    const printed = maybePrintWorkHint(
      {
        env: process.env,
        argv: process.argv.slice(2),
        commandName: run.commandName,
        format: typeof opts.format === 'string' ? opts.format : undefined,
        quiet: Boolean(opts.quiet),
        workHintOption: typeof opts.workHint === 'boolean' ? opts.workHint : undefined,
        exitCode: process.exitCode ?? 0,
        commandOpts: actionCommand.opts(),
      },
      (line) => console.log(`\n${line}`),
    );
    if (printed) workHintPrinted = true;
  }

  await recordCommandTelemetry({
    commandName: run.commandName,
    status: 'success',
    durationMs: Date.now() - run.startedAt,
    rootPath: getRootPath(),
    version: pkg.version,
  }).catch(() => undefined);
});

export function getFormat(): ReportFormat {
  return resolveCliFormat(program.opts().format);
}

export function assertFormatSupported(commandName: string): ReportFormat {
  return assertCliFormatSupported(commandName, program.opts().format);
}

export function getRootPath(): string {
  return process.cwd();
}

export async function getWorktreeTarget(targetPath?: string): Promise<GitWorktreeTarget> {
  return await resolveGitWorktreeTarget(process.cwd(), { targetPath });
}

export function registerWorktreeTargetOptions(command: Command): Command {
  return command
    .option('--root <path>', 'path inside the git worktree to target')
    .option('--worktree <path>', 'explicit git worktree path to target');
}

export async function loadProjectConfig(rootPath = getRootPath()): Promise<ProjscanConfig> {
  const opts = program.opts();
  return await loadCliProjectConfig({
    rootPath,
    configOption: opts.config,
    quiet: Boolean(opts.quiet),
    format: getFormat(),
  });
}

export async function filterIssuesByChangedFiles(
  issues: Issue[],
  rootPath: string,
  baseRef?: string,
): Promise<Issue[]> {
  return await filterIssuesByChangedFilesForCli({
    issues,
    rootPath,
    baseRef,
    format: getFormat(),
    quiet: Boolean(program.opts().quiet),
  });
}

export function setupLogLevel(): void {
  const opts = program.opts();
  if (opts.verbose) setLogLevel('debug');
  else if (opts.quiet) setLogLevel('quiet');
}

export function maybeBanner(options?: { machineReadable?: boolean }): void {
  renderCliBanner(currentBannerOptions(options), showBanner);
}

export function maybeCompactBanner(options?: { machineReadable?: boolean }): void {
  renderCliBanner(currentBannerOptions(options), showCompactBanner);
}

function currentBannerOptions(options?: { machineReadable?: boolean }): CliBannerDisplayOptions {
  const opts = program.opts();
  return {
    quiet: Boolean(opts.quiet),
    format: getFormat(),
    argv: process.argv.slice(2),
    machineReadable: options?.machineReadable,
  };
}

export async function renderPluginReporterIfRequested(
  command: PluginReporterCommand,
  reporterName: unknown,
  payload: unknown,
): Promise<boolean> {
  return await renderCliPluginReporterIfRequested({
    command,
    reporterName,
    payload,
    format: getFormat(),
    rootPath: getRootPath(),
  });
}

export async function analyzeFile(filePath: string): Promise<FileExplanation> {
  const rootPath = process.cwd();
  return await explainProjectFile(rootPath, path.relative(rootPath, filePath));
}

export function promptYesNo(question: string): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.toLowerCase().startsWith('y'));
    });
  });
}
