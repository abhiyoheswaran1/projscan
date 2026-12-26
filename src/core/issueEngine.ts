import fs from 'node:fs/promises';
import type { FileEntry, Issue, ProjscanConfig } from '../types.js';
import { check as eslintCheck } from '../analyzers/eslintCheck.js';
import { check as prettierCheck } from '../analyzers/prettierCheck.js';
import { check as testCheck } from '../analyzers/testCheck.js';
import { check as architectureCheck } from '../analyzers/architectureCheck.js';
import { check as dependencyRiskCheck } from '../analyzers/dependencyRiskCheck.js';
import { check as securityCheck } from '../analyzers/securityCheck.js';
import { check as supplyChainCheck } from '../analyzers/supplyChainCheck.js';
import { check as unusedDependencyCheck } from '../analyzers/unusedDependencyCheck.js';
import { check as deadCodeCheck } from '../analyzers/deadCodeCheck.js';
import { check as cycleCheck } from '../analyzers/cycleCheck.js';
import { check as crossPackageImportCheck } from '../analyzers/crossPackageImportCheck.js';
import { previewSuggestionForIssue } from './fixSuggest.js';
import { check as pythonTestCheck } from '../analyzers/pythonTestCheck.js';
import { check as pythonLinterCheck } from '../analyzers/pythonLinterCheck.js';
import { check as pythonDependencyRiskCheck } from '../analyzers/pythonDependencyRiskCheck.js';
import { check as pythonUnusedDependencyCheck } from '../analyzers/pythonUnusedDependencyCheck.js';
import { loadMemory, recordRun, saveMemory } from './memory.js';
import { buildCodeGraph, type CodeGraph } from './codeGraph.js';
import { computeDataflow } from './dataflow.js';
import { buildSemanticGraph } from './semanticGraph.js';
import {
  loadPlugins,
  runAnalyzerPlugins,
  pluginsEnabled,
  type PluginAnalyzerContext,
} from './plugins.js';
import { applyConfigToIssues, loadConfig } from '../utils/config.js';
import { isRuleDisabled } from '../utils/configIssueRules.js';
import type { DataflowReport, SemanticGraphReport } from '../types.js';
import type { InlineRuleSuppression } from '../types/config.js';

const SCAN_ENV_VALUES_ENV = 'PROJSCAN_SCAN_ENV_VALUES';

type Checker = (rootPath: string, files: FileEntry[]) => Promise<Issue[]>;

export interface IssueCollectionOptions {
  scanEnvValues?: boolean;
  useConfig?: boolean;
  disableRules?: string[];
}

const checkers: Checker[] = [
  eslintCheck,
  prettierCheck,
  testCheck,
  architectureCheck,
  dependencyRiskCheck,
  supplyChainCheck,
  unusedDependencyCheck,
  deadCodeCheck,
  // 0.13.0: lift Tarjan-detected import cycles into doctor's issue list.
  // Builds the graph via the cache, so repeated runs in a session amortize.
  cycleCheck,
  // 0.14.0: cross-package import policy. No-op unless the user configured
  // `monorepo.importPolicy` in .projscanrc and the repo is a monorepo.
  crossPackageImportCheck,
  // Python analyzers - each early-exits on zero .py files so JS/TS repos
  // see zero new issues.
  pythonTestCheck,
  pythonLinterCheck,
  pythonDependencyRiskCheck,
  pythonUnusedDependencyCheck,
];

export async function collectIssues(
  rootPath: string,
  files: FileEntry[],
  options: IssueCollectionOptions = {},
): Promise<Issue[]> {
  const scanEnvValues = await shouldScanEnvValues(rootPath, options);
  const results = await Promise.all([
    ...checkers.map((check) => check(rootPath, files)),
    securityCheck(rootPath, files, { scanEnvValues }),
  ]);
  let issues = results.flat();

  const inlineSuppressions = await loadInlineSuppressions(files, issues);
  if (Object.keys(inlineSuppressions).length > 0) {
    issues = applyConfigToIssues(issues, { inlineSuppressions });
  }

  // 1.10+ — fold in issues from loaded analyzer plugins. No-op unless
  // PROJSCAN_PLUGINS_PREVIEW=1 is set; loadPlugins() short-circuits to []
  // when the env flag is off, so users who haven't opted into the preview
  // pay zero cost.
  if (pluginsEnabled()) {
    const plugins = await loadPlugins(rootPath);
    if (plugins.length > 0) {
      const pluginIssues = await runAnalyzerPlugins(
        plugins,
        rootPath,
        files,
        createPluginAnalyzerContext(rootPath, files),
      );
      issues.push(...pluginIssues);
    }
  }

  // Sort by severity: error > warning > info
  const severityOrder: Record<string, number> = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3));

  // 0.14.0: attach a one-line `suggestedAction` to each issue when the
  // fix-suggest registry has a template. Cheap (synchronous projection,
  // no IO); agents calling projscan_doctor see actionable hints inline
  // and can call projscan_fix_suggest for the full structured prompt.
  for (const issue of issues) {
    const preview = previewSuggestionForIssue(issue);
    if (preview) issue.suggestedAction = preview;
  }

  // 1.5.0: Project Memory. Record this run's issue ids so projscan can
  // surface "stable across N runs" suggestions on future invocations.
  // Best-effort: any disk failure here is swallowed and does not affect
  // the returned issues. Await it so callers do not race hidden memory writes
  // during temp-root cleanup or MCP request shutdown.
  await recordRunInMemory(rootPath, issues, options.disableRules);

  return issues;
}

async function loadInlineSuppressions(
  files: FileEntry[],
  issues: Issue[],
): Promise<Record<string, InlineRuleSuppression[]>> {
  const filesByPath = new Map(files.map((file) => [file.relativePath, file]));
  const issueFiles = new Set(
    issues.flatMap((issue) => (issue.locations ?? []).map((location) => location.file)),
  );
  const suppressions: Record<string, InlineRuleSuppression[]> = {};
  await Promise.all(
    [...issueFiles].map(async (relativePath) => {
      const file = filesByPath.get(relativePath);
      if (!file) return;
      const entries = await readInlineSuppressions(file.absolutePath).catch(() => []);
      if (entries.length > 0) suppressions[relativePath] = entries;
    }),
  );
  return suppressions;
}

async function readInlineSuppressions(filePath: string): Promise<InlineRuleSuppression[]> {
  const content = await fs.readFile(filePath, 'utf-8');
  return content.split(/\r?\n/).flatMap((line, index) => inlineSuppressionForLine(line, index + 1));
}

function inlineSuppressionForLine(line: string, lineNumber: number): InlineRuleSuppression[] {
  const marker = 'projscan-ignore-line';
  const markerIndex = line.indexOf(marker);
  if (markerIndex < 0) return [];
  const rest = line.slice(markerIndex + marker.length).trim();
  const [rulesPart, reasonPart] = rest.split(/\s+--\s+/, 2);
  const rules = (rulesPart ?? '')
    .split(/[,\s]+/)
    .map((rule) => rule.trim())
    .filter(Boolean);
  if (rules.length === 0) return [];
  return [
    {
      line: lineNumber,
      rules,
      ...(reasonPart?.trim() ? { reason: reasonPart.trim() } : {}),
    },
  ];
}

async function shouldScanEnvValues(
  rootPath: string,
  options: IssueCollectionOptions,
): Promise<boolean> {
  if (options.scanEnvValues === true || process.env[SCAN_ENV_VALUES_ENV] === '1') return true;
  if (options.useConfig === false) return false;
  const config = await loadConfig(rootPath).catch(() => ({ config: {} as ProjscanConfig }));
  return config.config.scan?.scanEnvValues === true;
}

function createPluginAnalyzerContext(rootPath: string, files: FileEntry[]): PluginAnalyzerContext {
  let codeGraphPromise: Promise<CodeGraph> | undefined;
  let semanticGraphPromise: Promise<SemanticGraphReport> | undefined;
  let dataflowPromise: Promise<DataflowReport> | undefined;

  const getCodeGraph = () => {
    codeGraphPromise ??= buildCodeGraph(rootPath, files);
    return codeGraphPromise;
  };

  return {
    schemaVersion: 1,
    getCodeGraph,
    getSemanticGraph: () => {
      semanticGraphPromise ??= getCodeGraph().then((graph) => buildSemanticGraph(graph));
      return semanticGraphPromise;
    },
    getDataflow: () => {
      dataflowPromise ??= getCodeGraph().then((graph) =>
        computeDataflow(graph, { sources: [], sinks: [] }),
      );
      return dataflowPromise;
    },
  };
}

/**
 * 1.5.0 — best-effort memory recording. Loads the on-disk memory, folds in
 * this run's rule ids, and persists. Errors are swallowed; the analyzer
 * pipeline never fails because of memory.
 */
async function recordRunInMemory(
  rootPath: string,
  issues: Issue[],
  disableRules?: string[],
): Promise<void> {
  try {
    const memory = await loadMemory(rootPath);
    const ids = issues.map((i) => i.id).filter((id): id is string => typeof id === 'string');
    const disabled = disableRules ?? [];
    const suppressedIds = new Set<string>();
    for (const rule of disabled) {
      if (typeof rule === 'string' && !rule.endsWith('*')) suppressedIds.add(rule);
    }
    for (const id of ids) {
      if (isRuleDisabled(id, disabled)) suppressedIds.add(id);
    }
    for (const ruleId of Object.keys(memory.rules)) {
      if (isRuleDisabled(ruleId, disabled)) suppressedIds.add(ruleId);
    }
    recordRun(memory, ids, suppressedIds);
    await saveMemory(rootPath, memory);
  } catch {
    // best-effort
  }
}
