import type { ReviewReport } from '../types/review.js';
import { escapeMarkdownText, markdownInlineCode } from '../core/markdownSafety.js';

const MAX_CHANGED_FILES = 50;
const MAX_CYCLES = 20;
const MAX_RISKY_FUNCTIONS = 30;
const MAX_DEPENDENCY_CHANGES_PER_MANIFEST = 30;

export function reportReviewMarkdown(report: ReviewReport): void {
  const lines: string[] = ['# PR Review', ''];
  if (!report.available) {
    lines.push(`> ${escapeSingleLine(report.reason ?? 'Review unavailable.')}`);
    console.log(lines.join('\n'));
    return;
  }
  appendReviewHeader(lines, report);
  appendReviewSummary(lines, report);
  appendReviewChangedFiles(lines, report);
  appendReviewCycles(lines, report);
  appendReviewRiskyFunctions(lines, report);
  appendReviewDependencyChanges(lines, report);
  console.log(lines.join('\n'));
}

function appendReviewHeader(lines: string[], report: ReviewReport): void {
  const verdictBadge =
    report.verdict === 'block' ? '🚫 BLOCK' : report.verdict === 'review' ? '👀 REVIEW' : '✅ OK';
  const baseRef = escapeSingleLine(report.base.ref);
  const baseSha = escapeSingleLine(report.base.resolvedSha?.slice(0, 7) ?? '?');
  const headRef = escapeSingleLine(report.head.ref);
  const headSha = escapeSingleLine(report.head.resolvedSha?.slice(0, 7) ?? '?');
  lines.push(
    `_base **${baseRef}** (${baseSha}) → head **${headRef}** (${headSha})_`,
    '',
    `**Verdict:** ${verdictBadge}`,
    '',
  );
}

function appendReviewSummary(lines: string[], report: ReviewReport): void {
  if (report.summary.length === 0) return;
  for (const s of report.summary) lines.push(`- ${escapeSingleLine(s)}`);
  lines.push('');
}

function appendReviewChangedFiles(lines: string[], report: ReviewReport): void {
  if (report.changedFiles.length === 0) return;
  lines.push('## Changed files', '');
  lines.push('| File | Status | Risk | CC | ΔCC |');
  lines.push('| --- | --- | ---: | ---: | ---: |');
  for (const f of report.changedFiles.slice(0, MAX_CHANGED_FILES)) {
    const risk = f.riskScore !== null ? f.riskScore.toFixed(1) : '-';
    const cc = f.cyclomaticComplexity !== null ? String(f.cyclomaticComplexity) : '-';
    const dcc = f.cyclomaticDelta === null ? '-' : signed(f.cyclomaticDelta);
    lines.push(
      `| ${inlineCodeCell(f.relativePath)} | ${escapeSingleLine(f.status)} | ${risk} | ${cc} | ${dcc} |`,
    );
  }
  if (report.changedFiles.length > MAX_CHANGED_FILES) {
    lines.push('', `_... and ${report.changedFiles.length - MAX_CHANGED_FILES} more files_`);
  }
  lines.push('');
}

function appendReviewCycles(lines: string[], report: ReviewReport): void {
  if (report.newCycles.length === 0) return;
  lines.push('## New / expanded import cycles', '');
  for (const c of report.newCycles.slice(0, MAX_CYCLES)) {
    lines.push(
      `- **${escapeSingleLine(c.classification)}** (${c.size} files): ${c.files.map((f) => inlineCodeCell(f)).join(' → ')}`,
    );
  }
  if (report.newCycles.length > MAX_CYCLES) {
    lines.push('', `_... and ${report.newCycles.length - MAX_CYCLES} more cycle(s)_`);
  }
  lines.push('');
}

function appendReviewRiskyFunctions(lines: string[], report: ReviewReport): void {
  if (report.riskyFunctions.length === 0) return;
  lines.push('## Risky functions', '');
  lines.push('| Function | File | CC | Reason | Δ from base |');
  lines.push('| --- | --- | ---: | --- | --- |');
  for (const fn of report.riskyFunctions.slice(0, MAX_RISKY_FUNCTIONS)) {
    const baseInfo = fn.baseCc === null ? 'new' : `${fn.baseCc} → ${fn.cyclomaticComplexity}`;
    lines.push(
      `| ${inlineCodeCell(fn.name)} | ${inlineCodeCell(fn.file)}:L${fn.line} | ${fn.cyclomaticComplexity} | ${escapeSingleLine(fn.reason)} | ${baseInfo} |`,
    );
  }
  if (report.riskyFunctions.length > MAX_RISKY_FUNCTIONS) {
    lines.push(
      '',
      `_... and ${report.riskyFunctions.length - MAX_RISKY_FUNCTIONS} more risky function(s)_`,
    );
  }
  lines.push('');
}

function appendReviewDependencyChanges(lines: string[], report: ReviewReport): void {
  if (report.dependencyChanges.length === 0) return;
  lines.push('## Dependency changes', '');
  for (const d of report.dependencyChanges) {
    const wsLabel = d.workspace ? ` (${escapeSingleLine(d.workspace)})` : '';
    lines.push(`### ${inlineCodeCell(d.manifestFile)}${wsLabel}`, '');
    const entries = [
      ...d.added.map(
        (a) => `- ➕ ${inlineCodeCell(`${a.name}@${a.version}`)} (${escapeSingleLine(a.kind)})`,
      ),
      ...d.removed.map(
        (r) => `- ➖ ${inlineCodeCell(`${r.name}@${r.version}`)} (${escapeSingleLine(r.kind)})`,
      ),
      ...d.bumped.map(
        (b) =>
          `- 🔄 ${inlineCodeCell(b.name)}: ${inlineCodeCell(b.from)} → ${inlineCodeCell(b.to)} (${escapeSingleLine(b.kind)})`,
      ),
    ];
    for (const entry of entries.slice(0, MAX_DEPENDENCY_CHANGES_PER_MANIFEST)) {
      lines.push(entry);
    }
    if (entries.length > MAX_DEPENDENCY_CHANGES_PER_MANIFEST) {
      lines.push(
        '',
        `_... and ${entries.length - MAX_DEPENDENCY_CHANGES_PER_MANIFEST} more dependency change(s)_`,
      );
    }
    lines.push('');
  }
}

function escapeSingleLine(value: string): string {
  return escapeMarkdownText(value)
    .replace(/\r?\n|\r/g, ' ')
    .replace(/\|/g, '\\|');
}

function inlineCodeCell(value: string): string {
  return markdownInlineCode(value.replace(/\r?\n|\r/g, ' ').replace(/\|/g, '\\|'));
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}
