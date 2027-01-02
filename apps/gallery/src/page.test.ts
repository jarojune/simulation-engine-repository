import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGINE_PACKAGES } from './engines.ts';
import { num, paramRange, paramValue, unitOf } from './format.ts';
import {
  type AnyEngineV2,
  buildEnginePage,
  type EngineSources,
  GalleryError,
  MIN_PRESETS,
  parseChangelog,
} from './page.ts';
import { readEngineSources } from './sources.ts';

const REPO = join(import.meta.dirname, '../../..');
const real = ENGINE_PACKAGES.map(({ packageName, module }) =>
  readEngineSources(packageName, module),
);

/** The sources with the engine's manifest edited. Everything else is shared, not copied. */
function withManifest(
  src: EngineSources,
  edit: (m: Record<string, unknown>) => void,
): EngineSources {
  const [name, engine] = Object.entries(src.module).find(
    ([, v]) => typeof v === 'object' && v !== null && 'manifest' in v,
  ) as [string, AnyEngineV2];
  const manifest = structuredClone(engine.manifest) as unknown as Record<string, unknown>;
  edit(manifest);
  return { ...src, module: { [name]: { ...engine, manifest } } };
}

function problems(src: EngineSources): readonly string[] {
  try {
    buildEnginePage(src);
  } catch (e) {
    if (e instanceof GalleryError) return e.problems;
    throw e;
  }
  return [];
}

describe('gallery pages', () => {
  it('lists every engine package in engines/ that can be released', () => {
    const pkgs = readdirSync(join(REPO, 'engines'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map(
        (d) =>
          JSON.parse(readFileSync(join(REPO, 'engines', d.name, 'package.json'), 'utf8')) as {
            name: string;
            private?: boolean;
          },
      );
    const listed = ENGINE_PACKAGES.map((e) => e.packageName);
    // A private engine may wait for its page (phase 3's engines get theirs in step 7), but it
    // cannot be released without one.
    for (const p of pkgs) if (!p.private) expect(listed).toContain(p.name);
    for (const name of listed) expect(pkgs.map((p) => p.name)).toContain(name);
  });

  describe.each(real.map((src) => [src.packageName, src] as const))('%s', (_, src) => {
    const page = buildEnginePage(src);

    it('builds from its manifest, with every section filled in', () => {
      expect(page.id).toBe(src.packageName.replace('@simengr/', ''));
      expect(page.presets.length).toBeGreaterThanOrEqual(MIN_PRESETS);
      expect(page.observables.length).toBeGreaterThan(0);
      expect(page.references.length).toBeGreaterThanOrEqual(2);
      expect(page.verified.claims.length).toBeGreaterThan(0);
      expect(page.verified.checks.length).toBeGreaterThan(0);
      expect(page.changelog.golden?.traces).toBeGreaterThan(0);
      expect(page.useIt.direct).toContain(`from '${src.packageName}'`);
    });

    it('shows every claim in verification.json, linked to its test at the commit', () => {
      const v = src.verification as { commit: string; claims: { id: string }[] };
      expect(page.verified.claims.map((c) => c.id)).toEqual(v.claims.map((c) => c.id));
      for (const c of page.verified.claims) {
        expect(c.testUrl).toMatch(
          new RegExp(`^https://github\\.com/jarojune/simulation-engine-repository/blob/`),
        );
        expect(c.test).not.toMatch(/@claim:|@concept:/);
      }
    });

    // The phase 2 gate: removing a required manifest field fails the build.
    it.each([
      'id',
      'version',
      'contract',
      'model',
      'observables',
      'envelope',
      'cost',
      'references',
      'presets',
    ])('fails without the manifest field %s', (field) => {
      const p = problems(withManifest(src, (m) => delete m[field]));
      expect(p.join('\n')).toContain(`the manifest has no ${field}`);
    });

    it(`fails with fewer than ${MIN_PRESETS} presets`, () => {
      const p = problems(
        withManifest(src, (m) => (m.presets = (m.presets as unknown[]).slice(0, MIN_PRESETS - 1))),
      );
      expect(p.join('\n')).toContain(`at least ${MIN_PRESETS} presets`);
    });

    it('fails when the manifest is inconsistent (checkManifest)', () => {
      const p = problems(
        withManifest(src, (m) => ((m.cost as Record<string, unknown>).measured = 'yesterday')),
      );
      expect(p).toEqual(['manifest: cost: measured "yesterday" is not a date']);
    });

    it('fails when a citation is not in the bibliography', () => {
      const p = problems(
        withManifest(src, (m) => (m.references as unknown[]).push({ key: 'no-such-book' })),
      );
      expect(p).toContain('reference "no-such-book" is not in the bibliography');
    });

    it('fails without verification.json, or with one for another version', () => {
      expect(problems({ ...src, verification: undefined }).join('\n')).toContain(
        'verification.json is missing',
      );
      const stale = { ...(src.verification as object), version: '0.0.9' };
      expect(problems({ ...src, verification: stale }).join('\n')).toContain(
        'verification.json is for version 0.0.9',
      );
    });

    it('reads schema 1 and schema 2, with its seed mode and failure rates, and nothing else', () => {
      const v = src.verification as { schema: number; claims: object[] };
      const { seeds: _, ...rest } = v as { seeds?: unknown };
      const v1 = { ...rest, schema: 1 };
      expect(problems({ ...src, verification: v1 })).toEqual([]);
      expect(buildEnginePage({ ...src, verification: v1 }).verified.seedBase).toBeUndefined();
      const v2 = {
        ...v,
        schema: 2,
        seeds: { mode: 'random', base: 42 },
        claims: v.claims.map((c, i) => (i === 0 ? { ...c, failureRate: 1e-3 } : c)),
      };
      expect(problems({ ...src, verification: v2 })).toEqual([]);
      const page2 = buildEnginePage({ ...src, verification: v2 });
      expect(page2.verified.seedBase).toBe(42);
      expect(page2.verified.claims[0]!.failureRate).toBe('1 in 1,000');
      // The other claims keep the rates their own records give (none, for phase 2's engines).
      expect(page2.verified.claims.slice(1).map((c) => c.failureRate)).toEqual(
        buildEnginePage(src)
          .verified.claims.slice(1)
          .map((c) => c.failureRate),
      );
      expect(problems({ ...src, verification: { ...v, schema: 3 } })).toEqual([
        'verification.json has schema 3, not 1 or 2',
      ]);
    });
  });

  it('marks the references the bibliography says need checking', () => {
    const marked = real
      .flatMap((src) => buildEnginePage(src).references)
      .filter((r) => r.needsChecking)
      .map((r) => r.key);
    expect(marked.sort()).toEqual([
      'hairer-norsett-wanner',
      'hairer-norsett-wanner',
      'hairer-norsett-wanner',
      'hibbeler-structural',
      'newmark-1959',
      'patankar',
      'rao-vibrations',
      'rao-vibrations',
      'rao-vibrations',
      'rao-vibrations',
      'rossman-epanet-2-2',
      'swamee-jain-1976',
      'todini-pilati-1988',
    ]);
  });

  it('fails for a module that exports no contract v2 engine', () => {
    expect(problems({ ...real[0]!, module: { notAnEngine: 1 } })).toEqual([
      'the package exports no contract v2 engine',
    ]);
  });
});

describe('formatting', () => {
  it('writes numbers for a datasheet', () => {
    expect(num(373.15)).toBe('373.15');
    expect(num(25)).toBe('25');
    expect(num(1e-13)).toBe('10⁻¹³');
    expect(num(5.770077300807403e-15)).toBe('5.77 × 10⁻¹⁵');
    expect(num(-0.00044347695525785306)).toBe('−4.43 × 10⁻⁴');
    expect(num(0.4681159)).toBe('0.468116');
  });

  it('gives units from quantities and dimensions', () => {
    expect(unitOf({ quantity: 'T' })).toBe('K');
    expect(unitOf({ dimension: { kg: 1, m: 1, s: -3 } })).toBe('m·kg·s⁻³');
    expect(unitOf({ dimension: {} })).toBe('');
    expect(unitOf({ quantity: 'N' })).toBe(''); // a count: siUnit '1'
    // A dimension alone stays in base units: Heat Grid's J/m has the dimension of N.
    expect(unitOf({ dimension: { kg: 1, m: 1, s: -2 } })).toBe('m·kg·s⁻²');
    expect(unitOf({ dimension: { kg: 1, m: 1, s: -2 }, unit: 'J/m' })).toBe('J/m');
  });

  it('shows SI params in their display unit', () => {
    const size = { key: 'size', quantity: 'L', min: 0.01, max: 2, default: 0.2, unit: 'cm' };
    expect(paramValue(size, 0.2)).toBe('20 cm');
    expect(paramRange(size, size)).toBe('1 to 200 cm');
  });

  it('shows a pure-number param (unit "1") with no unit', () => {
    const kT = { key: 'kT', dimension: {}, min: 0.1, max: 8, default: 2, unit: '1' };
    expect(paramValue(kT, 2)).toBe('2');
    expect(paramRange(kT, kT)).toBe('0.1 to 8');
  });

  it('reads a Changesets changelog', () => {
    const md = [
      '# @simengr/heat-grid',
      '',
      '## 0.2.0',
      '',
      '### Minor Changes',
      '',
      '- 1a2b3c4: Add a preset.',
      '  It is the sixth.',
      '',
      '## 0.1.0',
      '',
      '- First release.',
    ].join('\n');
    expect(parseChangelog(md)).toEqual([
      { version: '0.2.0', notes: [], changes: ['Add a preset. It is the sixth.'] },
      { version: '0.1.0', notes: [], changes: ['First release.'] },
    ]);
  });

  it('reads a hand-written changelog with paragraphs, links and code', () => {
    const md = [
      '# @simengr/heat-grid',
      '',
      '## 0.1.0',
      '',
      'First release. It moved from [thermo-explore](https://example.org)',
      'with its history.',
      '',
      'A second paragraph.',
      '',
      '- Four live inputs (`Thot`, `Tcold`),',
      '  and more.',
    ].join('\n');
    expect(parseChangelog(md)).toEqual([
      {
        version: '0.1.0',
        notes: [
          'First release. It moved from thermo-explore with its history.',
          'A second paragraph.',
        ],
        changes: ['Four live inputs (Thot, Tcold), and more.'],
      },
    ]);
  });

  it('shows each engine’s own changelog', () => {
    // An engine gets its CHANGELOG.md at its first release; until then it is private.
    for (const src of real) expect(src.changelog !== undefined || src.pkg.private).toBe(true);
    for (const src of real.filter((s) => s.changelog !== undefined)) {
      const entries = parseChangelog(src.changelog ?? '');
      // Newest first: the current version at the top, the hand-written first release last.
      expect(entries[0]?.version).toBe(src.pkg.version);
      expect(entries.every((e) => e.changes.length > 0)).toBe(true);
      expect(entries.at(-1)?.version).toBe('0.1.0');
      expect(entries.at(-1)?.notes[0]).toMatch(/^First release\./);
    }
  });
});
