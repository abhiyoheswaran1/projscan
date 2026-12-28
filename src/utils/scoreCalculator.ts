import type { Issue, HealthScore, IssueSeverity, ScoreBreakdown, ScoreSeverityBreakdown } from '../types.js';

const BASE_SCORE = 100;
const ERROR_WEIGHT = 20;
const WARNING_WEIGHT = 10;
const WARNING_PENALTY_CAP = 25;
const INFO_FIRST_WEIGHT = 3;
const INFO_REPEAT_WEIGHT = 1;
const INFO_PENALTY_CAP = 15;

const SEVERITY_WEIGHTS: Record<IssueSeverity, number> = {
  error: ERROR_WEIGHT,
  warning: WARNING_WEIGHT,
  info: INFO_FIRST_WEIGHT,
};

const PARAMETERIZED_RULE_PREFIXES = [
  'unused-exports-',
  'unused-dependency-',
  'python-unused-dependency-',
  'dead-file-',
  'cycle-detected-',
  'dep-risk-',
  'python-dep-risk-',
  'audit-',
  'cross-package-import-',
  'supply-chain-',
  'secret-',
  'large-',
];

/**
 * Calculate a project health score (0–100) and letter grade from detected issues.
 *
 * Deductions (Option A):
 *   error   → -20 points each (uncapped)
 *   warning → -10 points each, capped at -25 total
 *   info    → -3 for the first finding of a rule family, -1 per repeat, capped at -15 total
 *
 * Because warning + info penalties are capped at 40 total (25 + 15),
 * any error-free project scores >= 60 (Grade D or better). Grade F (< 60)
 * is strictly reserved for projects with at least one error.
 *
 * Grade thresholds:
 *   A  90–100
 *   B  80–89
 *   C  70–79
 *   D  60–69
 *   F  < 60
 */
export function calculateScore(issues: Issue[]): HealthScore {
  const errors = countSeverity(issues, 'error');
  const warnings = countSeverity(issues, 'warning');
  const infos = countSeverity(issues, 'info');

  const errorPenalty = errors * ERROR_WEIGHT;
  const warningRawPenalty = warnings * WARNING_WEIGHT;
  const warningPenalty = Math.min(WARNING_PENALTY_CAP, warningRawPenalty);

  const infoCosts = computeInfoIssueCosts(issues);
  const infoPenalty = Math.min(INFO_PENALTY_CAP, infoCosts.total);

  const uncappedPenalty = errorPenalty + warningPenalty + infoPenalty;
  const totalPenalty = Math.min(BASE_SCORE, uncappedPenalty);
  const score = Math.max(0, BASE_SCORE - uncappedPenalty);
  const grade = gradeForScore(score);

  const scoreBreakdown: ScoreBreakdown = {
    baseScore: BASE_SCORE,
    finalScore: score,
    grade,
    totalPenalty,
    uncappedPenalty,
    bySeverity: {
      error: { count: errors, weight: ERROR_WEIGHT, penalty: errorPenalty },
      warning: withOptionalCap(
        { count: warnings, weight: WARNING_WEIGHT, penalty: warningPenalty },
        warningRawPenalty,
        WARNING_PENALTY_CAP,
      ),
      info: withOptionalCap(
        { count: infos, weight: INFO_FIRST_WEIGHT, penalty: infoPenalty },
        infoCosts.total,
        INFO_PENALTY_CAP,
      ),
    },
    byCategory: categoryBreakdown(issues, infoCosts.perIssue),
  };

  return {
    score,
    grade,
    errors,
    warnings,
    infos,
    scoreBreakdown,
  };
}

function ruleFamilyOf(issueId: string): string {
  for (const prefix of PARAMETERIZED_RULE_PREFIXES) {
    if (issueId.startsWith(prefix)) return prefix.slice(0, -1);
  }
  if (/-\d+$/.test(issueId)) return issueId.replace(/-\d+$/, '');
  return issueId;
}

function computeInfoIssueCosts(issues: Issue[]): {
  total: number;
  perIssue: Map<number, number>;
} {
  const seenFamilies = new Set<string>();
  const perIssue = new Map<number, number>();
  let total = 0;

  for (let i = 0; i < issues.length; i++) {
    const issue = issues[i];
    if (issue.severity !== 'info') continue;
    const family = ruleFamilyOf(issue.id);
    const cost = seenFamilies.has(family) ? INFO_REPEAT_WEIGHT : INFO_FIRST_WEIGHT;
    seenFamilies.add(family);
    perIssue.set(i, cost);
    total += cost;
  }

  return { total, perIssue };
}

function withOptionalCap(
  entry: ScoreSeverityBreakdown,
  rawPenalty: number,
  cap: number,
): ScoreSeverityBreakdown {
  return rawPenalty > cap ? { ...entry, cap } : entry;
}

function countSeverity(issues: Issue[], severity: IssueSeverity): number {
  return issues.filter((issue) => issue.severity === severity).length;
}

function gradeForScore(score: number): HealthScore['grade'] {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

function categoryBreakdown(
  issues: Issue[],
  infoCosts: Map<number, number>,
): ScoreBreakdown['byCategory'] {
  const categories = new Map<string, { count: number; penalty: number }>();
  for (let i = 0; i < issues.length; i++) {
    const issue = issues[i];
    const category = issue.category || 'uncategorized';
    const current = categories.get(category) ?? { count: 0, penalty: 0 };
    current.count += 1;
    const weight =
      issue.severity === 'info'
        ? (infoCosts.get(i) ?? INFO_FIRST_WEIGHT)
        : Object.hasOwn(SEVERITY_WEIGHTS, issue.severity)
          ? SEVERITY_WEIGHTS[issue.severity]
          : 0;
    current.penalty += weight;
    categories.set(category, current);
  }
  return [...categories.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, value]) => ({ category, ...value }));
}

const GRADE_COLORS: Record<HealthScore['grade'], string> = {
  A: 'brightgreen',
  B: 'green',
  C: 'yellow',
  D: 'orange',
  F: 'red',
};

export function badgeUrl(grade: HealthScore['grade']): string {
  const color = GRADE_COLORS[grade];
  return `https://img.shields.io/badge/projscan-${grade}-${color}`;
}

export function badgeMarkdown(grade: HealthScore['grade']): string {
  return `[![projscan health](${badgeUrl(grade)})](https://github.com/abhiyoheswaran1/projscan)`;
}
