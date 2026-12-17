/**
 * A run record in a link (docs/phase-4-plan.md, step 6). The demo keeps its run record in the
 * page's URL, after `#run=`: the record's JSON, compressed with raw DEFLATE (RFC 1951) and
 * written in base64url (RFC 4648, section 5) without padding. Any language reads it back with
 * its standard library; in Python:
 *
 *   zlib.decompress(base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)), -15)
 *
 * Pure apart from the Compression Streams API, which browsers and Node (18 and later) share.
 */

import { type RunRecord, parseRunRecord } from '@simengr/runtime';

/** The key in the fragment: `#run=<encoded record>`. */
export const LINK_KEY = 'run';

/**
 * The longest link the demo writes, in characters of the encoded record. Browsers take far
 * longer URLs (Chromium about 2 MB), but a link meant to be pasted into a message should stay
 * short; a longer run is downloaded instead.
 */
export const MAX_LINK_CHARS = 100_000;

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64url(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK)
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('The link does not hold a run record');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** A run record, compressed and encoded for a link: what follows `#run=`. */
export async function encodeRunLink(record: RunRecord): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(record));
  return toBase64url(await through(json, new CompressionStream('deflate-raw')));
}

/** The encoded record in a link or fragment, or null if it holds none. */
export function linkPayload(text: string): string | null {
  const hash = text.indexOf('#');
  if (hash < 0) return null;
  const value = new URLSearchParams(text.slice(hash + 1)).get(LINK_KEY);
  return value ? value : null;
}

/**
 * Read a run record from what a person pasted or linked: a link or fragment holding one
 * (`…#run=…`), the encoded record alone, or the record's JSON. Throws with the problems found.
 */
export async function readRunRecord(text: string): Promise<RunRecord> {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return parseRunRecord(trimmed);
  const payload = linkPayload(trimmed) ?? trimmed;
  let json: string;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(
      await through(fromBase64url(payload), new DecompressionStream('deflate-raw')),
    );
  } catch {
    throw new Error('This is not a run record, a link to one, or its JSON');
  }
  return parseRunRecord(json);
}
