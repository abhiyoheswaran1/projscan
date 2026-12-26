import type { ImportPolicyRule, ProjscanConfig } from '../types/config.js';

export function applyMonorepo(obj: Record<string, unknown>, out: ProjscanConfig): void {
  if (!obj.monorepo || typeof obj.monorepo !== 'object' || Array.isArray(obj.monorepo)) return;
  const m = obj.monorepo as Record<string, unknown>;
  const monorepo: NonNullable<ProjscanConfig['monorepo']> = {};
  if (Array.isArray(m.importPolicy)) {
    const rules = parseImportPolicyRules(m.importPolicy);
    if (rules.length > 0) monorepo.importPolicy = rules;
  }
  if (Object.keys(monorepo).length) out.monorepo = monorepo;
}

function parseImportPolicyRules(raw: unknown[]): ImportPolicyRule[] {
  return raw.map(parseImportPolicyRule).filter(isImportPolicyRule);
}

function parseImportPolicyRule(entry: unknown): ImportPolicyRule | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const e = entry as Record<string, unknown>;
  const from = typeof e.from === 'string' ? e.from.trim() : '';
  if (!from) return null;

  const rule: ImportPolicyRule = { from };
  const allow = stringList(e.allow, true);
  const deny = stringList(e.deny, false);
  if (allow !== null) rule.allow = allow;
  if (deny !== null) rule.deny = deny;
  return rule.allow !== undefined || rule.deny !== undefined ? rule : null;
}

function stringList(value: unknown, keepExplicitEmpty: boolean): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
  if (items.length > 0) return items;
  return keepExplicitEmpty && value.length === 0 ? [] : null;
}

function isImportPolicyRule(rule: ImportPolicyRule | null): rule is ImportPolicyRule {
  return rule !== null;
}
