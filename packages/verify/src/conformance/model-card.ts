/**
 * Model cards (concept.md, "Admission criteria"): each engine's `MODEL.md` explains its manifest
 * in prose. `checkModelCard` keeps the two in step: the card has the sections the admission
 * criteria ask for, names the manifest's version, and lists exactly the engine's presets,
 * claims and references.
 */

import { CLAIM_TAG } from './claim.js';
import type { AnyEngineV2 } from './run.js';

/** Sections every model card has, as `## ` headings. */
export const MODEL_CARD_SECTIONS = [
  'Equations',
  'Discretisation',
  'Units',
  'Assumptions',
  'Inputs and envelope',
  'Ledgers',
  'Presets',
  'Claims',
  'Cost',
  'Known limitations',
  'References',
  'Physics review',
] as const;

/** The claim ids tagged in test sources, for this engine. */
export function claimIdsIn(engineId: string, sources: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const src of sources)
    for (const [, id] of src.matchAll(CLAIM_TAG))
      if (id!.startsWith(`${engineId}/`)) ids.add(id!.slice(engineId.length + 1));
  return [...ids].sort();
}

/** The `## <name>` section's text, without its heading; undefined when absent. */
function section(card: string, name: string): string | undefined {
  const lines = card.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${name}`);
  if (start < 0) return undefined;
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

/** First-column code spans of a section's table rows: | `id` | … */
function tableIds(text: string, column = 0): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cell = line.split('|')[column + 1]?.trim() ?? '';
    const m = /^`([^`]+)`$/.exec(cell);
    if (m) out.push(m[1]!);
  }
  return out;
}

function compare(problems: string[], what: string, listed: string[], actual: string[]): void {
  for (const id of actual)
    if (!listed.includes(id)) problems.push(`${what} "${id}" is not listed in the model card`);
  for (const id of listed)
    if (!actual.includes(id))
      problems.push(`the model card lists ${what} "${id}", which the engine does not have`);
}

/**
 * Problems with an engine's model card, each as one sentence; empty when it is in step with
 * the manifest. `claims` are the engine's claim ids (see `claimIdsIn`), without the engine
 * prefix. Presets are the first column of the Presets table, claims the second column of the
 * Claims table, both as code spans; references appear in the References section as **key**.
 */
export function checkModelCard(
  engine: AnyEngineV2,
  card: string,
  claims: readonly string[],
): string[] {
  const problems: string[] = [];
  const m = engine.manifest;
  for (const name of MODEL_CARD_SECTIONS)
    if (section(card, name) === undefined) problems.push(`the model card has no "## ${name}"`);
  if (!card.includes(`${m.version} · engine contract ${m.contract}`))
    problems.push(`the model card does not name version ${m.version} and contract ${m.contract}`);
  const presets = section(card, 'Presets');
  if (presets !== undefined)
    compare(
      problems,
      'preset',
      tableIds(presets),
      (m.presets ?? []).map((p) => p.id),
    );
  const claimText = section(card, 'Claims');
  if (claimText !== undefined) compare(problems, 'claim', tableIds(claimText, 1), [...claims]);
  const refs = section(card, 'References');
  if (refs !== undefined) {
    const listed = [...refs.matchAll(/\*\*([a-z0-9-]+)\*\*/g)].map((x) => x[1]!);
    compare(
      problems,
      'reference',
      listed,
      m.references.map((r) => r.key),
    );
  }
  return problems;
}
