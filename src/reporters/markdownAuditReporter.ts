import type { AuditReport } from '../types.js';
import { escapeMarkdownText } from '../core/markdownSafety.js';

export function reportAuditMarkdown(report: AuditReport): void {
  const lines: string[] = [];
  lines.push('# Vulnerability Audit');
  lines.push('');
  if (!report.available) {
    lines.push(`_${escapeTableText(report.reason ?? 'audit unavailable')}_`);
    console.log(lines.join('\n'));
    return;
  }

  const s = report.summary;
  const total = s.critical + s.high + s.moderate + s.low + s.info;
  lines.push(
    `**${total}** findings - ${s.critical} critical · ${s.high} high · ${s.moderate} moderate · ${s.low} low · ${s.info} info`,
  );
  lines.push('');

  if (report.findings.length === 0) {
    lines.push('_No known vulnerabilities._');
    console.log(lines.join('\n'));
    return;
  }

  lines.push('| Severity | Package | Title | Fix |');
  lines.push('| --- | --- | --- | --- |');
  for (const f of report.findings) {
    const safeTitle = escapeTableText(f.title);
    const safeUrl = sanitizeAuditUrl(f.url);
    const title = safeUrl ? `[${safeTitle}](${safeUrl})` : safeTitle;
    lines.push(
      `| ${escapeTableText(f.severity)} | \`${escapeTableText(f.name)}\` | ${title} | ${f.fixAvailable ? 'yes' : 'no'} |`,
    );
  }

  console.log(lines.join('\n'));
}

function escapeTableText(value: string): string {
  return escapeMarkdownText(value)
    .replace(/\r?\n|\r/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function sanitizeAuditUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return parsed.href
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\|/g, '%7C')
    .replace(/\s+/g, '%20');
}
