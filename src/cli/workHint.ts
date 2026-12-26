export const WORK_HINT_URL = 'https://www.baseframelabs.com/team';

export const WORK_HINT_LINE = `Using this at work? ${WORK_HINT_URL} (set BASEFRAME_NO_WORK_HINT=1 to hide)`;

export const CI_ENV_VARS = [
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'BUILDKITE',
  'JENKINS_URL',
  'TF_BUILD',
] as const;

const HIDDEN_ROOT_COMMANDS = new Set(['mcp', 'badge', 'help']);

const MACHINE_READABLE_FLAGS = new Set([
  '--json',
  '--version',
  '-V',
  '--help',
  '-h',
  '--quiet',
  '--no-work-hint',
  '--emit-baseframe',
  '--pr-comment',
  '--reporter',
  '--ci',
  '--next-command',
  '--next-tool-call',
  '--ready-tool-calls',
  '--proof-commands',
  '--checklist',
  '--resume-json',
  '--handoff-json',
  '--shortcuts-json',
  '--review-gate-json',
  '--review-policy',
  '--review-replies',
  '--mission-script',
  '--task-card',
  '--runbook',
  '--handoff-prompt',
  '--review-gate',
]);

const ROOT_VALUE_OPTIONS = new Set(['--format', '--config']);

const ASSESS_BASEFRAME_FLAGS = new Set(['--emit-baseframe', '--task-id', '--intent', '--output']);

export interface WorkHintContext {
  env?: NodeJS.ProcessEnv;
  argv?: readonly string[];
  commandName?: string;
  format?: string;
  quiet?: boolean;
  workHintOption?: boolean;
  exitCode?: number | string | null;
  commandOpts?: Record<string, unknown>;
}

export function isTruthyEnvFlag(value: string | undefined): boolean {
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== '' && normalized !== '0' && normalized !== 'false';
}

export function isCiEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return CI_ENV_VARS.some((name) => isTruthyEnvFlag(env[name]));
}

export function isWorkHintDisabledByEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.BASEFRAME_NO_WORK_HINT;
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

export function shouldShowWorkHint(context: WorkHintContext = {}): boolean {
  const env = context.env ?? process.env;
  const argv = context.argv ?? [];

  if (context.exitCode !== undefined && context.exitCode !== null && Number(context.exitCode) !== 0) {
    return false;
  }

  if (context.quiet === true || context.workHintOption === false) {
    return false;
  }

  if (isWorkHintDisabledByEnv(env) || isCiEnvironment(env)) {
    return false;
  }

  const normalizedFormat = context.format?.trim().toLowerCase();
  if (normalizedFormat !== undefined && normalizedFormat !== '' && normalizedFormat !== 'console') {
    return false;
  }

  const rootCommand = resolveRootCommand(context.commandName, argv);
  if (rootCommand && HIDDEN_ROOT_COMMANDS.has(rootCommand)) {
    return false;
  }

  if (hasHiddenFlagOrFormatInArgv(argv, rootCommand)) {
    return false;
  }

  if (rootCommand === 'assess' && isAssessBaseframeOpts(context.commandOpts)) {
    return false;
  }

  if (rootCommand === 'mission-proof' && isMissionProofJsonWriteOpts(context.commandOpts)) {
    return false;
  }

  if (rootCommand === 'semantic-graph' && Boolean(context.commandOpts?.query)) {
    return false;
  }

  return true;
}

export function maybePrintWorkHint(
  context: WorkHintContext = {},
  writeLine: (line: string) => void = console.log,
): boolean {
  if (!shouldShowWorkHint(context)) return false;
  writeLine(WORK_HINT_LINE);
  return true;
}

function resolveRootCommand(
  commandName: string | undefined,
  argv: readonly string[],
): string | undefined {
  const trimmed = commandName?.trim();
  if (trimmed) {
    return trimmed.split(/\s+/)[0];
  }

  let skipNext = false;
  for (const token of argv) {
    if (token === '--') break;
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (ROOT_VALUE_OPTIONS.has(token)) {
      skipNext = true;
      continue;
    }
    if (token.startsWith('-')) continue;
    return token;
  }
  return undefined;
}

function hasHiddenFlagOrFormatInArgv(
  argv: readonly string[],
  rootCommand: string | undefined,
): boolean {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') break;

    if (MACHINE_READABLE_FLAGS.has(token)) {
      return true;
    }

    if (token.startsWith('--reporter=')) {
      return true;
    }

    if (token === '--format') {
      const formatValue = argv[i + 1]?.trim().toLowerCase();
      if (formatValue && formatValue !== 'console') {
        return true;
      }
      i += 1;
      continue;
    }

    if (token.startsWith('--format=')) {
      const formatValue = token.slice('--format='.length).trim().toLowerCase();
      if (formatValue !== 'console') {
        return true;
      }
      continue;
    }

    if (rootCommand === 'assess') {
      const flagName = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
      if (ASSESS_BASEFRAME_FLAGS.has(flagName)) {
        return true;
      }
    }

    if (rootCommand === 'mission-proof') {
      if (token === '--write') {
        const target = argv[i + 1]?.trim().toLowerCase();
        if (target && target.endsWith('.json')) return true;
        i += 1;
        continue;
      }
      if (token.startsWith('--write=')) {
        const target = token.slice('--write='.length).trim().toLowerCase();
        if (target.endsWith('.json')) return true;
      }
    }
  }

  return false;
}

function isAssessBaseframeOpts(commandOpts: Record<string, unknown> | undefined): boolean {
  if (!commandOpts) return false;
  return Boolean(
    commandOpts.emitBaseframe || commandOpts.taskId || commandOpts.intent || commandOpts.output,
  );
}

function isMissionProofJsonWriteOpts(commandOpts: Record<string, unknown> | undefined): boolean {
  if (!commandOpts || typeof commandOpts.write !== 'string') return false;
  return commandOpts.write.trim().toLowerCase().endsWith('.json');
}
