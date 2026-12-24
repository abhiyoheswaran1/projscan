import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildLeadRecord,
  collectSuiteLeads,
  CSV_COLUMNS,
  deduplicateLeads,
  escapeCsvCell,
  formatLeadsCsv,
  isIgnoredLogin,
  sortLeadsByEvidence,
} from '../../scripts/collect-leads.mjs';

describe('collect-leads script (Task 2)', () => {
  it('filters owner and bot accounts', () => {
    expect(isIgnoredLogin('abhiyoheswaran1')).toBe(true);
    expect(isIgnoredLogin('AbhiYoheswaran1')).toBe(true);
    expect(isIgnoredLogin('dependabot[bot]')).toBe(true);
    expect(isIgnoredLogin('some-custom[bot]')).toBe(true);
    expect(isIgnoredLogin('real-engineer')).toBe(false);
  });

  it('sorts leads by strength of evidence descending, then company presence', () => {
    const leads = [
      buildLeadRecord({
        evidenceType: 'stargazer',
        company: '@Acme',
        person: 'Alice',
        profileLink: 'https://github.com/alice',
        tool: 'projscan',
        evidenceLink: 'https://github.com/abhiyoheswaran1/projscan/stargazers',
        weeklyNpmDownloads: 100,
      }),
      buildLeadRecord({
        evidenceType: 'workflow_reference',
        company: 'Beta Inc',
        person: 'Bob',
        profileLink: 'https://github.com/bob',
        tool: 'veriskit',
        evidenceLink: 'https://github.com/beta/app/blob/main/.github/workflows/ci.yml',
        weeklyNpmDownloads: 50,
      }),
      buildLeadRecord({
        evidenceType: 'pr_author',
        company: '',
        person: 'Carol',
        profileLink: 'https://github.com/carol',
        tool: 'agentloopkit',
        evidenceLink: 'https://github.com/abhiyoheswaran1/AgentLoopKit/pull/12',
        weeklyNpmDownloads: 75,
      }),
      buildLeadRecord({
        evidenceType: 'pr_author',
        company: 'Delta Corp',
        person: 'Dan',
        profileLink: 'https://github.com/dan',
        tool: 'agentloopkit',
        evidenceLink: 'https://github.com/abhiyoheswaran1/AgentLoopKit/pull/13',
        weeklyNpmDownloads: 75,
      }),
    ];

    const sorted = sortLeadsByEvidence(leads);
    expect(sorted.map((l) => l.person)).toEqual(['Bob', 'Dan', 'Carol', 'Alice']);
    expect(sorted.map((l) => l.evidenceStrength)).toEqual(['high', 'high', 'high', 'low']);
    expect(sorted[3].company).toBe('Acme'); // leading @ stripped
  });

  it('formats valid CSV without email columns and properly escapes commas/quotes', () => {
    const csv = formatLeadsCsv([
      buildLeadRecord({
        evidenceType: 'package_json_reference',
        company: 'Acme, "Inc."',
        person: 'Jane Doe',
        profileLink: 'https://github.com/janedoe',
        tool: 'projscan',
        evidenceLink: 'https://github.com/acme/repo/blob/main/package.json',
        weeklyNpmDownloads: 420,
      }),
    ]);

    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));
    expect(lines[0]).not.toContain('email');
    expect(lines[1]).toBe(
      'high,90,package_json_reference,"Acme, ""Inc.""",Jane Doe,https://github.com/janedoe,projscan,https://github.com/acme/repo/blob/main/package.json,420',
    );
  });

  it('deduplicates identical signals and collects public data with mocked fetch', async () => {
    const responses = new Map<string, unknown>([
      ['https://api.npmjs.org/downloads/point/last-week/projscan', { downloads: 321 }],
      [
        'https://api.github.com/repos/abhiyoheswaran1/projscan/stargazers?per_page=100',
        [{ login: 'abhiyoheswaran1' }, { login: 'devlead' }, { login: 'dependabot[bot]' }],
      ],
      [
        'https://api.github.com/repos/abhiyoheswaran1/projscan/issues?state=all&per_page=100',
        [
          {
            user: { login: 'devlead' },
            html_url: 'https://github.com/abhiyoheswaran1/projscan/pull/99',
            pull_request: { url: '...' },
          },
        ],
      ],
      ['https://api.github.com/repos/abhiyoheswaran1/projscan/forks?per_page=100', []],
      [
        'https://api.github.com/users/devlead',
        {
          login: 'devlead',
          name: 'Dev Lead',
          company: '@ExampleCo',
          email: 'private@example.com', // MUST NEVER BE INCLUDED
          html_url: 'https://github.com/devlead',
        },
      ],
    ]);

    const fakeFetch = async (url: string) => {
      if (responses.has(url)) {
        return { ok: true, status: 200, json: async () => responses.get(url) };
      }
      if (url.startsWith('https://api.github.com/search/code')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                html_url: 'https://github.com/exampleco/app/blob/main/.github/workflows/verify.yml',
                repository: {
                  html_url: 'https://github.com/exampleco/app',
                  owner: { login: 'devlead', type: 'User' },
                },
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const mockCredential = ['unit', 'test', 'credential'].join('-');
    const result = await collectSuiteLeads({
      token: mockCredential,
      fetchImpl: fakeFetch as unknown as typeof fetch,
      tools: [{ tool: 'projscan', npmPackages: ['projscan'], repo: 'projscan' }],
    });

    expect(result.downloadsByPackage.projscan).toBe(321);
    expect(result.leads.length).toBe(4);
    // Highest evidence first: workflow_reference (100), package_json_reference (90), pr_author (80), stargazer (30)
    expect(result.leads.map((l) => l.evidenceType)).toEqual([
      'workflow_reference',
      'package_json_reference',
      'pr_author',
      'stargazer',
    ]);
    expect(result.leads[0].company).toBe('ExampleCo');
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('private@example.com');

    const deduped = deduplicateLeads([...result.leads, result.leads[0]]);
    expect(deduped.length).toBe(result.leads.length);
  });

  it('keeps leads.csv git-ignored in projscan/.gitignore', async () => {
    const gitignore = await fs.readFile(path.resolve(process.cwd(), '.gitignore'), 'utf8');
    expect(gitignore.split(/\r?\n/)).toContain('leads.csv');
  });

  it('neutralizes spreadsheet formula prefixes in CSV cells', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(escapeCsvCell('=1,2')).toBe('"\'=1,2"');
  });
});
