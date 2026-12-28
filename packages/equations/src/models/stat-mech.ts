/**
 * Statistical mechanics (curriculum Unit 3): systems in contact with a heat bath.
 *
 * Reduced units throughout: energies and k_BT share one unit of your choice (ε for a
 * two-level system, ħω for an oscillator, J for the Ising model, μB for a paramagnet). Heat
 * capacities and entropies come out in units of k_B. Multiply back by the energy unit (and by
 * k_B) at the edges.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { exact, lnBinomial } from '@simengr/kernel';
import { gaussLegendre } from '@simengr/kernel';
import { einsteinProperties } from './einstein-solid.js';

// --- Any set of levels ---------------------------------------------------------------------

/** An energy level and how many states share it. */
export interface Level {
  readonly E: number;
  readonly g: number;
}

export interface Canonical {
  /** ln Z, with energies as given (not shifted). */
  readonly lnZ: number;
  /** Z itself (may overflow to ∞ for a huge, cold system: use lnZ then). */
  readonly Z: number;
  /** Probability of finding the system in each level (sums to 1). */
  readonly populations: readonly number[];
  /** Mean energy ⟨E⟩. */
  readonly energy: number;
  /** ⟨E²⟩ − ⟨E⟩². */
  readonly energyVariance: number;
  /** C / k_B = (⟨E²⟩ − ⟨E⟩²) / (k_BT)². */
  readonly heatCapacity: number;
  /** Helmholtz free energy F = −k_BT ln Z. */
  readonly free: number;
  /** S / k_B = (⟨E⟩ − F) / k_BT. */
  readonly entropy: number;
}

/**
 * Canonical ensemble over a list of levels at temperature kT > 0: the Boltzmann distribution
 * p_i = g_i e^{−E_i/kT} / Z and everything that follows from Z. Energies are shifted by the
 * lowest one before exponentiating, so very cold systems neither underflow nor overflow.
 */
export function canonical(levels: readonly Level[], kT: number): Canonical {
  if (!(kT > 0)) throw new RangeError('canonical: kT must be positive');
  if (levels.length === 0) throw new RangeError('canonical: needs at least one level');
  const E0 = Math.min(...levels.map((l) => l.E));
  const w = levels.map((l) => (l.g > 0 ? l.g * exact.exp(-(l.E - E0) / kT) : 0));
  const sum = w.reduce((s, x) => s + x, 0);
  const populations = w.map((x) => x / sum);
  let e1 = 0;
  let e2 = 0;
  levels.forEach((l, i) => {
    const d = l.E - E0;
    e1 += populations[i]! * d;
    e2 += populations[i]! * d * d;
  });
  const energyVariance = Math.max(0, e2 - e1 * e1);
  const lnZ = exact.log(sum) - E0 / kT;
  const energy = E0 + e1;
  const free = -kT * lnZ;
  return {
    lnZ,
    Z: exact.exp(lnZ),
    populations,
    energy,
    energyVariance,
    heatCapacity: energyVariance / (kT * kT),
    free,
    entropy: (energy - free) / kT,
  };
}

/** Per-system results in reduced units (energy in units of the level spacing, C and S in k_B). */
export interface Reduced {
  readonly energy: number;
  readonly heatCapacity: number;
  readonly entropy: number;
}

// --- Two-level system ----------------------------------------------------------------------

/** Two non-degenerate levels 0 and ε, at t = k_BT/ε (closed form; the Schottky anomaly). */
export function twoLevel(t: number): Reduced & { readonly Z: number } {
  if (t <= 0) return { energy: 0, heatCapacity: 0, entropy: 0, Z: 1 };
  const x = 1 / t;
  const ex = exact.exp(-x); // e^{−ε/kT}
  const p1 = ex / (1 + ex);
  const c = x / (2 * exact.cosh(x / 2));
  return {
    Z: 1 + ex,
    energy: p1,
    heatCapacity: c * c,
    entropy: exact.log1p(ex) + x * p1,
  };
}

// --- Oscillators and rotors ----------------------------------------------------------------

/** Quantum harmonic oscillator with levels nħω (from the ground state), t = k_BT/ħω. */
export function oscillator(t: number): Reduced {
  return einsteinProperties(t);
}

/**
 * Linear rigid rotor (a diatomic molecule's rotation): levels l(l+1) k_Bθ_rot with
 * degeneracy 2l + 1, at t = T/θ_rot. Summed directly; C → k_B (two rotational degrees of
 * freedom) at high t. Nuclear-spin statistics (ortho- and para-hydrogen) are left out, so this
 * is a heteronuclear molecule such as HD or HCl.
 */
export function rotor(t: number): Reduced {
  if (t <= 0) return { energy: 0, heatCapacity: 0, entropy: 0 };
  const lmax = Math.ceil(Math.sqrt(60 * t) + 6);
  const levels: Level[] = [];
  for (let l = 0; l <= lmax; l++) levels.push({ E: l * (l + 1), g: 2 * l + 1 });
  const c = canonical(levels, t);
  return { energy: c.energy, heatCapacity: c.heatCapacity, entropy: c.entropy };
}

/** Contributions to C_V/(N k_B) of a diatomic ideal gas, per molecule. */
export interface DiatomicHeatCapacity {
  readonly translation: number;
  readonly rotation: number;
  readonly vibration: number;
  readonly total: number;
}

/**
 * Heat capacity of a diatomic ideal gas at temperature T: 3/2 from translation, then
 * rotation switching on around θ_rot and vibration around θ_vib. The classical answer
 * (equipartition) would be 7/2 at every temperature.
 */
export function diatomicHeatCapacity(
  T: number,
  thetaRot: number,
  thetaVib: number,
): DiatomicHeatCapacity {
  const translation = 1.5;
  const rotation = rotor(T / thetaRot).heatCapacity;
  const vibration = oscillator(T / thetaVib).heatCapacity;
  return { translation, rotation, vibration, total: translation + rotation + vibration };
}

// --- Solids ----------------------------------------------------------------------------------

/** Einstein solid per atom (three oscillators), at t = T/θ_E: C/(N k_B) → 3 at high t. */
export function einsteinSolid3d(t: number): Reduced {
  const p = einsteinProperties(t);
  return { energy: 3 * p.energy, heatCapacity: 3 * p.heatCapacity, entropy: 3 * p.entropy };
}

/**
 * Debye solid per atom, at t = T/θ_D: sound waves up to a cut-off frequency instead of
 * independent oscillators.
 *
 *   C/(N k_B) = 9 t³ ∫₀^{1/t} x⁴ eˣ / (eˣ − 1)² dx,  U/(N k_B θ_D) = 9 t⁴ ∫₀^{1/t} x³/(eˣ − 1) dx.
 *
 * C → 3 (Dulong–Petit) at high t and (12π⁴/5) t³ at low t (the Debye T³ law).
 */
export function debye(t: number): Reduced {
  if (t <= 0) return { energy: 0, heatCapacity: 0, entropy: 0 };
  // Past x ≈ 60 the integrands are below 1e-20 of their peak.
  const xmax = Math.min(1 / t, 60);
  const panels = 64;
  const cInt = gaussLegendre(
    (x) => {
      if (x === 0) return 0;
      const em1 = exact.expm1(x);
      return (exact.pow(x, 4) * exact.exp(x)) / (em1 * em1);
    },
    0,
    xmax,
    panels,
  );
  const uInt = gaussLegendre(
    (x) => (x === 0 ? 0 : exact.pow(x, 3) / exact.expm1(x)),
    0,
    xmax,
    panels,
  );
  const energy = 9 * exact.pow(t, 4) * uInt;
  // S = (U − F)/T with F/(N k_B T) = 3 ln(1 − e^{−1/t}) − U/(3 N k_B T):
  // S/(N k_B) = 12 t³ ∫₀^{1/t} x³/(eˣ − 1) dx − 3 ln(1 − e^{−1/t}).
  const entropy = 12 * exact.pow(t, 3) * uInt - 3 * exact.log(-exact.expm1(-1 / t));
  return { energy, heatCapacity: 9 * exact.pow(t, 3) * cInt, entropy };
}

/** Debye's low-temperature law, C/(N k_B) = (12π⁴/5) (T/θ_D)³. */
export function debyeT3(t: number): number {
  return ((12 * exact.pow(Math.PI, 4)) / 5) * exact.pow(t, 3);
}

// --- Two-state paramagnet ----------------------------------------------------------------

/**
 * Ideal two-state paramagnet in the canonical ensemble, per spin, at x = μB/k_BT:
 * m = M/(Nμ) = tanh x, U/(NμB) = −tanh x, C/(N k_B) = x² sech² x, S/(N k_B) = ln(2 cosh x) − x tanh x.
 */
export function paramagnet(x: number): Reduced & { readonly magnetization: number } {
  const th = exact.tanh(x);
  const ax = Math.abs(x);
  // ln(2 cosh x) = |x| + ln(1 + e^{−2|x|}), stable for large |x|
  const ln2cosh = ax + exact.log1p(exact.exp(-2 * ax));
  const sech = 1 / exact.cosh(x);
  return {
    magnetization: th,
    energy: -th,
    heatCapacity: Number.isFinite(sech) ? x * x * sech * sech : 0,
    entropy: ln2cosh - x * th,
  };
}

/** Exact counting for N spins with N↑ aligned with the field (energy in units of μB). */
export interface ParamagnetState {
  readonly N: number;
  readonly Nup: number;
  /** U/(μB) = −(N↑ − N↓). */
  readonly energy: number;
  /** ln Ω = ln C(N, N↑). */
  readonly lnOmega: number;
  /**
   * k_BT/(μB) from 1/T = ∂S/∂U, by a centred difference over one spin flip each way. +∞ or −∞
   * at the midpoint (U = 0), NaN at the ends (no neighbour on one side). Negative when more
   * spins point against the field than along it.
   */
  readonly temperature: number;
}

export function paramagnetState(N: number, Nup: number): ParamagnetState {
  const lnOmega = lnBinomial(N, Nup);
  const energy = -(2 * Nup - N);
  let temperature = Number.NaN;
  if (Nup > 0 && Nup < N) {
    // U(N↑−1) − U(N↑+1) = 4 μB
    const dS = lnBinomial(N, Nup - 1) - lnBinomial(N, Nup + 1);
    // At U = 0 the entropy is flat: T jumps from +∞ to −∞ there.
    temperature = dS === 0 ? Infinity : 4 / dS;
  }
  return { N, Nup, energy, lnOmega, temperature };
}

/** Large-N temperature of a paramagnet, k_BT/(μB) = 2 / ln(N↑/N↓) (Stirling). */
export function paramagnetTemperatureStirling(N: number, Nup: number): number {
  return 2 / exact.log(Nup / (N - Nup));
}

// --- Ising model ---------------------------------------------------------------------------

/** Onsager's critical temperature of the square-lattice Ising model, k_BT_c/J = 2/ln(1 + √2). */
export const ISING_TC = 2 / exact.log(1 + Math.SQRT2);

/** Arithmetic–geometric mean. */
function agm(a: number, b: number): number {
  for (let i = 0; i < 60 && Math.abs(a - b) > 1e-15 * a; i++) {
    const an = (a + b) / 2;
    b = Math.sqrt(a * b);
    a = an;
  }
  return a;
}

/** Complete elliptic integral of the first kind K(k), modulus k ∈ [0, 1). */
export function ellipticK(k: number): number {
  return Math.PI / (2 * agm(1, Math.sqrt(1 - k * k)));
}

/**
 * Spontaneous magnetization per spin of the infinite square-lattice Ising model at
 * t = k_BT/J and zero field (Onsager 1948, proved by Yang 1952):
 * m = (1 − sinh⁻⁴(2/t))^{1/8} below T_c, 0 above.
 */
export function isingSpontaneousMagnetization(t: number): number {
  if (t <= 0) return 1;
  if (t >= ISING_TC) return 0;
  const s = exact.sinh(2 / t);
  return exact.pow(1 - 1 / exact.pow(s, 4), 1 / 8);
}

/**
 * Energy per spin of the infinite square-lattice Ising model at zero field (Onsager 1944),
 * in units of J:
 *   u = −coth(2β) [1 + (2/π)(2 tanh²(2β) − 1) K(κ)],  κ = 2 sinh(2β)/cosh²(2β),  β = J/k_BT.
 */
export function isingEnergyPerSpin(t: number): number {
  if (t <= 0) return -2;
  const b2 = 2 / t;
  const kappa = (2 * exact.sinh(b2)) / exact.cosh(b2) ** 2;
  const factor = 2 * exact.tanh(b2) ** 2 - 1;
  // At T_c, κ = 1 and K diverges, but its factor vanishes faster: the product tends to 0.
  const term = Math.abs(1 - kappa) < 1e-14 ? 0 : factor * ellipticK(Math.min(kappa, 1 - 1e-16));
  return -(1 / exact.tanh(b2)) * (1 + (2 / Math.PI) * term);
}

/** Density of states g(E, M) of an L × L periodic Ising lattice, by enumerating all 2^{L²} states. */
export interface IsingDensityOfStates {
  readonly L: number;
  /** Each entry: total energy (units of J, zero field), total magnetization, number of states. */
  readonly entries: readonly { readonly E: number; readonly M: number; readonly g: number }[];
}

export function isingDensityOfStates(L: number): IsingDensityOfStates {
  const N = L * L;
  if (N > 20) throw new RangeError('isingDensityOfStates: at most 20 spins (2^20 states)');
  const counts = new Map<string, { E: number; M: number; g: number }>();
  const total = exact.pow(2, N);
  for (let state = 0; state < total; state++) {
    let E = 0;
    let M = 0;
    for (let i = 0; i < N; i++) {
      const s = (state >> i) & 1 ? 1 : -1;
      M += s;
      const x = i % L;
      const y = (i - x) / L;
      const right = y * L + ((x + 1) % L);
      const down = ((y + 1) % L) * L + x;
      const sr = (state >> right) & 1 ? 1 : -1;
      const sd = (state >> down) & 1 ? 1 : -1;
      E -= s * (sr + sd);
    }
    const key = `${E},${M}`;
    const c = counts.get(key);
    if (c) c.g++;
    else counts.set(key, { E, M, g: 1 });
  }
  return { L, entries: [...counts.values()] };
}

/** Exact canonical averages per spin for a small Ising lattice at t = k_BT/J and field h (units of J). */
export interface IsingAverages {
  /** ⟨E⟩/N, including the field term −h Σs. */
  readonly energy: number;
  /** ⟨M⟩/N */
  readonly magnetization: number;
  /** ⟨|M|⟩/N */
  readonly absMagnetization: number;
  /** C/(N k_B) = (⟨E²⟩ − ⟨E⟩²)/(N t²) */
  readonly heatCapacity: number;
  /** χ per spin, (⟨M²⟩ − ⟨M⟩²)/(N t) */
  readonly susceptibility: number;
}

export function isingExact(dos: IsingDensityOfStates, t: number, h = 0): IsingAverages {
  const N = dos.L * dos.L;
  const energies = dos.entries.map((e) => e.E - h * e.M);
  const E0 = Math.min(...energies);
  let Z = 0;
  let e1 = 0;
  let e2 = 0;
  let m1 = 0;
  let am = 0;
  let m2 = 0;
  dos.entries.forEach((e, i) => {
    const w = e.g * exact.exp(-(energies[i]! - E0) / t);
    Z += w;
    e1 += w * energies[i]!;
    e2 += w * energies[i]! ** 2;
    m1 += w * e.M;
    am += w * Math.abs(e.M);
    m2 += w * e.M * e.M;
  });
  e1 /= Z;
  e2 /= Z;
  m1 /= Z;
  am /= Z;
  m2 /= Z;
  return {
    energy: e1 / N,
    magnetization: m1 / N,
    absMagnetization: am / N,
    heatCapacity: (e2 - e1 * e1) / (N * t * t),
    susceptibility: (m2 - m1 * m1) / (N * t),
  };
}

// --- Gravity ---------------------------------------------------------------------------------

/** Barometric (isothermal atmosphere) density ratio n(h)/n(0) = e^{−mgh/k_BT}, with mgh and kT in one unit. */
export function barometricRatio(mgh: number, kT: number): number {
  return exact.exp(-mgh / kT);
}

/**
 * Fraction of an isothermal atmosphere's molecules in each of `bins` equal slices of a column
 * of height L, with scale height H = k_BT/(mg): the barometric density e^{−y/H}, normalized
 * over 0 ≤ y ≤ L. H = ∞ (no gravity) gives equal slices.
 */
export function barometricBins(L: number, H: number, bins: number): number[] {
  const out: number[] = [];
  if (!Number.isFinite(H) || L / H < 1e-9) return Array.from({ length: bins }, () => 1 / bins);
  const total = -exact.expm1(-L / H);
  for (let i = 0; i < bins; i++) {
    const a = (i * L) / bins;
    const b = ((i + 1) * L) / bins;
    out.push((exact.exp(-a / H) * -exact.expm1(-(b - a) / H)) / total);
  }
  return out;
}

/** Mean height in a column of height L with barometric density e^{−y/H}: H − L/(e^{L/H} − 1). */
export function barometricMeanHeight(L: number, H: number): number {
  if (!Number.isFinite(H) || L / H < 1e-6) return L / 2;
  return H - L / exact.expm1(L / H);
}

/**
 * Canonical distribution of the number of quanta k held by N Einstein oscillators in contact
 * with a reservoir at temperature T, with x = e^{−ε/k_BT}: the Boltzmann factor x^k times the
 * number of ways g(k) = C(k + N − 1, k) to share k quanta among N oscillators,
 * P(k) = g(k) x^k (1 − x)^N. Returns P(0) … P(kMax).
 */
export function boltzmannQuanta(N: number, x: number, kMax: number): number[] {
  const out: number[] = [];
  const lnx = exact.log(x);
  const ln1x = exact.log1p(-x);
  for (let k = 0; k <= kMax; k++)
    out.push(exact.exp(lnBinomial(k + N - 1, k) + k * lnx + N * ln1x));
  return out;
}

/**
 * The Boltzmann factor x = e^{−ε/k_BT} of a reservoir of N_R Einstein oscillators holding q_R
 * quanta, from its temperature 1/k_BT = ∂ln Ω/∂E: x = q_R/(q_R + N_R) (Stirling). It is also
 * the large-reservoir limit of the exact ratio Ω_R(q_R − 1)/Ω_R(q_R) = q_R/(q_R + N_R − 1).
 */
export function reservoirBoltzmannFactor(NR: number, qR: number): number {
  return qR / (qR + NR);
}
