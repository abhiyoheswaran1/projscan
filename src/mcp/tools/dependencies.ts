import { analyzeDependencies } from '../../core/dependencyAnalyzer.js';
import { paginate, listChecksum, readPageParams } from '../pagination.js';
import type { McpTool } from './_shared.js';

export const dependenciesTool: McpTool = {
  name: 'projscan_dependencies',
  description:
    'Analyze package.json dependencies and return counts and risks (deprecated packages, wildcard versions, etc.). In a monorepo, returns aggregated totals plus a `byWorkspace` breakdown; pass `package` to scope to one workspace. Supports cursor pagination (`cursor` + `page_size`) and `max_tokens`.',
  inputSchema: {
    type: 'object',
    properties: {
      package: {
        type: 'string',
        description: 'Optional. Workspace package name to scope analysis to one workspace only.',
      },
      cursor: {
        type: 'string',
        description: 'Opaque cursor from a previous response.',
      },
      page_size: {
        type: 'number',
        description: 'Dependency entries per page (default 50, max 500).',
      },
      max_tokens: {
        type: 'number',
        description: 'Cap the response to roughly this many tokens.',
      },
    },
  },
  handler: async (args, rootPath) => {
    const filter =
      typeof args.package === 'string' && args.package.length > 0 ? args.package : undefined;
    const report = await analyzeDependencies(rootPath, { packageFilter: filter });
    if (!report)
      return {
        available: false,
        reason: filter ? `Workspace not found: ${filter}` : 'No package.json found',
      };

    const wantsPagination = args.cursor !== undefined || args.page_size !== undefined;
    if (!wantsPagination) {
      return { available: true, ...report };
    }

    const pageParams = readPageParams(args);
    const licensePackages = report.licenses?.packages ?? [];
    const sizePackages = report.sizes?.packages ?? [];
    const usePaired =
      report.licenses !== undefined &&
      report.sizes !== undefined &&
      licensePackages.length === sizePackages.length;

    const combined: Array<{
      license: (typeof licensePackages)[number];
      size: (typeof sizePackages)[number] | undefined;
    }> = usePaired
      ? licensePackages.map((license, idx) => ({ license, size: sizePackages[idx] }))
      : licensePackages.map((license) => ({ license, size: undefined }));
    const page = paginate(combined, pageParams, listChecksum(combined));

    const allowedProd = new Set<string>();
    const allowedDev = new Set<string>();
    const allowedEntries = new Set<string>();
    for (const item of page.items) {
      allowedEntries.add(item.license.name);
      if (item.license.scope === 'production') allowedProd.add(item.license.name);
      else allowedDev.add(item.license.name);
    }

    const dependencies = Object.fromEntries(
      Object.entries(report.dependencies).filter(([k]) => allowedProd.has(k)),
    );
    const devDependencies = Object.fromEntries(
      Object.entries(report.devDependencies).filter(([k]) => allowedDev.has(k)),
    );

    return {
      available: true,
      ...report,
      dependencies,
      devDependencies,
      ...(report.licenses
        ? {
            licenses: {
              ...report.licenses,
              packages: page.items.map((i) => i.license),
              noticeCandidates: report.licenses.noticeCandidates.filter((n) =>
                allowedEntries.has(n.name),
              ),
            },
          }
        : {}),
      ...(report.sizes
        ? {
            sizes: {
              ...report.sizes,
              packages: usePaired
                ? page.items.map((i) => i.size!)
                : report.sizes.packages.filter((s) => allowedEntries.has(s.name)),
            },
          }
        : {}),
      total: page.total,
      nextCursor: page.nextCursor,
    };
  },
};
