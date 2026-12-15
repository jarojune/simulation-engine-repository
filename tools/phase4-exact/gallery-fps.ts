/**
 * Phase 4, step 0 spike: the gallery's frame rate on each candidate. Serves the built gallery
 * (run `pnpm build` first), puts the candidate at the top of the built worker module as the page
 * loads it, plays each engine's live demo, and reads the frame rate the page shows, at the
 * default speed and at the fastest.
 *
 * Usage: tsx tools/phase4-exact/gallery-fps.ts <out folder of spike.ts>
 *   CHROMIUM names another executable, as in spike.ts.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(process.argv[2] ?? '.');
const DIST = join(here, '../../apps/gallery/dist');
const fromTsx = createRequire(createRequire(import.meta.url).resolve('tsx/package.json'));
const { buildSync } = fromTsx('esbuild') as {
  buildSync(o: Record<string, unknown>): { outputFiles: { text: string }[] };
};
const patch = buildSync({
  entryPoints: [join(here, 'patch.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  define: { 'process.env.EXACT': 'undefined' },
}).outputFiles[0]!.text;

let variant = 'Math';
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};
const server = createServer((req, res) => {
  let path = new URL(req.url!, 'http://x').pathname;
  if (path.endsWith('/')) path += 'index.html';
  try {
    let body: Buffer | string = readFileSync(join(DIST, path));
    if (/\/worker-[\w-]+\.js$/.test(path))
      body = `globalThis.EXACT = '${variant}';\n${patch}\n${body.toString()}`;
    res.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream').end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address() as { port: number };

interface Page {
  goto(u: string): Promise<unknown>;
  evaluate(source: string): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  close(): Promise<void>;
}
const { chromium } = createRequire(join(here, '../../apps/gallery/package.json'))(
  '@playwright/test',
) as {
  chromium: {
    launch(
      o: Record<string, unknown>,
    ): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }>;
  };
};
const browser = await chromium.launch(
  process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
);
const rows: Record<string, unknown>[] = [];
const ids = [
  'heat-grid',
  'thermal-network',
  'particle-lab',
  'piston-lab',
  'quanta-exchange',
  'monte-carlo',
];
for (const id of ids)
  for (const speed of ['default', 'fastest'])
    for (variant of ['Math', 'fdlibm', 'correct']) {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/${id}/`);
      await page.evaluate(`(() => {
        const s = [...document.querySelectorAll('select')].find((e) => /per frame/.test(e.ariaLabel ?? ''));
        if (${speed === 'fastest'}) { s.value = s.options[s.options.length - 1].value; s.dispatchEvent(new Event('change')); }
        document.querySelector('.demo-play').click();
      })()`);
      const seen: number[] = [];
      let status = '';
      await page.waitForTimeout(1500);
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(200);
        status = (await page.evaluate(
          `document.querySelector('.demo-status').textContent`,
        )) as string;
        seen.push(Number(/([\d.]+) frames\/s/.exec(status)?.[1] ?? NaN));
      }
      await page.close();
      const fps = seen.sort((a, b) => a - b)[5]!;
      const steps = /· ([\d,]+ [^·]*\/frame)/.exec(status)?.[1];
      rows.push({ engine: id, speed, steps, variant, fps });
      console.log(id, speed, steps, variant, fps);
    }
await browser.close();
server.close();
writeFileSync(join(OUT, 'gallery-fps.json'), JSON.stringify(rows, null, 1));
