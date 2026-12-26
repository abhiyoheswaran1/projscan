import ora from 'ora';
import chalk from 'chalk';

import {
  program,
  getRootPath,
  loadProjectConfig,
  setupLogLevel,
  maybeCompactBanner,
  assertFormatSupported,
} from '../_shared.js';
import { scanRepository } from '../../core/repositoryScanner.js';
import { collectIssues } from '../../core/issueEngine.js';
import { analyzeHotspots } from '../../core/hotspotAnalyzer.js';
import { parseCoverage, coverageMap } from '../../core/coverageParser.js';
import { joinCoverageWithHotspots } from '../../core/coverageJoin.js';
import { detectWorkspaces, filterFilesByPackage } from '../../core/monorepo.js';
import { getChangedFiles } from '../../utils/changedFiles.js';
import { reportCoverage } from '../../reporters/consoleReporter.js';
import { reportCoverageJson } from '../../reporters/jsonReporter.js';
import { reportCoverageMarkdown } from '../../reporters/markdownReporter.js';
import { reportCoverageHtml } from '../../reporters/htmlReporter.js';

export function registerCoverage(): void {
  program
    .command('coverage')
    .description('Join test coverage with hotspots - surface the scariest untested files')
    .option('--limit <n>', 'limit number of entries shown', '30')
    .option('--package <name>', 'monorepo: scope to a single workspace package')
    .option(
      '--changed-only',
      '1.6+: scope to files changed vs base ref (auto-detected; override with --base-ref)',
    )
    .option('--base-ref <ref>', 'git base ref for --changed-only')
    .action(async (cmdOpts) => {
      setupLogLevel();
      maybeCompactBanner();
      const rootPath = getRootPath();
      const format = assertFormatSupported('coverage');
      const config = await loadProjectConfig();
      const spinner = format === 'console' ? ora('Parsing coverage...').start() : null;

      try {
        const coverage = await parseCoverage(rootPath);
        const scan = await scanRepository(rootPath, { ignore: config.ignore });
        const issues = await collectIssues(rootPath, scan.files);
        const limitRaw = cmdOpts.limit ?? 30;
        const parsedLimit =
          typeof limitRaw === 'string' ? Number.parseInt(limitRaw, 10) : Number(limitRaw);
        const limit = Number.isFinite(parsedLimit)
          ? Math.max(1, Math.min(200, Math.trunc(parsedLimit)))
          : 30;

        let targetFiles = scan.files;
        if (cmdOpts.package) {
          const ws = await detectWorkspaces(rootPath);
          if (!ws.packages.some((p) => p.name === cmdOpts.package)) {
            const known = ws.packages.map((p) => p.name).join(', ');
            const detail = known
              ? `Known packages: ${known}`
              : 'No workspace packages detected.';
            const msg = `Unknown package "${cmdOpts.package}". ${detail}`;
            if (spinner) spinner.warn(msg);
            else console.error(chalk.yellow(msg));
          }
          const allowed = new Set(
            filterFilesByPackage(
              ws,
              cmdOpts.package,
              targetFiles.map((f) => f.relativePath),
            ),
          );
          targetFiles = targetFiles.filter((f) => allowed.has(f.relativePath));
        }
        if (cmdOpts.changedOnly) {
          const changed = await getChangedFiles(rootPath, cmdOpts.baseRef);
          if (changed.available) {
            const allowed = new Set(changed.files);
            targetFiles = targetFiles.filter((f) => allowed.has(f.relativePath));
          } else if (spinner) {
            spinner.warn(`--changed-only ignored: ${changed.reason}`);
          }
        }

        const hotspots = await analyzeHotspots(rootPath, targetFiles, issues, {
          limit,
          coverage: coverage.available ? coverageMap(coverage) : undefined,
        });

        const joined = joinCoverageWithHotspots(hotspots, coverage);

        if (spinner) spinner.stop();

        switch (format) {
          case 'json':
            reportCoverageJson(joined);
            break;
          case 'markdown':
            reportCoverageMarkdown(joined);
            break;
          case 'html':
            reportCoverageHtml(joined);
            break;
          default:
            reportCoverage(joined);
        }
      } catch (error) {
        if (spinner) spinner.fail('Coverage analysis failed');
        console.error(chalk.red(error instanceof Error ? error.message : String(error)));
        process.exit(1);
      }
    });
}
