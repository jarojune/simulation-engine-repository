/**
 * Compares Pipe Network's heads with the exact solution of its own equations, for the physics
 * review of pull request 95 (CR-06; docs/spikes/pipe-network-input-checker.md, section 8).
 * Dev-only, run by hand; CI never runs it. Needs Python 3.9 or later (standard library only).
 *
 *   pnpm reference:pipe-network-exact
 *
 * For each case it solves the network with the engine at tol 10⁻⁶, 10⁻⁸, 10⁻¹⁰ and 10⁻¹²,
 * hands the engine's resistances, demands and reservoir heads to `pipe-network-exact.py`, which
 * solves the same regularised equations in 60-digit arithmetic, and prints a Markdown table:
 * the actual head error against that solution, the continuity and energy residuals the solve
 * left, the continuity correction estimate, and the raw and adjusted discrepancies of the claim
 * `convergence` (against the solve at 10⁻¹²). Heads are compared measured from the datum, as
 * the solve works; the absolute heads the engine reports are those plus the datum, rounded.
 *
 * The cases: the six ill-conditioned networks, Net1 and Net3, the two-loop network, the
 * balanced bridge (a pipe with no flow) and two reservoirs with the flow reversed, each under
 * all three laws, and two Darcy–Weisbach networks with pipes in transitional flow.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRng } from '../../packages/kernel/src/index.js';
import { pipeReynolds } from '../../packages/equations/src/models/head-loss.js';
import { EXAMPLES } from '../../engines/pipe-network/src/examples.js';
import { regimeNetwork } from '../../engines/pipe-network/src/friction-cases.js';
import type { Network } from '../../engines/pipe-network/src/network.js';
import {
  type PipeNetworkInputs,
  type PipeNetworkState,
  RQTOL,
  continuityCorrection,
  pipeNetwork,
} from '../../engines/pipe-network/src/pipe-network.js';

type Inputs = Partial<PipeNetworkInputs>;
interface Case {
  readonly name: string;
  readonly network: Network;
  readonly inputs: Inputs;
}

const TOLS = [1e-6, 1e-8, 1e-10, 1e-12];
const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const engineFile = (file: string) => here(`../../engines/pipe-network/${file}`);

function run(net: Network, inputs: Inputs, tol: number): PipeNetworkState {
  const p = { tol, servicePressure: 0 };
  const rng = createRng(1);
  const s = pipeNetwork.init(p, rng, net);
  pipeNetwork.applyInputs!(s, { demandMultiplier: 1, headShift: 0, ...inputs }, p);
  pipeNetwork.step(s, p, 3600, rng);
  if (s.status !== 1) throw new Error(`no convergence at tol ${tol}`);
  return s;
}

const example = (id: string) => EXAMPLES.find((e) => e.id === id)!.model;
const benchmark = (name: string) =>
  (JSON.parse(readFileSync(engineFile(`networks/${name}.json`), 'utf8')) as { network: Network })
    .network;
const ROUGH = { 'hazen-williams': 120, 'darcy-weisbach': 2e-4, 'chezy-manning': 0.012 } as const;
const underLaw = (net: Network, law: Network['headLoss']): Network => ({
  ...net,
  headLoss: law,
  pipes: net.pipes.map((p) => ({ ...p, roughness: ROUGH[law] })),
});
const LAWS = ['hazen-williams', 'darcy-weisbach', 'chezy-manning'] as const;
const SHORT = { 'hazen-williams': 'HW', 'darcy-weisbach': 'DW', 'chezy-manning': 'CM' } as const;

/** Darcy–Weisbach networks with at least one pipe between Re 2000 and 4000 at the solution. */
function transitional(count: number): Case[] {
  const rng = createRng(2026_12_21);
  const out: Case[] = [];
  while (out.length < count) {
    const network = regimeNetwork(rng, 'darcy-weisbach');
    const s = run(network, {}, 1e-12);
    const nu = s.viscosity;
    const inTransition = network.pipes.filter((p, k) => {
      const re = pipeReynolds(s.flows[k]!, p.diameter, nu);
      return re > 2000 && re < 4000;
    }).length;
    if (inTransition > 0)
      out.push({
        name: `DW transition ${out.length + 1} (${inTransition} pipes)`,
        network,
        inputs: {},
      });
  }
  return out;
}

function cases(): Case[] {
  const ill = (
    JSON.parse(readFileSync(engineFile('networks/ill-conditioned.json'), 'utf8')) as {
      cases: { network: Network; inputs: Inputs }[];
    }
  ).cases.map((c, i) => ({
    name: `ill-conditioned ${i + 1} (${SHORT[c.network.headLoss]})`,
    ...c,
  }));
  const byLaw = (name: string, net: Network, inputs: Inputs = {}) =>
    LAWS.map((law) => ({ name: `${name} (${SHORT[law]})`, network: underLaw(net, law), inputs }));
  return [
    ...ill,
    { name: 'Net1 (HW)', network: benchmark('net1'), inputs: {} },
    { name: 'Net3 (HW)', network: benchmark('net3'), inputs: {} },
    ...byLaw('two loops', example('loop')),
    ...byLaw('bridge, no flow across', example('bridge')),
    ...byLaw('two reservoirs, reversed', example('two-reservoirs'), { headShift: -15 }),
    ...transitional(2),
  ];
}

function exact(list: Case[]): { heads: string[]; iterations: number }[] {
  const payload = list.map((c) => {
    const s = run(c.network, c.inputs, 1e-12);
    return {
      name: c.name,
      nj: s.nj,
      from: Array.from(s.from),
      to: Array.from(s.to),
      law: c.network.headLoss,
      exponent: s.exponent,
      viscosity: s.viscosity,
      rqtol: RQTOL,
      resistance: Array.from(s.resistance),
      minor: Array.from(s.minor),
      diameter: Array.from(s.diameter),
      roughness: Array.from(s.roughness),
      flows: Array.from(s.flows),
      demand: Array.from(s.baseDemand, (d) => s.demandMultiplier * d),
      relReservoirHead: Array.from(s.relReservoirHead),
    };
  });
  const py = spawnSync('python3', ['-I', here('pipe-network-exact.py')], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (py.status !== 0) throw new Error(`pipe-network-exact.py failed:\n${py.stderr}`);
  return JSON.parse(py.stdout) as { heads: string[]; iterations: number }[];
}

const e2 = (x: number) => (Number.isFinite(x) ? x.toExponential(1) : String(x));
const f2 = (x: number) =>
  Number.isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(0) : x.toPrecision(2)) : String(x);

function main(): void {
  const list = cases();
  const solutions = exact(list);
  const rows: string[] = [
    '| Case | tol | Head range, m | Actual error, m | Actual, tol × range | Continuity residual, m³/s | Energy residual, m | Estimate ρ, m | Actual ÷ ρ | Actual less ρ, tol × range | Raw discrepancy, tol × range | Adjusted |',
    '| ---- | --- | ------------- | --------------- | ------------------- | ------------------------- | ------------------ | ------------- | ---------- | -------------------------- | ---------------------------- | -------- |',
  ];
  let worstAdjusted = 0;
  let worstBeyond = 0;
  list.forEach((c, i) => {
    const truth = solutions[i]!.heads.map(Number);
    const tight = run(c.network, c.inputs, 1e-12);
    for (const tol of TOLS) {
      const s = run(c.network, c.inputs, tol);
      const scale = tol * s.headRange;
      let actual = 0;
      let raw = 0;
      for (let k = 0; k < s.nj; k++) {
        actual = Math.max(actual, Math.abs(s.relHeads[k]! - truth[k]!));
        raw = Math.max(raw, Math.abs(s.relHeads[k]! - tight.relHeads[k]!));
      }
      const rho = continuityCorrection(s);
      const adjusted = (raw - rho - continuityCorrection(tight)) / scale;
      const beyond = (actual - rho) / scale;
      worstBeyond = Math.max(worstBeyond, beyond);
      if (tol !== 1e-12) worstAdjusted = Math.max(worstAdjusted, adjusted);
      rows.push(
        `| ${tol === TOLS[0] ? c.name : ''} | ${e2(tol)} | ${tol === TOLS[0] ? f2(s.headRange) : ''} | ${e2(actual)} | ${f2(actual / scale)} | ${e2(s.flowImbalance)} | ${e2(s.headImbalance)} | ${e2(rho)} | ${rho > 0 ? f2(actual / rho) : '–'} | ${f2(beyond)} | ${tol === 1e-12 ? '–' : f2(raw / scale)} | ${tol === 1e-12 ? '–' : f2(adjusted)} |`,
      );
    }
  });
  console.log(rows.join('\n'));
  console.log(`\nWorst adjusted discrepancy at the claimed tolerances: ${f2(worstAdjusted)}`);
  console.log(`Worst actual error less ρ, at every tolerance: ${f2(worstBeyond)} tol × range`);
  console.log(`Decimal iterations: ${solutions.map((s) => s.iterations).join(', ')}`);
}

main();
