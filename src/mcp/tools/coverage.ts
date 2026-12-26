import { scanRepository } from '../../core/repositoryScanner.js';
import { collectIssues } from '../../core/issueEngine.js';
import { analyzeHotspots } from '../../core/hotspotAnalyzer.js';
import { parseCoverage, coverageMap } from '../../core/coverageParser.js';
import { joinCoverageWithHotspots } from '../../core/coverageJoin.js';
import { paginate, listChecksum, readPageParams } from '../pagination.js';
import { PACKAGE_ARG_SCHEMA, resolvePackageFilter, type McpTool } from './_shared.js';

export const coverageTool: McpTool = {
  name: 'projscan_coverage',
  description:
    'Join test coverage with hotspot risk. Returns files ranked by "risk × uncovered fraction" - the scariest untested files. Requires a coverage file at coverage/lcov.info, coverage/coverage-final.json, or coverage/coverage-summary.json.',
  inputSchema: {
    type: 'object',
    properties: {
      limit: {
        type: 'number',
        description: 'How many entries to return (default: 30, max: 200).',
      },
      cursor: {
        type: 'string',
        description: 'Opaque cursor from a previous response.',
      },
      page_size: {
        type: 'number',
        description: 'Items per page (default 50, max 500).',
      },
      max_tokens: {
        type: 'number',
        description:
          'Cap the response size to roughly this many tokens (~4 chars/token). Truncates the entries array to fit.',
      },
      package: PACKAGE_ARG_SCHEMA,
    },
  },
  handler: async (args, rootPath) => {
    const coverage = await parseCoverage(rootPath);
    const scan = await scanRepository(rootPath);
    const issues = await collectIssues(rootPath, scan.files);
    const rawLimit =
      typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 30;
    const limit = Math.max(1, Math.min(200, rawLimit));
    const passes = await resolvePackageFilter(rootPath, args);
    const targetFiles = passes
      ? scan.files.filter((f) => passes(f.relativePath))
      : scan.files;
    const hotspots = await analyzeHotspots(rootPath, targetFiles, issues, {
      limit,
      coverage: coverage.available ? coverageMap(coverage) : undefined,
    });
    const joined = joinCoverageWithHotspots(hotspots, coverage);
    if (!joined.available) return joined;
    const page = paginate(joined.entries, readPageParams(args), listChecksum(joined.entries));
    return {
      available: true,
      coverageSource: joined.coverageSource,
      coverageSourceFile: joined.coverageSourceFile,
      entries: page.items,
      total: page.total,
      nextCursor: page.nextCursor,
    };
  },
};
