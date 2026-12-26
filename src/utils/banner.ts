import chalk from 'chalk';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { formatList, formatSupportRows } from './formatSupport.js';

function getVersion(): string {
  try {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(__dirname, '../../package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Full two-panel welcome screen - shown only on the default `projscan` command.
 * Left panel: ASCII logo + version. Right panel: commands + what's new.
 */
export function showBanner(): void {
  const version = getVersion();

  const c = chalk.cyan.bold;
  const dim = chalk.dim;
  const head = chalk.cyan;
  const w = chalk.white;

  // Left panel lines (logo + info)
  const L = [
    '',
    `  ${c('██████╗ ██████╗  ██████╗      ██╗')} `,
    `  ${c('██╔══██╗██╔══██╗██╔═══██╗     ██║')} `,
    `  ${c('██████╔╝██████╔╝██║   ██║     ██║')} `,
    `  ${c('██╔═══╝ ██╔══██╗██║   ██║██   ██║')} `,
    `  ${c('██║     ██║  ██║╚██████╔╝╚█████╔╝')} `,
    `  ${c('╚═╝     ╚═╝  ╚═╝ ╚═════╝  ╚════╝')}  `,
    '',
    `  ${dim(`v${version}`)} ${dim('·')} ${dim('Instant codebase insights')}`,
    `  ${dim('github.com/abhiyoheswaran1/projscan')}`,
    '',
  ];

  // Right panel lines (commands + what's new)
  const R = [
    `${head('Commands')}`,
    `${w('mcp')}        ${dim('MCP server (primary)')}`,
    `${w('search')}     ${dim('BM25 ranked search')}`,
    `${w('doctor')}     ${dim('Health check')}`,
    `${w('hotspots')}   ${dim('Risk-rank files')}`,
    `${w('coverage')}   ${dim('Untested hotspots')}`,
    `${w('upgrade')}    ${dim('Preview upgrade')}`,
    `${dim('...projscan --help')}`,
    `${head("What's new")}`,
    `${dim('Plugin Platform stable')}`,
    `${dim('schemaVersion 2 JSON')}`,
    `${dim('Reporter plugin docs')}`,
  ];

  const leftW = 42;
  const rightW = 32;
  const totalW = leftW + 1 + rightW; // +1 for the middle divider

  const title = ` ProjScan v${version} `;
  const dashCount = totalW - title.length;
  const dashLeft = Math.floor(dashCount / 2);
  const dashRight = dashCount - dashLeft;
  const topLine =
    dim('  ╭') + dim('╌'.repeat(dashLeft)) + dim(title) + dim('╌'.repeat(dashRight)) + dim('╮');
  const botLine = dim(`  ╰${'─'.repeat(totalW)}╯`);

  const rows = Math.max(L.length, R.length);

  console.log('');
  console.log(topLine);

  for (let i = 0; i < rows; i++) {
    const left = i < L.length ? L[i] : '';
    const right = i < R.length ? R[i] : '';
    const sep = i > 0 && i < rows - 1 ? dim('│') : ' ';
    console.log(dim('  │') + padVisual(left, leftW) + sep + padVisual(right, rightW) + dim('│'));
  }

  console.log(botLine);
  console.log('');
}

/**
 * Compact one-liner - shown on subcommands (doctor, fix, etc.).
 */
export function showCompactBanner(): void {
  const version = getVersion();
  console.log('');
  console.log(`  ${chalk.cyan('◆')} ${chalk.white.bold('ProjScan')} ${chalk.dim(`v${version}`)}`);
}

/**
 * Help screen - shown by `projscan help`.
 * Displays the full banner + detailed command reference.
 */
export function showHelp(): void {
  showBanner();

  const dim = chalk.dim;
  const cyan = chalk.cyan;
  const w = chalk.white.bold;
  const g = chalk.gray;

  const commands = [
    { cmd: 'projscan', desc: 'Full project analysis (default)' },
    { cmd: 'projscan doctor', desc: 'Health check - detect issues and score your project' },
    {
      cmd: 'projscan hotspots',
      desc: 'Rank files by risk - churn × complexity × issues × ownership',
    },
    {
      cmd: 'projscan search <query>',
      desc: 'BM25-ranked search across content, symbols, and paths',
    },
    { cmd: 'projscan file <path>', desc: 'Drill into a file - purpose, risk, ownership, issues' },
    { cmd: 'projscan fix', desc: 'Auto-fix detected issues (interactive)' },
    { cmd: 'projscan fix -y', desc: 'Auto-fix without prompting' },
    { cmd: 'projscan ci', desc: 'CI gate - exit 1 if score below threshold' },
    { cmd: 'projscan ci --min-score 80', desc: 'Set custom minimum score' },
    { cmd: 'projscan ci --changed-only', desc: "Gate only on issues in this PR's diff" },
    {
      cmd: 'projscan ci --base-ref <ref>',
      desc: 'Git base ref for --changed-only (default: origin/main; also analyze/doctor/coverage)',
    },
    { cmd: 'projscan ci --format sarif', desc: 'Emit SARIF 2.1.0 for GitHub Code Scanning' },
    { cmd: 'projscan diff', desc: 'Compare current health against saved baseline' },
    { cmd: 'projscan diff --save-baseline', desc: 'Save current state as baseline' },
    { cmd: 'projscan explain <file>', desc: 'Explain a file - purpose, imports, exports' },
    { cmd: 'projscan diagram', desc: 'Show architecture layer diagram' },
    { cmd: 'projscan structure', desc: 'Show directory structure overview' },
    { cmd: 'projscan dependencies', desc: 'Analyze project dependencies' },
    { cmd: 'projscan outdated', desc: 'Declared-vs-installed drift (offline)' },
    { cmd: 'projscan audit', desc: 'Run npm audit; SARIF-ready vulnerability report' },
    {
      cmd: 'projscan upgrade <pkg>',
      desc: 'Preview upgrade impact (CHANGELOG + importers, offline)',
    },
    { cmd: 'projscan coverage', desc: 'Coverage × hotspots - surface scariest untested files' },
    { cmd: 'projscan badge', desc: 'Generate a health badge for your README' },
    { cmd: 'projscan mcp', desc: 'Run as MCP server for AI agents (Claude Code, Cursor, …)' },
  ];

  const maxCmd = Math.max(...commands.map((c) => c.cmd.length));

  console.log(`  ${cyan('Usage')}`);
  console.log(dim('  ─'.repeat(20)));
  console.log('');

  for (const { cmd, desc } of commands) {
    console.log(`  ${w(cmd.padEnd(maxCmd + 2))} ${g(desc)}`);
  }

  console.log('');
  console.log(`  ${cyan('Global Options')}`);
  console.log(dim('  ─'.repeat(20)));
  console.log('');
  const globalOptions = [
    { opt: '--format <type>', desc: `Output format: ${formatList()} (command-dependent)` },
    { opt: '--config <path>', desc: 'Path to a .projscanrc config file' },
    { opt: '--include-ignored', desc: 'Explicitly include files ignored by .gitignore' },
    { opt: '--scan-env-values', desc: 'Explicitly read .env* file contents during secret checks' },
    { opt: '--offline', desc: 'Block all projscan network-capable features for this run' },
    { opt: '--verbose', desc: 'Enable verbose/debug output' },
    { opt: '--quiet', desc: 'Suppress non-essential output' },
    { opt: '--no-work-hint', desc: 'Hide the Baseframe Team footer line' },
    { opt: '--version', desc: 'Show version number' },
  ];
  const maxOpt = Math.max(...globalOptions.map((o) => o.opt.length));
  for (const { opt, desc } of globalOptions) {
    console.log(`  ${w(opt.padEnd(maxOpt + 2))} ${g(desc)}`);
  }
  console.log('');

  const rows = formatSupportRows();
  const maxFormatCommand = Math.max(...rows.map((row) => `projscan ${row.command}`.length));
  console.log(`  ${cyan('Format Support')}`);
  console.log(dim('  ─'.repeat(20)));
  console.log('');
  for (const { command, formats } of rows) {
    console.log(
      `  ${w(`projscan ${command}`.padEnd(maxFormatCommand + 2))} ${g(formatList(formats))}`,
    );
  }
  console.log('');
}

/**
 * Pads a string with chalk formatting to a fixed visual width.
 * Strips ANSI codes when measuring length so columns align.
 */
function padVisual(str: string, width: number): string {
  // eslint-disable-next-line no-control-regex
  const stripped = str.replace(/\x1b\[[0-9;]*m/g, '');
  const padding = Math.max(0, width - stripped.length);
  return str + ' '.repeat(padding);
}
