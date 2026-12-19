/**
 * Records Pipe Network's reference solutions with OWA-EPANET (phase 5, step 5; P4-D11, P5-D9,
 * P5-D10). Dev-only, run by hand on a machine with a C compiler; CI never runs it.
 *
 *   pnpm reference:pipe-network           # writes the networks and the reference file
 *   pnpm reference:pipe-network --check   # records again and compares; writes nothing
 *
 * 1. Fetches OWA-EPANET at the pinned commit (v2.2, MIT) into `.cache/epanet/<commit>`.
 * 2. Compiles it with `pipe-network-epanet.c`, a driver that solves one network and prints
 *    heads, flows, convergence statistics and the fill of EPANET's sparse factorisation. The
 *    compiler is `$CC` if set, else `cc`, `gcc` or `clang` on the PATH, else on Windows the
 *    newest Visual Studio C++ tools (through vswhere and vcvars64.bat).
 * 3. Converts EPANET's example networks Net1, Net2 and Net3 to stage-1 networks
 *    (`pipe-network-inp.ts`, P5-D10) and writes them to `engines/pipe-network/networks/`.
 * 4. Solves every reference case with EPANET: each example network of the engine's manifest,
 *    two of them again with changed inputs, the three converted networks, and, for the other two
 *    head-loss laws, the networks of `friction-cases.ts` and the loop and the converted networks
 *    again under Darcy–Weisbach and Chezy–Manning (issue 86, point 12). Each case is
 *    solved twice, to convergence and stopped one iteration short, so the file carries EPANET's
 *    last Newton correction for every head and flow: about the error left in its solution where
 *    Newton's method converges quadratically, and within 0.85 of it where a power law's flow
 *    tends to zero and it converges linearly.
 * 5. Writes `engines/pipe-network/reference/epanet.json`, with the commit, the compiler, the
 *    SHA-256 of this script, the driver and the converter, and the cases. The claims
 *    `pipe-network/epanet` and `pipe-network/epanet-fill` compare the engine with it.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { EXAMPLES } from '../../engines/pipe-network/src/examples.js';
import {
  FRICTION_NETWORKS,
  fromDatum,
  underLaw,
} from '../../engines/pipe-network/src/friction-cases.js';
import type { Network } from '../../engines/pipe-network/src/network.js';
import { type InpNetwork, stageOne, writeInp } from './pipe-network-inp.js';

/** OWA-EPANET v2.2 (tag `v2.2`, 2019-12-10), the version step 4's head-loss laws follow. */
export const EPANET_COMMIT = '4d8d82ddc260fce216af9321fc3d9a4646ac6827';
const EPANET_REPO = 'https://github.com/OpenWaterAnalytics/EPANET.git';
/**
 * EPANET's stopping criteria for the recording, beside ACCURACY = 1e-8 (relative flow change,
 * the toolkit's floor): the largest head-loss error of a pipe, m. No limit on the flow change
 * (0 turns it off): in a pipe with no flow, such as the bridge's cross pipe, head-loss is a line
 * of slope RQTOL, so rounding in the heads (1e-14 m) moves the flow by 1e-14 / RQTOL, some 1e-8
 * m³/s, at every iteration, and no limit below that is ever met.
 */
const HEAD_ERROR = 1e-9;
const FLOW_CHANGE = 0;
const TRIALS = 500;

const root = join(import.meta.dirname, '../..');
const engineDir = join(root, 'engines/pipe-network');
const networksDir = join(engineDir, 'networks');
const referenceFile = join(engineDir, 'reference/epanet.json');
const SCRIPTS = [
  'tools/references/pipe-network-epanet.ts',
  'tools/references/pipe-network-epanet.c',
  'tools/references/pipe-network-inp.ts',
  'engines/pipe-network/src/friction-cases.ts',
];
const BENCHMARKS = ['Net1', 'Net2', 'Net3'];

/** A case: a network, and the inputs the engine applies before solving. */
interface Case {
  readonly name: string;
  readonly network: string; // 'example:<id>', 'friction:<id>' or 'networks/<file>'
  /** Solve the network under this law instead of its own (`underLaw`). */
  readonly law?: 'darcy-weisbach' | 'chezy-manning';
  /** Measure every head from the first reservoir (`fromDatum`). */
  readonly datum?: true;
  readonly inputs: { readonly demandMultiplier?: number; readonly headShift?: number };
}

const CASES: readonly Case[] = [
  ...EXAMPLES.map((e) => ({ name: e.id, network: `example:${e.id}`, inputs: {} })),
  {
    name: 'two-reservoirs-reversed',
    network: 'example:two-reservoirs',
    inputs: { headShift: -15 },
  },
  { name: 'loop-peak-demand', network: 'example:loop', inputs: { demandMultiplier: 2.5 } },
  ...BENCHMARKS.map((n) => ({
    name: n.toLowerCase(),
    network: `networks/${n.toLowerCase()}.json`,
    inputs: {},
  })),
  ...Object.keys(FRICTION_NETWORKS).map((id) => ({
    name: id,
    network: `friction:${id}`,
    inputs: {},
  })),
  ...(['darcy-weisbach', 'chezy-manning'] as const).flatMap((law) =>
    ['loop', ...BENCHMARKS.map((n) => n.toLowerCase())].map((n) => ({
      name: `${n}-${law}`,
      network: n === 'loop' ? 'example:loop' : `networks/${n}.json`,
      law,
      inputs: {},
    })),
  ),
  // Little demand: the loop and Net2 (one reservoir) with laminar and transitional pipes.
  ...[0.1, 0.02, 0.005].map((demandMultiplier) => ({
    name: `loop-darcy-weisbach-x${demandMultiplier}`,
    network: 'example:loop',
    law: 'darcy-weisbach' as const,
    datum: true as const,
    inputs: { demandMultiplier },
  })),
  {
    name: 'net2-darcy-weisbach-x0.05',
    network: 'networks/net2.json',
    law: 'darcy-weisbach',
    datum: true,
    inputs: { demandMultiplier: 0.05 },
  },
];

function run(cmd: string, args: readonly string[], opts: { cwd?: string } = {}): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0)
    throw new Error(`${cmd} ${args.join(' ')} failed (${r.status}):\n${r.stderr}${r.stdout}`);
  return r.stdout;
}

/** Text with CRLF made LF, so a checksum is the same on every checkout. */
export const sha256 = (file: string) =>
  createHash('sha256').update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).digest('hex');

function checkout(): string {
  const dir = join(root, '.cache/epanet', EPANET_COMMIT);
  if (existsSync(join(dir, 'src/epanet.c'))) return dir;
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q'], { cwd: dir });
  run('git', ['fetch', '-q', '--depth', '1', EPANET_REPO, EPANET_COMMIT], { cwd: dir });
  run('git', ['-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD'], { cwd: dir });
  return dir;
}

const works = (cmd: string) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0;

/** Compiles EPANET and the driver; returns the executable and a line naming the compiler. */
function build(epanet: string): { exe: string; compiler: string } {
  const out = join(epanet, 'build-pipe-network');
  mkdirSync(out, { recursive: true });
  const driver = join(root, 'tools/references/pipe-network-epanet.c');
  const sources = [
    ...readdirSync(join(epanet, 'src'))
      .filter((f) => f.endsWith('.c'))
      .map((f) => join(epanet, 'src', f)),
    ...readdirSync(join(epanet, 'src/util'))
      .filter((f) => f.endsWith('.c'))
      .map((f) => join(epanet, 'src/util', f)),
  ];
  // epanet_py_EXPORTS empties DLLEXPORT, for a static build on every platform.
  // _USE_MATH_DEFINES makes MSVC define M_PI, as glibc does: without it EPANET falls back to
  // `#define PI 3.141592654` (types.h), and its Darcy–Weisbach and Chezy–Manning resistances,
  // which divide by PI², move by 2.6e-10 relative from a build that has M_PI.
  const cc = process.env.CC ?? ['cc', 'gcc', 'clang'].find(works);
  if (cc) {
    const exe = join(out, 'pipe-network-epanet');
    run(cc, [
      '-O2',
      '-Depanet_py_EXPORTS',
      '-D_USE_MATH_DEFINES',
      `-I${join(epanet, 'include')}`,
      `-I${join(epanet, 'src')}`,
      '-o',
      exe,
      driver,
      ...sources,
      '-lm',
    ]);
    return { exe, compiler: run(cc, ['--version']).split('\n')[0]!.trim() };
  }
  if (process.platform !== 'win32') throw new Error('no C compiler: set CC');
  const vswhere = 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe';
  if (!existsSync(vswhere))
    throw new Error('no C compiler: set CC, or install Visual Studio C++ tools');
  const vs = run(vswhere, [
    '-latest',
    '-products',
    '*',
    '-requires',
    'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property',
    'installationPath',
  ]).trim();
  const exe = join(out, 'pipe-network-epanet.exe');
  const bat = join(out, 'build.bat');
  writeFileSync(
    bat,
    [
      '@echo off',
      `call "${join(vs, 'VC/Auxiliary/Build/vcvars64.bat')}" >nul || exit /b 1`,
      `cd /d "${out}"`,
      `cl /nologo /O2 /fp:precise /W0 /Depanet_py_EXPORTS /D_USE_MATH_DEFINES /I"${join(epanet, 'include')}" /I"${join(epanet, 'src')}" /Fe:"${exe}" "${driver}" ${sources.map((s) => `"${s}"`).join(' ')} >build.log || (type build.log & exit /b 1)`,
      'cl 2>&1 | findstr /C:"Version"',
    ].join('\r\n'),
  );
  const version = run('cmd', ['/d', '/c', bat]).trim();
  return { exe, compiler: version || 'Microsoft C/C++ (cl)' };
}

interface EpanetResult {
  warning: number;
  iterations: number;
  relativeError: number;
  maxHeadError: number;
  maxFlowChange: number;
  nodes: { id: string; junction: boolean; head: number; demand: number }[];
  links: { id: string; flow: number }[];
  sparse: {
    junctions: number;
    links: number;
    coefficients: number;
    fill: number;
    factorEntries: number;
  };
}

function solve(exe: string, inp: string, trials: number): EpanetResult {
  const dir = join(tmpdir(), `pipe-network-epanet-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'net.inp');
  writeFileSync(file, inp);
  const json = run(exe, [
    file,
    join(dir, 'net.rpt'),
    String(HEAD_ERROR),
    String(FLOW_CHANGE),
    String(trials),
  ]);
  return JSON.parse(json) as EpanetResult;
}

function networkOf(c: Case): InpNetwork {
  const net = baseNetwork(c) as unknown as Network;
  const law = c.law ? underLaw(net, c.law) : net;
  return (c.datum ? fromDatum(law) : law) as unknown as InpNetwork;
}

function baseNetwork(c: Case): InpNetwork {
  if (c.network.startsWith('friction:'))
    return FRICTION_NETWORKS[c.network.slice('friction:'.length)] as unknown as InpNetwork;
  if (c.network.startsWith('example:')) {
    const id = c.network.slice('example:'.length);
    return EXAMPLES.find((e) => e.id === id)!.model as unknown as InpNetwork;
  }
  return (JSON.parse(readFileSync(join(engineDir, c.network), 'utf8')) as { network: InpNetwork })
    .network;
}

function record(exe: string, c: Case) {
  const net = networkOf(c);
  const inp = writeInp(net, c.inputs);
  const full = solve(exe, inp, TRIALS);
  // 6 is negative pressures, which change nothing in a demand-driven solve. An unbalanced solve
  // is caught by its iterations too, should a later warning hide its code.
  if (full.warning !== 0 && full.warning !== 6)
    throw new Error(`${c.name}: EPANET warning ${full.warning}`);
  if (full.iterations >= TRIALS) throw new Error(`${c.name}: EPANET did not converge`);
  // One iteration short: the last correction bounds the error the final iterate has left.
  const short = full.iterations > 1 ? solve(exe, inp, full.iterations - 1) : undefined;
  const byId = <T extends { id: string }>(xs: readonly T[]) => new Map(xs.map((x) => [x.id, x]));
  const nodes = byId(full.nodes);
  const links = byId(full.links);
  const nodesShort = short && byId(short.nodes);
  const linksShort = short && byId(short.links);
  const L = 1000; // L/s in a m³/s
  return {
    name: c.name,
    network: c.network,
    ...(c.law && { law: c.law }),
    ...(c.datum && { datum: c.datum }),
    inputs: c.inputs,
    iterations: full.iterations,
    relativeError: full.relativeError,
    maxHeadError: full.maxHeadError,
    maxFlowChange: full.maxFlowChange / L,
    heads: net.junctions.map((j) => nodes.get(j.id)!.head),
    flows: net.pipes.map((p) => links.get(p.id)!.flow / L),
    // EPANET's "demand" at a reservoir is the flow into it from the network.
    outflows: net.reservoirs.map((r) => -nodes.get(r.id)!.demand / L),
    headCorrections: net.junctions.map((j) =>
      nodesShort ? Math.abs(nodes.get(j.id)!.head - nodesShort.get(j.id)!.head) : 0,
    ),
    flowCorrections: net.pipes.map((p) =>
      linksShort ? Math.abs(links.get(p.id)!.flow - linksShort.get(p.id)!.flow) / L : 0,
    ),
    sparse: full.sparse,
  };
}

function main(): void {
  const check = process.argv.includes('--check');
  const epanet = checkout();
  const { exe, compiler } = build(epanet);
  console.log(`EPANET ${EPANET_COMMIT.slice(0, 12)}, built with ${compiler}`);

  // The benchmark networks (P5-D10).
  const problems: string[] = [];
  for (const n of BENCHMARKS) {
    const src = `example-networks/${n}.inp`;
    const { network, changes } = stageOne(readFileSync(join(epanet, src), 'utf8'));
    const file = join(networksDir, `${n.toLowerCase()}.json`);
    const text = `${JSON.stringify(
      {
        name: `${n}, modified`,
        note: `Not the published ${n}: reduced to junctions, reservoirs and open pipes. Every change is listed below.`,
        source: `OWA-EPANET ${src} at ${EPANET_COMMIT}`,
        converter: 'tools/references/pipe-network-inp.ts',
        changes,
        network,
      },
      null,
      2,
    )}\n`;
    if (check) {
      if (!existsSync(file) || readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== text)
        problems.push(`${relative(root, file)} differs from a fresh conversion`);
    } else {
      mkdirSync(networksDir, { recursive: true });
      writeFileSync(file, text);
    }
    console.log(
      `${n}: ${network.junctions.length} junctions, ${network.reservoirs.length} reservoirs, ${network.pipes.length} pipes; ${changes.length} changes`,
    );
  }

  const cases = CASES.map((c) => {
    const r = record(exe, c);
    console.log(
      `${c.name.padEnd(24)} ${String(r.iterations).padStart(3)} iterations, head error ${r.maxHeadError.toExponential(1)} m, fill ${r.sparse.fill}`,
    );
    return r;
  });
  const file = {
    engine: 'pipe-network',
    reference: 'OWA-EPANET',
    epanetCommit: EPANET_COMMIT,
    epanetVersion: '2.2',
    compiler,
    platform: `${process.platform}-${process.arch}`,
    criteria: { headError: HEAD_ERROR, flowChange: FLOW_CHANGE, accuracy: 1e-8, trials: TRIALS },
    scripts: SCRIPTS.map((s) => ({ file: s, sha256: sha256(join(root, s)) })),
    cases,
  };

  if (!check) {
    mkdirSync(join(engineDir, 'reference'), { recursive: true });
    writeFileSync(referenceFile, `${JSON.stringify(file, null, 1)}\n`);
    console.log(`Wrote ${relative(root, referenceFile)}`);
    return;
  }
  const old = JSON.parse(readFileSync(referenceFile, 'utf8')) as typeof file;
  if (JSON.stringify(old.scripts) !== JSON.stringify(file.scripts))
    problems.push('the scripts changed since the recording');
  for (const c of file.cases) {
    const o = old.cases.find((x) => x.name === c.name);
    if (!o) {
      problems.push(`case ${c.name} is not in the recording`);
      continue;
    }
    if (JSON.stringify(o.sparse) !== JSON.stringify(c.sparse))
      problems.push(`case ${c.name}: the fill moved`);
    c.heads.forEach((h, i) => {
      const allowed = o.headCorrections[i]! + c.headCorrections[i]! + 1e-12 * Math.abs(h);
      if (Math.abs(h - o.heads[i]!) > allowed) problems.push(`case ${c.name}: head ${i} moved`);
    });
    c.flows.forEach((q, i) => {
      const allowed = o.flowCorrections[i]! + c.flowCorrections[i]! + 1e-15;
      if (Math.abs(q - o.flows[i]!) > allowed) problems.push(`case ${c.name}: flow ${i} moved`);
    });
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('The recording reproduces.');
}

main();
