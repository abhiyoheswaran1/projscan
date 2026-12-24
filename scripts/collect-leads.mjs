#!/usr/bin/env node
/**
 * Baseframe Verification Suite — Public User & Lead Collector (Task 2)
 *
 * Collects strictly PUBLIC signals across the five Baseframe Labs packages:
 *  - Weekly npm downloads per package
 *  - GitHub stargazers
 *  - Public issue and pull request authors
 *  - Public repositories referencing the packages in package.json or workflow files
 *
 * Privacy & Policy Guardrails:
 *  - Public APIs only. Never harvests emails, private repos, or non-public data.
 *  - Never contacts anyone.
 *  - Default output `leads.csv` is git-ignored and must never be committed.
 *
 * Usage:
 *   node scripts/collect-leads.mjs [--out leads.csv] [--json-summary]
 *   GITHUB_TOKEN=... node scripts/collect-leads.mjs   # enables GitHub code search & higher rate limits
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OWNER = 'abhiyoheswaran1';

export const SUITE_TOOLS = [
  { tool: 'projscan', npmPackages: ['projscan'], repo: 'projscan' },
  { tool: 'agentloopkit', npmPackages: ['agentloopkit'], repo: 'AgentLoopKit' },
  { tool: 'agentflight', npmPackages: ['agentflight'], repo: 'AgentFlight' },
  { tool: 'veriskit', npmPackages: ['veriskit', 'veriskit-mcp'], repo: 'veris' },
  { tool: 'tokentrace', npmPackages: ['tokentrace'], repo: 'tokentrace' },
];

export const EVIDENCE_SCORES = {
  workflow_reference: { score: 100, strength: 'high' },
  package_json_reference: { score: 90, strength: 'high' },
  pr_author: { score: 80, strength: 'high' },
  issue_author: { score: 70, strength: 'medium' },
  fork: { score: 50, strength: 'medium' },
  stargazer: { score: 30, strength: 'low' },
};

export const CSV_COLUMNS = [
  'evidence_strength',
  'evidence_score',
  'evidence_type',
  'company',
  'person',
  'profile_link',
  'tool',
  'evidence_link',
  'weekly_npm_downloads',
];

const IGNORED_LOGINS = new Set([
  OWNER.toLowerCase(),
  'dependabot[bot]',
  'github-actions[bot]',
  'renovate[bot]',
  'codecov[bot]',
  'vercel[bot]',
  'ghost',
]);

export function isIgnoredLogin(login) {
  if (!login || typeof login !== 'string') return true;
  const normalized = login.trim().toLowerCase();
  if (!normalized) return true;
  if (IGNORED_LOGINS.has(normalized)) return true;
  if (normalized.endsWith('[bot]')) return true;
  return false;
}

export function cleanCompany(company) {
  if (!company || typeof company !== 'string') return '';
  return company.trim().replace(/^@/, '').replace(/\s+/g, ' ');
}

export function escapeCsvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const str = /^[\t\r ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatLeadsCsv(leads) {
  const sorted = sortLeadsByEvidence(leads);
  const lines = [CSV_COLUMNS.join(',')];
  for (const lead of sorted) {
    const row = [
      lead.evidenceStrength,
      lead.evidenceScore,
      lead.evidenceType,
      lead.company ?? '',
      lead.person ?? '',
      lead.profileLink ?? '',
      lead.tool ?? '',
      lead.evidenceLink ?? '',
      lead.weeklyNpmDownloads ?? '',
    ].map(escapeCsvCell);
    lines.push(row.join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function sortLeadsByEvidence(leads) {
  return [...leads].sort((a, b) => {
    if (b.evidenceScore !== a.evidenceScore) return b.evidenceScore - a.evidenceScore;
    if (Boolean(b.company) !== Boolean(a.company)) return b.company ? 1 : -1;
    const toolCmp = String(a.tool ?? '').localeCompare(String(b.tool ?? ''));
    if (toolCmp !== 0) return toolCmp;
    return String(a.person ?? '').localeCompare(String(b.person ?? ''));
  });
}

export function deduplicateLeads(rawLeads) {
  const byKey = new Map();
  for (const lead of rawLeads) {
    const key = `${String(lead.profileLink).toLowerCase()}|${lead.tool}|${lead.evidenceType}|${lead.evidenceLink}`;
    const existing = byKey.get(key);
    if (!existing || lead.evidenceScore > existing.evidenceScore) {
      byKey.set(key, lead);
    }
  }
  return sortLeadsByEvidence([...byKey.values()]);
}

export function buildLeadRecord({
  evidenceType,
  company = '',
  person,
  profileLink,
  tool,
  evidenceLink,
  weeklyNpmDownloads = 0,
}) {
  const meta = EVIDENCE_SCORES[evidenceType] ?? { score: 10, strength: 'low' };
  return {
    evidenceStrength: meta.strength,
    evidenceScore: meta.score,
    evidenceType,
    company: cleanCompany(company),
    person: String(person ?? '').trim(),
    profileLink: String(profileLink ?? '').trim(),
    tool: String(tool ?? '').trim(),
    evidenceLink: String(evidenceLink ?? '').trim(),
    weeklyNpmDownloads: Number.isFinite(weeklyNpmDownloads) ? weeklyNpmDownloads : 0,
  };
}

async function fetchJson(url, headers = {}, fetchImpl = fetch) {
  const response = await fetchImpl(url, { headers });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} for ${url}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function fetchWeeklyNpmDownloads(pkgName, fetchImpl = fetch) {
  const url = `https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(pkgName)}`;
  try {
    const data = await fetchJson(url, { Accept: 'application/json' }, fetchImpl);
    return typeof data?.downloads === 'number' ? data.downloads : 0;
  } catch {
    return 0;
  }
}

function githubHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'baseframe-suite-lead-collector',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchPublicUserProfile(login, headers, cache, fetchImpl = fetch) {
  const key = login.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  try {
    const data = await fetchJson(
      `https://api.github.com/users/${encodeURIComponent(login)}`,
      headers,
      fetchImpl,
    );
    // Explicitly read ONLY public non-contact profile metadata (never email).
    const profile = {
      login: data?.login ?? login,
      name: typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : login,
      company: cleanCompany(data?.company),
      profileLink: typeof data?.html_url === 'string' ? data.html_url : `https://github.com/${login}`,
    };
    cache.set(key, profile);
    return profile;
  } catch {
    const fallback = {
      login,
      name: login,
      company: '',
      profileLink: `https://github.com/${login}`,
    };
    cache.set(key, fallback);
    return fallback;
  }
}

export async function collectSuiteLeads({
  token = process.env.GITHUB_TOKEN ?? '',
  fetchImpl = fetch,
  tools = SUITE_TOOLS,
} = {}) {
  const headers = githubHeaders(token);
  const warnings = [];
  const downloadsByPackage = {};
  const downloadsByTool = {};
  const userCache = new Map();
  const rawLeads = [];

  // 1. Weekly npm downloads per package
  for (const entry of tools) {
    let toolTotal = 0;
    for (const pkg of entry.npmPackages) {
      const count = await fetchWeeklyNpmDownloads(pkg, fetchImpl);
      downloadsByPackage[pkg] = count;
      toolTotal += count;
    }
    downloadsByTool[entry.tool] = toolTotal;
  }

  // 2. GitHub stargazers, issue/PR authors, forks, and public code references
  for (const entry of tools) {
    const repoPath = `${OWNER}/${entry.repo}`;
    const toolDownloads = downloadsByTool[entry.tool] ?? 0;

    // 2a. Stargazers
    try {
      const stargazers = await fetchJson(
        `https://api.github.com/repos/${repoPath}/stargazers?per_page=100`,
        headers,
        fetchImpl,
      );
      if (Array.isArray(stargazers)) {
        for (const user of stargazers) {
          if (isIgnoredLogin(user?.login)) continue;
          const profile = await fetchPublicUserProfile(user.login, headers, userCache, fetchImpl);
          rawLeads.push(
            buildLeadRecord({
              evidenceType: 'stargazer',
              company: profile.company,
              person: profile.name,
              profileLink: profile.profileLink,
              tool: entry.tool,
              evidenceLink: `https://github.com/${repoPath}/stargazers`,
              weeklyNpmDownloads: toolDownloads,
            }),
          );
        }
      }
    } catch (err) {
      warnings.push(`stargazers(${repoPath}): ${err.message}`);
    }

    // 2b. Issues & Pull Requests (GitHub /issues returns both issues and PRs)
    try {
      const issues = await fetchJson(
        `https://api.github.com/repos/${repoPath}/issues?state=all&per_page=100`,
        headers,
        fetchImpl,
      );
      if (Array.isArray(issues)) {
        for (const item of issues) {
          const login = item?.user?.login;
          if (isIgnoredLogin(login)) continue;
          const profile = await fetchPublicUserProfile(login, headers, userCache, fetchImpl);
          const evidenceType = item?.pull_request ? 'pr_author' : 'issue_author';
          rawLeads.push(
            buildLeadRecord({
              evidenceType,
              company: profile.company,
              person: profile.name,
              profileLink: profile.profileLink,
              tool: entry.tool,
              evidenceLink: item?.html_url ?? `https://github.com/${repoPath}/issues`,
              weeklyNpmDownloads: toolDownloads,
            }),
          );
        }
      }
    } catch (err) {
      warnings.push(`issues(${repoPath}): ${err.message}`);
    }

    // 2c. Public forks
    try {
      const forks = await fetchJson(
        `https://api.github.com/repos/${repoPath}/forks?per_page=100`,
        headers,
        fetchImpl,
      );
      if (Array.isArray(forks)) {
        for (const fork of forks) {
          const login = fork?.owner?.login;
          if (isIgnoredLogin(login)) continue;
          const profile = await fetchPublicUserProfile(login, headers, userCache, fetchImpl);
          rawLeads.push(
            buildLeadRecord({
              evidenceType: 'fork',
              company: profile.company,
              person: profile.name,
              profileLink: profile.profileLink,
              tool: entry.tool,
              evidenceLink: fork?.html_url ?? `https://github.com/${repoPath}/forks`,
              weeklyNpmDownloads: toolDownloads,
            }),
          );
        }
      }
    } catch (err) {
      warnings.push(`forks(${repoPath}): ${err.message}`);
    }

    // 2d. Public code references in package.json and .github/workflows/ (requires GITHUB_TOKEN)
    if (token) {
      for (const pkg of entry.npmPackages) {
        const queries = [
          {
            evidenceType: 'workflow_reference',
            q: `"${pkg}" path:.github/workflows -user:${OWNER}`,
          },
          {
            evidenceType: 'package_json_reference',
            q: `"${pkg}" filename:package.json -user:${OWNER}`,
          },
        ];
        for (const { evidenceType, q } of queries) {
          try {
            const search = await fetchJson(
              `https://api.github.com/search/code?q=${encodeURIComponent(q)}&per_page=30`,
              headers,
              fetchImpl,
            );
            const items = Array.isArray(search?.items) ? search.items : [];
            for (const item of items) {
              const ownerLogin = item?.repository?.owner?.login;
              if (isIgnoredLogin(ownerLogin)) continue;
              const ownerType = item?.repository?.owner?.type;
              const profile = await fetchPublicUserProfile(
                ownerLogin,
                headers,
                userCache,
                fetchImpl,
              );
              rawLeads.push(
                buildLeadRecord({
                  evidenceType,
                  company: ownerType === 'Organization' ? profile.name || ownerLogin : profile.company,
                  person: profile.name,
                  profileLink: profile.profileLink,
                  tool: entry.tool,
                  evidenceLink: item?.html_url ?? item?.repository?.html_url ?? '',
                  weeklyNpmDownloads: toolDownloads,
                }),
              );
            }
          } catch (err) {
            warnings.push(`code-search(${pkg}/${evidenceType}): ${err.message}`);
          }
        }
      }
    }
  }

  if (!token) {
    warnings.push(
      'GITHUB_TOKEN not set: GitHub requires authentication for /stargazers and /search/code (package.json & workflow references). Run `GITHUB_TOKEN=$(gh auth token) node scripts/collect-leads.mjs` locally to populate all signals.',
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    downloadsByPackage,
    downloadsByTool,
    leads: deduplicateLeads(rawLeads),
    warnings,
  };
}

function parseCliArgs(argv) {
  let outPath = 'leads.csv';
  let jsonSummary = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outPath = argv[i + 1];
      i += 1;
    } else if (arg === '--json-summary') {
      jsonSummary = true;
    }
  }
  return { outPath, jsonSummary };
}

async function main() {
  const { outPath, jsonSummary } = parseCliArgs(process.argv.slice(2));
  const result = await collectSuiteLeads();
  const resolvedOut = path.resolve(process.cwd(), outPath);
  await fs.writeFile(resolvedOut, formatLeadsCsv(result.leads), 'utf8');

  if (jsonSummary) {
    console.log(
      JSON.stringify(
        {
          generatedAt: result.generatedAt,
          outPath: resolvedOut,
          leadCount: result.leads.length,
          downloadsByPackage: result.downloadsByPackage,
          downloadsByTool: result.downloadsByTool,
          warnings: result.warnings,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log('Baseframe Verification Suite — Weekly npm Downloads (last 7 days)');
  for (const [pkg, count] of Object.entries(result.downloadsByPackage)) {
    console.log(`  ${pkg.padEnd(16)} ${count}`);
  }
  console.log(`\nWrote ${result.leads.length} public lead row(s) to ${resolvedOut}`);
  if (result.warnings.length > 0) {
    console.log('\nNotes:');
    for (const warning of result.warnings) {
      console.log(`  - ${warning}`);
    }
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(`collect-leads failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
