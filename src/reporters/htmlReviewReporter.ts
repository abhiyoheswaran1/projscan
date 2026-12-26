import type { ReviewReport } from '../types/review.js';
import {
  DEFAULT_HTML_LIST_LIMIT,
  escapeHtml,
  htmlShell,
  overflowNoticeHtml,
  signed,
  truncateText,
} from './htmlShared.js';

const ALLOWED_VERDICTS = new Set(['ok', 'review', 'block']);
const ALLOWED_CYCLE_CLASSES = new Set(['new', 'expanded']);
const RISKY_FUNCTIONS_LIMIT = 50;

export function reportReviewHtml(report: ReviewReport): void {
  if (!report.available) {
    console.log(unavailableReviewHtml(report));
    return;
  }
  console.log(htmlShell(`PR Review (${reviewTitleLabel(report)})`, reviewBodyHtml(report)));
}

function unavailableReviewHtml(report: ReviewReport): string {
  return htmlShell(
    'PR Review — unavailable',
    `<h1>PR Review</h1><p class="muted">${escapeHtml(truncateText(report.reason ?? 'Review unavailable.'))}</p>`,
  );
}

function reviewBodyHtml(report: ReviewReport): string {
  const verdictLabel = reviewVerdictLabel(report);
  const verdictClass = ALLOWED_VERDICTS.has(report.verdict) ? report.verdict : 'ok';
  const summaryHtml = report.summary
    .slice(0, DEFAULT_HTML_LIST_LIMIT)
    .map((s) => `<li>${escapeHtml(truncateText(s))}</li>`)
    .join('\n');
  return `
<h1>PR Review</h1>
<div class="card">
<p class="muted">base <code>${escapeHtml(report.base.ref)}</code> (${escapeHtml(report.base.resolvedSha?.slice(0, 7) ?? '?')}) → head <code>${escapeHtml(report.head.ref)}</code> (${escapeHtml(report.head.resolvedSha?.slice(0, 7) ?? '?')})</p>
<p class="verdict-${verdictClass}" style="font-size: 1.4rem; margin: 0.5rem 0;">${verdictLabel}</p>
<ul>${summaryHtml}</ul>
${overflowNoticeHtml(report.summary.length, DEFAULT_HTML_LIST_LIMIT, 'item(s)')}
</div>
<h2>Changed files</h2>
${changedFilesHtml(report)}
${cyclesHtml(report)}
${riskyFunctionsHtml(report)}
${dependencyChangesHtml(report)}
`;
}

function reviewTitleLabel(report: ReviewReport): string {
  return reviewVerdictLabel(report).replace(/[^A-Za-z]/g, '').trim();
}

function reviewVerdictLabel(report: ReviewReport): string {
  if (report.verdict === 'block') return '🚫 BLOCK';
  if (report.verdict === 'review') return '👀 REVIEW';
  return '✅ OK';
}

function changedFilesHtml(report: ReviewReport): string {
  if (report.changedFiles.length === 0) return '<p class="muted">No structural changes.</p>';
  return `<table>
<thead><tr><th>File</th><th>Status</th><th class="right">Risk</th><th class="right">CC</th><th class="right">ΔCC</th></tr></thead>
<tbody>${report.changedFiles
    .slice(0, DEFAULT_HTML_LIST_LIMIT)
    .map(
      (f) =>
        `<tr>
<td><code>${escapeHtml(f.relativePath)}</code></td>
<td class="muted">${escapeHtml(f.status)}</td>
<td class="right">${f.riskScore !== null ? f.riskScore.toFixed(1) : '-'}</td>
<td class="right">${f.cyclomaticComplexity ?? '-'}</td>
<td class="right">${f.cyclomaticDelta === null ? '-' : signed(f.cyclomaticDelta)}</td>
</tr>`,
    )
    .join('\n')}</tbody>
</table>
${overflowNoticeHtml(report.changedFiles.length, DEFAULT_HTML_LIST_LIMIT, 'file(s)')}`;
}

function cyclesHtml(report: ReviewReport): string {
  if (report.newCycles.length === 0) return '';
  return `<h2>New / expanded cycles</h2>
<ul>${report.newCycles
    .slice(0, DEFAULT_HTML_LIST_LIMIT)
    .map((c) => {
      const tagClass = ALLOWED_CYCLE_CLASSES.has(c.classification) ? ` tag-${c.classification}` : '';
      return `<li><span class="tag${tagClass}">${escapeHtml(c.classification)}</span> (${c.size} files): ${c.files.map((f) => `<code>${escapeHtml(f)}</code>`).join(' → ')}</li>`;
    })
    .join('\n')}</ul>
${overflowNoticeHtml(report.newCycles.length, DEFAULT_HTML_LIST_LIMIT, 'cycle(s)')}`;
}

function riskyFunctionsHtml(report: ReviewReport): string {
  if (report.riskyFunctions.length === 0) return '';
  return `<h2>Risky functions</h2>
<table>
<thead><tr><th>Function</th><th>File</th><th class="right">CC</th><th>Reason</th><th>Δ</th></tr></thead>
<tbody>${report.riskyFunctions
    .slice(0, RISKY_FUNCTIONS_LIMIT)
    .map(
      (fn) =>
        `<tr>
<td><code>${escapeHtml(fn.name)}</code></td>
<td><code>${escapeHtml(fn.file)}</code>:L${fn.line}</td>
<td class="right">${fn.cyclomaticComplexity}</td>
<td class="muted">${escapeHtml(truncateText(fn.reason, 300))}</td>
<td>${fn.baseCc === null ? 'new' : `${fn.baseCc} → ${fn.cyclomaticComplexity}`}</td>
</tr>`,
    )
    .join('\n')}</tbody>
</table>
${overflowNoticeHtml(report.riskyFunctions.length, RISKY_FUNCTIONS_LIMIT, 'function(s)')}`;
}

function depChangeItemsHtml(
  items: string[],
  limit: number = DEFAULT_HTML_LIST_LIMIT,
): string[] {
  const sliced = items.slice(0, limit);
  if (items.length > limit) {
    sliced.push(`<li class="muted">… and ${items.length - limit} more</li>`);
  }
  return sliced;
}

function dependencyChangesHtml(report: ReviewReport): string {
  if (report.dependencyChanges.length === 0) return '';
  return `<h2>Dependency changes</h2>${report.dependencyChanges
    .slice(0, DEFAULT_HTML_LIST_LIMIT)
    .map((d) => {
      const items = [
        ...depChangeItemsHtml(
          d.added.map(
            (a) =>
              `<li>➕ <code>${escapeHtml(a.name)}@${escapeHtml(a.version)}</code> <span class="muted">(${escapeHtml(a.kind)})</span></li>`,
          ),
        ),
        ...depChangeItemsHtml(
          d.removed.map(
            (r) =>
              `<li>➖ <code>${escapeHtml(r.name)}@${escapeHtml(r.version)}</code> <span class="muted">(${escapeHtml(r.kind)})</span></li>`,
          ),
        ),
        ...depChangeItemsHtml(
          d.bumped.map(
            (b) =>
              `<li>🔄 <code>${escapeHtml(b.name)}</code>: ${escapeHtml(b.from)} → ${escapeHtml(b.to)} <span class="muted">(${escapeHtml(b.kind)})</span></li>`,
          ),
        ),
      ];
      return `
<h3>${escapeHtml(d.manifestFile)}${d.workspace ? ` <span class="muted">(${escapeHtml(d.workspace)})</span>` : ''}</h3>
<ul>
${items.join('\n')}
</ul>`;
    })
    .join('\n')}
${overflowNoticeHtml(report.dependencyChanges.length, DEFAULT_HTML_LIST_LIMIT, 'manifest(s)')}`;
}
