import type { AnalysisReport } from '../types.js';
import type { ReportControlsMetadata } from '../core/reportScope.js';
import { escapeMarkdownText } from '../core/markdownSafety.js';

const MAX_LANGUAGES = 10;

export function reportAnalysisMarkdown(
  report: AnalysisReport,
  reportControls?: ReportControlsMetadata,
): void {
  const lines: string[] = [];

  lines.push('# ProjScan Project Report');
  lines.push('');
  appendReportControlsMarkdown(lines, reportControls);
  lines.push('## Project');
  lines.push('');
  lines.push(`| Field | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Language | ${escapeTableCell(report.languages.primary)} |`);

  const frameworks = report.frameworks.frameworks.map((f) => escapeTableCell(f.name)).join(', ');
  if (frameworks) lines.push(`| Frameworks | ${frameworks} |`);

  if (report.dependencies) {
    lines.push(
      `| Dependencies | ${report.dependencies.totalDependencies} prod, ${report.dependencies.totalDevDependencies} dev |`,
    );
  }
  lines.push(`| Files | ${report.scan.totalFiles} |`);
  lines.push(`| Scan Time | ${report.scan.scanDurationMs.toFixed(0)}ms |`);

  const langs = Object.values(report.languages.languages).sort((a, b) => b.fileCount - a.fileCount);
  if (langs.length > 0) {
    lines.push('');
    lines.push('## Languages');
    lines.push('');
    lines.push('| Language | Files | % |');
    lines.push('| --- | --- | --- |');
    for (const lang of langs.slice(0, MAX_LANGUAGES)) {
      lines.push(
        `| ${escapeTableCell(lang.name)} | ${lang.fileCount} | ${lang.percentage.toFixed(1)}% |`,
      );
    }
    if (langs.length > MAX_LANGUAGES) {
      lines.push('', `_... and ${langs.length - MAX_LANGUAGES} more language(s)_`);
    }
  }

  if (report.issues.length > 0) {
    lines.push('');
    lines.push('## Issues');
    lines.push('');
    for (const issue of report.issues) {
      const icon = issue.severity === 'error' ? '❌' : issue.severity === 'warning' ? '⚠️' : 'ℹ️';
      lines.push(
        `- ${icon} **${sanitizeIssueText(issue.title)}**: ${sanitizeIssueText(issue.description)}`,
      );
    }
  }

  console.log(lines.join('\n'));
}

function escapeTableCell(value: string): string {
  return escapeMarkdownText(value)
    .replace(/\r?\n|\r/g, ' ')
    .replace(/\|/g, '\\|');
}

function sanitizeIssueText(value: string): string {
  return value.replace(/\r?\n|\r/g, ' ').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function appendReportControlsMarkdown(
  lines: string[],
  reportControls: ReportControlsMetadata | undefined,
): void {
  if (!reportControls) return;
  lines.push(
    `> Report controls: active; scopes: ${reportControls.scopeCount}; path redaction: ${reportControls.redactPaths ? (reportControls.pathLabelFormat ?? 'enabled') : 'disabled'}.`,
  );
  lines.push('');
}
