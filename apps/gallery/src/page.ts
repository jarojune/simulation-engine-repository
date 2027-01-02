/**
 * One engine's gallery page as data (docs/concept.md, "The demonstration gallery"; P2-D8).
 * Everything on a page comes from the engine's manifest and v1 members, its package's
 * verification.json, CHANGELOG.md and golden traces, and the shared bibliography, so a new
 * engine gets a page without page-specific code.
 *
 * `buildEnginePage` throws a `GalleryError` listing every problem when a page cannot be
 * built: a required manifest field missing, a manifest that fails `checkManifest`, fewer
 * than two presets, a citation missing from the bibliography, or a verification record that
 * is missing or belongs to another version. The site build calls it for every engine, so any
 * of these fails the build (phase 2 gate: "Removing a required manifest field fails the
 * build").
 *
 * Pure: the caller reads the files (sources.ts).
 */

import {
  checkManifest,
  type EngineManifest,
  type EngineV2,
  isEngineV2,
  type ParamSpec,
} from '@simengr/kernel';
import type {
  AnyVerification,
  CheckResult,
  ClaimResult,
  GoldenFile,
} from '@simengr/verify/conformance';
import {
  doiUrl,
  formatAuthors,
  formatSource,
  getReference,
} from '../../../bibliography/references.ts';
import {
  measureOf,
  num,
  paramRange,
  paramUnitText,
  paramValue,
  rangeText,
  toleranceText,
  unitOf,
  withUnit,
} from './format.ts';
import { snippets, type Snippets } from './snippets.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any engine, whatever its type parameters
export type AnyEngineV2 = EngineV2<any, any, any, any>;

/** The gallery needs at least this many presets per engine (admission criteria). */
export const MIN_PRESETS = 2;

export class GalleryError extends Error {
  override name = 'GalleryError';
  constructor(
    readonly engine: string,
    readonly problems: readonly string[],
  ) {
    super(
      `The gallery page for ${engine} cannot be built:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}

/** What the site reads for one engine. */
export interface EngineSources {
  /** npm name, e.g. '@simengr/heat-grid'. */
  readonly packageName: string;
  /** The module's exports; the page finds the v2 engine among them. */
  readonly module: Readonly<Record<string, unknown>>;
  readonly pkg: {
    readonly name: string;
    readonly version: string;
    readonly description?: string;
    readonly license?: string;
    readonly private?: boolean;
    readonly repository?: { readonly url?: string; readonly directory?: string };
  };
  /** Parsed verification/verification.json, or undefined when the file is missing. */
  readonly verification: unknown;
  /** CHANGELOG.md, when the package has one. */
  readonly changelog?: string;
  /** Parsed golden/<id>.json and the file's SHA-256, when present. */
  readonly golden?: { readonly file: string; readonly sha256: string; readonly data: unknown };
}

export interface Row {
  readonly key: string;
  readonly label: string;
  readonly measure: string;
  readonly unit: string;
  readonly description?: string;
}

export interface ParamRow extends Row {
  readonly range: string;
  readonly default: string;
  readonly options?: readonly string[];
}

export interface InputRow extends Row {
  readonly range: string;
  readonly default: string;
  readonly param?: string;
}

export interface ObservableRow extends Row {
  readonly kind: string;
  readonly se: boolean;
}

export interface LedgerRow {
  readonly id: string;
  readonly equation: string;
  readonly residual: string;
  readonly flows: readonly string[];
  readonly tolerance: string;
  /** A qualification of the tolerance, shown with it. */
  readonly note?: string;
}

export interface SnapshotView {
  readonly type: string;
  readonly header: readonly Row[];
  readonly arrays: readonly {
    readonly key: string;
    readonly count: string;
    readonly fields?: readonly string[];
    readonly description?: string;
  }[];
}

/** The structured model an engine takes (ADR 0027): what it is, and the examples. */
export interface ModelInputView {
  readonly description: string;
  readonly examples: readonly {
    readonly id: string;
    readonly label: string;
    readonly description?: string;
    /** What the example holds: '6 junctions, 1 reservoir'. */
    readonly size: string;
  }[];
}

/** One array of per-element results (ADR 0027). */
export interface ResultRow extends Row {
  /** The model's list the numbers are of, in its order: 'junctions'. */
  readonly of?: string;
}

export interface PresetRow {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** The label of the example model it runs on, for an engine that takes one. */
  readonly model?: string;
  readonly settings: readonly {
    readonly key: string;
    readonly label: string;
    readonly value: string;
  }[];
}

export interface ReferenceRow {
  readonly key: string;
  readonly authors: string;
  readonly year?: number;
  readonly title: string;
  readonly source: string;
  readonly url?: string;
  readonly locator?: string;
  readonly supports?: string;
  /** From the bibliography: what has not yet been checked against the source. */
  readonly needsChecking?: string;
}

export interface ClaimRow {
  readonly id: string;
  readonly status: string;
  readonly measured?: string;
  readonly tolerance?: string;
  /** |measured| / tolerance, when both are recorded. */
  readonly ratio?: number;
  readonly seeds?: string;
  /** A statistical claim's designed failure rate, as "1 in 1,000" (P3-D9). */
  readonly failureRate?: string;
  readonly test: string;
  readonly testUrl: string;
}

export interface ChangelogEntry {
  readonly version: string;
  /** Paragraphs written under the version heading, before its list of changes. */
  readonly notes: readonly string[];
  readonly changes: readonly string[];
}

export interface EnginePage {
  readonly id: string;
  readonly title: string;
  readonly packageName: string;
  readonly exportName: string;
  readonly version: string;
  readonly contract: string;
  readonly description?: string;
  readonly model: string;
  /** Time means nothing to the engine (ADR 0031). */
  readonly steady: boolean;
  readonly license?: string;
  readonly published: boolean;
  readonly links: { readonly source: string; readonly modelCard: string; readonly npm: string };
  readonly params: readonly ParamRow[];
  readonly inputs: readonly InputRow[];
  readonly observables: readonly ObservableRow[];
  readonly ledgers: readonly LedgerRow[];
  readonly modelInput?: ModelInputView;
  readonly results: readonly ResultRow[];
  readonly snapshot?: SnapshotView;
  readonly envelope: {
    readonly ranges: readonly {
      readonly what: string;
      readonly key: string;
      readonly range: string;
    }[];
    readonly notes: readonly string[];
  };
  readonly cost: {
    readonly per: string;
    readonly ns: string;
    readonly machine: string;
    readonly measured: string;
    readonly notes?: string;
  };
  readonly presets: readonly PresetRow[];
  readonly references: readonly ReferenceRow[];
  readonly verified: {
    readonly generated: string;
    readonly commit: string;
    readonly commitUrl: string;
    /** The base seed, when the run derived its seeds from one (P3-D7). */
    readonly seedBase?: number;
    readonly claims: readonly ClaimRow[];
    readonly claimsPassed: number;
    readonly checks: readonly CheckResult[];
    readonly checksPassed: number;
    readonly checksSkipped: number;
  };
  readonly useIt: Snippets & {
    readonly preset: string;
    /** The protocol's specification, docs/protocol.md, on GitHub. */
    readonly protocolSpec: string;
  };
  readonly changelog: {
    readonly entries: readonly ChangelogEntry[];
    readonly golden?: {
      readonly file: string;
      readonly sha256: string;
      readonly source: string;
      readonly node: string;
      readonly traces: number;
      readonly cases: number;
      readonly seeds: readonly number[];
    };
  };
}

/** Manifest fields every page needs. Their types are what `EngineManifest` declares. */
const REQUIRED: readonly (readonly [keyof EngineManifest, (v: unknown) => boolean, string])[] = [
  ['id', (v) => typeof v === 'string' && v !== '', 'a non-empty string'],
  ['version', (v) => typeof v === 'string' && v !== '', 'a non-empty string'],
  ['contract', (v) => v === '2', '"2"'],
  ['model', (v) => typeof v === 'string' && v.trim() !== '', 'a non-empty string'],
  ['observables', (v) => Array.isArray(v) && v.length > 0, 'a non-empty array'],
  ['envelope', (v) => typeof v === 'object' && v !== null && !Array.isArray(v), 'an object'],
  [
    'cost',
    (v) => {
      const c = v as Partial<EngineManifest['cost']> | null;
      return (
        typeof c === 'object' &&
        c !== null &&
        typeof c.per === 'string' &&
        Array.isArray(c.ns) &&
        c.ns.length === 2 &&
        typeof c.machine === 'string' &&
        typeof c.measured === 'string'
      );
    },
    'an object with per, ns, machine and measured',
  ],
  ['references', (v) => Array.isArray(v) && v.length > 0, 'a non-empty array'],
  [
    'presets',
    (v) => Array.isArray(v) && v.length >= MIN_PRESETS,
    `an array of at least ${MIN_PRESETS} presets`,
  ],
];

const repoUrl = (pkg: EngineSources['pkg']) =>
  (pkg.repository?.url ?? '').replace(/^git\+/, '').replace(/\.git$/, '');

/** The lists in a model and their lengths: '6 junctions, 1 reservoir, 8 pipes'. */
export function modelSize(model: unknown): string {
  return Object.entries((model ?? {}) as Readonly<Record<string, unknown>>)
    .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
    .map(([name, items]) => `${items.length} ${items.length === 1 ? name.replace(/s$/, '') : name}`)
    .join(', ');
}

/** Version sections of a Changesets CHANGELOG.md: '## 0.1.0', then '- change' bullets. */
export function parseChangelog(md: string): ChangelogEntry[] {
  const out: { version: string; notes: string[]; changes: string[] }[] = [];
  // Where a wrapped line belongs: the last note, the last change, or a new note.
  let last: 'note' | 'change' | undefined;
  for (const line of md.split('\n')) {
    const h = /^##\s+(\S+)/.exec(line);
    if (h) {
      out.push({ version: h[1]!, notes: [], changes: [] });
      last = undefined;
      continue;
    }
    const entry = out[out.length - 1];
    if (!entry || /^#/.test(line)) continue;
    const text = plainText(line.trim());
    const b = /^-\s+(.*)$/.exec(line);
    if (b) {
      // Changesets prefixes a change with its commit hash: "- 1a2b3c4: Text".
      entry.changes.push(plainText(b[1]!.replace(/^[0-9a-f]{7,40}:\s*/, '')));
      last = 'change';
    } else if (!text) {
      if (last === 'note') last = undefined;
    } else if (/^\s/.test(line) && last === 'change') {
      entry.changes[entry.changes.length - 1] += ` ${text}`;
    } else if (last === 'note') {
      entry.notes[entry.notes.length - 1] += ` ${text}`;
    } else {
      entry.notes.push(text);
      last = 'note';
    }
  }
  return out;
}

/** A rate as "1 in 1,000". */
function oneIn(rate: number): string {
  return `1 in ${Math.round(1 / rate).toLocaleString('en-US')}`;
}

/** Markdown links become their text and code spans lose their backticks: the page shows text. */
function plainText(s: string): string {
  return s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`([^`]+)`/g, '$1');
}

function verificationProblems(v: unknown, manifest: EngineManifest): string[] {
  if (v === undefined)
    return ['verification/verification.json is missing: run the engine’s tests (pnpm test) first'];
  const r = v as Partial<AnyVerification> | null;
  if (typeof r !== 'object' || r === null) return ['verification.json is not an object'];
  const out: string[] = [];
  // Schema 2 (phase 3) adds the seed mode and designed failure rates; versions released
  // before it ship schema 1.
  if (r.schema !== 1 && r.schema !== 2)
    out.push(`verification.json has schema ${String(r.schema)}, not 1 or 2`);
  if (r.engine !== manifest.id)
    out.push(`verification.json is for engine "${String(r.engine)}", not "${manifest.id}"`);
  if (r.version !== manifest.version)
    out.push(
      `verification.json is for version ${String(r.version)}, but the manifest is ${manifest.version}: run the engine’s tests again`,
    );
  if (!Array.isArray(r.claims) || r.claims.length === 0)
    out.push('verification.json has no claims');
  if (!Array.isArray(r.conformance) || r.conformance.length === 0)
    out.push('verification.json has no conformance checks');
  if (typeof r.commit !== 'string' || typeof r.generated !== 'string')
    out.push('verification.json has no commit or generation time');
  return out;
}

/** The single contract v2 engine a module exports, and its export name. */
function findEngine(
  module: EngineSources['module'],
  problems: string[],
): [string, AnyEngineV2] | undefined {
  const found = Object.entries(module).filter(
    ([, v]) =>
      typeof v === 'object' &&
      v !== null &&
      typeof (v as { step?: unknown }).step === 'function' &&
      isEngineV2(v as AnyEngineV2),
  ) as [string, AnyEngineV2][];
  if (found.length === 1) return found[0];
  const candidates = Object.entries(module).filter(
    ([, v]) => typeof v === 'object' && v !== null && 'manifest' in v,
  );
  if (found.length === 0 && candidates.length === 1) {
    // An engine with a manifest that does not declare contract 2: report the manifest.
    return candidates[0] as [string, AnyEngineV2];
  }
  problems.push(
    found.length === 0
      ? 'the package exports no contract v2 engine'
      : `the package exports ${found.length} contract v2 engines (${found.map(([k]) => k).join(', ')}); a page shows one`,
  );
  return undefined;
}

export function buildEnginePage(src: EngineSources): EnginePage {
  const problems: string[] = [];
  const fail = (): never => {
    throw new GalleryError(src.packageName, problems);
  };

  const found = findEngine(src.module, problems);
  if (!found) return fail();
  const [exportName, engine] = found;
  const m = engine.manifest as Partial<EngineManifest> | undefined;
  if (typeof m !== 'object' || m === null) {
    problems.push(`${exportName} has no manifest`);
    return fail();
  }

  // Required fields first: checkManifest assumes the declared types.
  for (const [field, ok, want] of REQUIRED)
    if (!ok(m[field]))
      problems.push(
        m[field] === undefined
          ? `the manifest has no ${field} (it must be ${want})`
          : `the manifest’s ${field} must be ${want}`,
      );
  if (problems.length) return fail();
  const manifest = m as EngineManifest;

  for (const p of checkManifest(engine)) problems.push(`manifest: ${p}`);
  const expectedName = `@simengr/${manifest.id}`;
  if (src.pkg.name !== expectedName)
    problems.push(`the package is ${src.pkg.name}, but the manifest id says ${expectedName}`);
  if (src.pkg.version !== manifest.version)
    problems.push(`package.json says version ${src.pkg.version}, the manifest ${manifest.version}`);
  const references: ReferenceRow[] = [];
  for (const c of manifest.references) {
    const r = getReference(c.key);
    if (!r) {
      problems.push(`reference "${c.key}" is not in the bibliography`);
      continue;
    }
    references.push({
      key: c.key,
      authors: formatAuthors(r),
      ...(r.year !== undefined && { year: r.year }),
      title: r.title,
      source: formatSource(r),
      ...((r.doi || r.url) && { url: r.doi ? doiUrl(r.doi) : r.url! }),
      ...(c.locator !== undefined && { locator: c.locator }),
      ...(c.supports !== undefined && { supports: c.supports }),
      ...(r.needsChecking && { needsChecking: r.needsChecking }),
    });
  }
  problems.push(...verificationProblems(src.verification, manifest));

  const golden = src.golden?.data as Partial<GoldenFile> | undefined;
  if (src.golden && (golden?.engine !== manifest.id || !Array.isArray(golden.traces)))
    problems.push(`${src.golden.file} is not a golden-trace file for ${manifest.id}`);
  if (problems.length) return fail();

  const verification = src.verification as AnyVerification;
  const seeds = verification.schema === 2 ? verification.seeds : undefined;
  const params = engine.params as Readonly<Record<string, ParamSpec>>;
  const repo = repoUrl(src.pkg);
  const dir = src.pkg.repository?.directory ?? `engines/${manifest.id}`;
  const ref = /^[0-9a-f]{7,40}$/.test(verification.commit) ? verification.commit : 'main';
  const fileUrl = (file: string) => `${repo}/blob/${ref}/${dir}/${file}`;
  const unitOfKey = (key: string) => unitOf(manifest.observables.find((o) => o.key === key));
  // The param an input sets, when it has the same measure: the input then shows in its unit.
  const inputParam = (i: { param?: string; quantity?: string }): ParamSpec | undefined => {
    const p = i.param === undefined ? undefined : params[i.param];
    return p && p.quantity === i.quantity ? p : undefined;
  };

  // Claims record errors in whatever form the test states its tolerance (often relative), so
  // they are shown without units.
  const claims: ClaimRow[] = verification.claims.map((c: ClaimResult) => {
    const ratio =
      c.measured !== undefined && c.tolerance !== undefined && c.tolerance > 0
        ? Math.abs(c.measured) / c.tolerance
        : undefined;
    return {
      id: c.id,
      status: c.status,
      ...(c.measured !== undefined && { measured: num(c.measured) }),
      ...(c.tolerance !== undefined && { tolerance: num(c.tolerance) }),
      ...(ratio !== undefined && { ratio }),
      ...(c.seeds?.length && { seeds: c.seeds.join(', ') }),
      ...(c.failureRate !== undefined && { failureRate: oneIn(c.failureRate) }),
      test: c.test.replace(/\s*@(claim|concept):\S+/g, ''),
      testUrl: fileUrl(c.file),
    };
  });

  const presets = manifest.presets!;
  const firstPreset = presets[0]!;
  const traces = golden?.traces ?? [];

  return {
    id: manifest.id,
    title: engine.title,
    packageName: src.packageName,
    exportName,
    version: manifest.version,
    contract: manifest.contract,
    ...(src.pkg.description !== undefined && { description: src.pkg.description }),
    model: manifest.model,
    steady: manifest.steady === true,
    ...(src.pkg.license !== undefined && { license: src.pkg.license }),
    published: src.pkg.private !== true,
    links: {
      source: `${repo}/tree/main/${dir}`,
      modelCard: `${repo}/blob/main/${dir}/MODEL.md`,
      npm: `https://www.npmjs.com/package/${src.packageName}`,
    },
    params: Object.entries(params).map(([key, p]) => ({
      key,
      label: p.label ?? key,
      measure: p.options ? 'choice' : measureOf(p),
      unit: p.options ? '' : paramUnitText(p),
      range: p.options ? `${p.options.length} options` : paramRange(p, p),
      default: paramValue(p, p.default),
      ...(p.options && { options: p.options.map((o) => `${o.value}: ${o.label}`) }),
    })),
    inputs: (manifest.inputs ?? []).map((i) => ({
      key: i.key,
      label: i.label ?? i.key,
      measure: measureOf(i),
      // An input that sets a param reads in the param's display unit (nm, not m).
      unit: inputParam(i) ? paramUnitText(inputParam(i)) : unitOf(i),
      range: inputParam(i) ? paramRange(inputParam(i), i) : rangeText(i, unitOf(i)),
      default: inputParam(i)
        ? paramValue(inputParam(i), i.default)
        : withUnit(i.default, unitOf(i)),
      ...(i.param !== undefined && { param: i.param }),
      ...(i.description !== undefined && { description: i.description }),
    })),
    observables: manifest.observables.map((o) => ({
      key: o.key,
      label: o.label ?? o.key,
      measure: measureOf(o),
      unit: unitOf(o),
      kind: o.kind,
      se: o.se === true,
      ...(o.description !== undefined && { description: o.description }),
    })),
    ledgers: (manifest.ledgers ?? []).map((l) => ({
      id: l.id,
      equation: l.equation,
      residual: l.residual,
      flows: l.flows,
      tolerance: toleranceText(l.tolerance, unitOfKey(l.residual)),
      ...(l.note !== undefined && { note: l.note }),
    })),
    ...(manifest.modelInput && {
      modelInput: {
        description: manifest.modelInput.description,
        examples: manifest.modelInput.examples.map((e) => ({
          id: e.id,
          label: e.label,
          ...(e.description !== undefined && { description: e.description }),
          size: modelSize(e.model),
        })),
      },
    }),
    results: (manifest.results ?? []).map((r) => ({
      key: r.key,
      label: r.label ?? r.key,
      measure: measureOf(r),
      unit: unitOf(r),
      ...(r.of !== undefined && { of: r.of.replace(/^\//, '') }),
      ...(r.description !== undefined && { description: r.description }),
    })),
    ...(manifest.snapshot && {
      snapshot: {
        type: manifest.snapshot.type,
        header: manifest.snapshot.header.map((f) => ({
          key: f.key,
          label: f.key,
          measure: measureOf(f),
          unit: unitOf(f),
          ...(f.description !== undefined && { description: f.description }),
        })),
        arrays: (manifest.snapshot.arrays ?? []).map((a) => ({
          key: a.key,
          count: typeof a.count === 'number' ? String(a.count) : a.count.join(' × '),
          ...(a.fields && { fields: a.fields }),
          ...(a.description !== undefined && { description: a.description }),
        })),
      },
    }),
    envelope: {
      ranges: [
        ...Object.entries(manifest.envelope.params ?? {}).map(([key, r]) => ({
          what: 'param',
          key,
          range: paramRange(params[key], r),
        })),
        ...Object.entries(manifest.envelope.inputs ?? {}).map(([key, r]) => {
          const input = manifest.inputs?.find((i) => i.key === key);
          const param = input && inputParam(input);
          return {
            what: 'input',
            key,
            range: param ? paramRange(param, r) : rangeText(r, unitOf(input)),
          };
        }),
      ],
      notes: manifest.envelope.notes ?? [],
    },
    cost: {
      per: manifest.cost.per,
      ns: `${num(manifest.cost.ns[0])}–${num(manifest.cost.ns[1])} ns`,
      machine: manifest.cost.machine,
      measured: manifest.cost.measured,
      ...(manifest.cost.notes !== undefined && { notes: manifest.cost.notes }),
    },
    presets: presets.map((p) => ({
      id: p.id,
      label: p.label,
      ...(p.description !== undefined && { description: p.description }),
      ...(manifest.modelInput && {
        model: (
          manifest.modelInput.examples.find((e) => e.id === p.model) ??
          manifest.modelInput.examples[0]!
        ).label,
      }),
      settings: Object.entries(p.params).map(([key, value]) => ({
        key,
        label: params[key]?.label ?? key,
        value: paramValue(params[key], value),
      })),
    })),
    references,
    verified: {
      generated: verification.generated,
      commit: verification.commit,
      commitUrl: ref === 'main' ? `${repo}/tree/main` : `${repo}/commit/${ref}`,
      ...(seeds?.mode === 'random' && { seedBase: seeds.base }),
      claims,
      claimsPassed: verification.summary.claimsPassed,
      checks: verification.conformance,
      checksPassed: verification.summary.checksPassed,
      checksSkipped: verification.summary.checksSkipped ?? 0,
    },
    useIt: {
      ...snippets(engine, src.packageName, exportName, firstPreset, src.pkg.private !== true),
      preset: firstPreset.id,
      protocolSpec: `${repo}/blob/main/docs/protocol.md`,
    },
    changelog: {
      entries: src.changelog ? parseChangelog(src.changelog) : [],
      ...(src.golden && {
        golden: {
          file: src.golden.file,
          sha256: src.golden.sha256,
          source: golden!.source ?? '',
          node: golden!.node ?? '',
          traces: traces.length,
          cases: new Set(traces.map((t) => t.name)).size,
          seeds: [...new Set(traces.map((t) => t.seed))].sort((a, b) => a - b),
        },
      }),
    },
  };
}
