/**
 * Runs a publish command, and runs it again when it failed only because Sigstore's
 * transparency log was unavailable.
 *
 * npm records each package's provenance in Sigstore's transparency log (Rekor) before it
 * uploads anything. When the log answers 5xx or 429, npm stops with TLOG_CREATE_ENTRY_ERROR
 * and the package is not published. Those outages are usually brief and intermittent, so
 * the command is retried after a growing pause. Re-running `changeset publish` is safe: it
 * skips every version already on npm, and the output of every attempt is passed through,
 * so changesets/action still sees each "New tag:" line.
 *
 * Any other failure ends the run at once with the command's exit code.
 *
 * Usage: tsx tools/retry-publish.ts <command> [args…]
 * RETRY_DELAYS_SECONDS (default "30,60,120,240") sets the pause before each retry.
 */

import { spawn } from 'node:child_process';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: tsx tools/retry-publish.ts <command> [args…]');
  process.exit(2);
}

const delays = (process.env.RETRY_DELAYS_SECONDS ?? '30,60,120,240')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n >= 0);

/** A transparency-log failure worth retrying: TLOG_CREATE_ENTRY_ERROR with a 5xx or 429. */
function isTransientTlogFailure(output: string): boolean {
  return /TLOG_CREATE_ENTRY_ERROR[^\n]*\((5\d\d|429)\)/.test(output);
}

function run(): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command!, args, { stdio: ['inherit', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk: Buffer) => {
      process.stdout.write(chunk);
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(chunk);
      output += chunk.toString();
    });
    child.on('error', (err) => {
      console.error(err);
      resolve({ code: 1, output });
    });
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

const sleep = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));

for (let attempt = 1; ; attempt++) {
  const { code, output } = await run();
  if (code === 0) process.exit(0);
  const delay = delays[attempt - 1];
  if (!isTransientTlogFailure(output) || delay === undefined) {
    if (isTransientTlogFailure(output)) {
      console.error(`Sigstore's transparency log still failing after ${attempt} attempts.`);
    }
    process.exit(code);
  }
  console.log(
    `\nSigstore's transparency log failed (attempt ${attempt} of ${delays.length + 1}); ` +
      `retrying in ${delay} s. Versions already published are skipped.\n`,
  );
  await sleep(delay);
}
