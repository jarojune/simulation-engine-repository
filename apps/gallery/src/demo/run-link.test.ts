import { inflateRawSync } from 'node:zlib';
import { EngineDriver, replay } from '@simengr/runtime';
import { describe, expect, it } from 'vitest';
import { ENGINES } from './engines.ts';
import { encodeRunLink, linkPayload, readRunRecord } from './run-link.ts';

/** A short recorded run of a preset, with a reset to a new seed in the middle. */
function recorded(id: string) {
  const engine = ENGINES[id]!;
  const preset = engine.manifest.presets![0]!;
  const d = new EngineDriver(engine, preset.params, 3);
  d.startRecording({ every: 10 });
  d.tick(25);
  d.reset(8);
  d.tick(17);
  return d.record();
}

describe('run records in links', () => {
  it.each(Object.keys(ENGINES))('%s: a record survives the link and still replays', async (id) => {
    const record = recorded(id);
    const encoded = await encodeRunLink(record);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    const link = `https://example.org/${id}/#run=${encoded}`;
    const back = await readRunRecord(link);
    expect(back).toEqual(record);
    expect(replay(ENGINES[id]!, back).matched).toBe(true);
  });

  it('is raw DEFLATE in base64url, which any language reads with its standard library', async () => {
    const record = recorded('heat-grid');
    const encoded = await encodeRunLink(record);
    const json = inflateRawSync(Buffer.from(encoded, 'base64url')).toString('utf8');
    expect(JSON.parse(json)).toEqual(record);
  });

  it('keeps -0, NaN and the infinities, as the record writes them', async () => {
    const record = recorded('monte-carlo');
    const odd = {
      ...record,
      checkpoints: [
        ...record.checkpoints.slice(0, -1),
        { step: record.steps, obs: { a: '-0', b: 'NaN', c: 'Infinity', d: '-Infinity' } },
      ],
    } as const;
    expect(await readRunRecord(`#run=${await encodeRunLink(odd)}`)).toEqual(odd);
  });

  it('reads a fragment, the encoded record alone, or the JSON', async () => {
    const record = recorded('thermal-network');
    const encoded = await encodeRunLink(record);
    expect(await readRunRecord(`#run=${encoded}`)).toEqual(record);
    expect(await readRunRecord(`  ${encoded}\n`)).toEqual(record);
    expect(await readRunRecord(JSON.stringify(record, null, 2))).toEqual(record);
    expect(linkPayload('https://example.org/x/')).toBeNull();
    expect(linkPayload('https://example.org/x/#other=1&run=abc')).toBe('abc');
  });

  it('refuses what is not a run record, saying why', async () => {
    await expect(readRunRecord('https://example.org/#run=not*base64')).rejects.toThrow(
      /not a run record/,
    );
    await expect(readRunRecord('AAAA')).rejects.toThrow(/not a run record/);
    await expect(readRunRecord('{"format":"simengr-run/1"}')).rejects.toThrow(
      /Not a valid run record: .*engine/,
    );
    const wrong = await encodeRunLink({ ...recorded('heat-grid'), every: 0 });
    await expect(readRunRecord(`#run=${wrong}`)).rejects.toThrow(/every/);
  });
});
