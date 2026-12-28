/**
 * Heat transfer, radiation and diffusion (curriculum Unit 5).
 *
 * - Conduction: thermal resistances in series and parallel, the steady linear profile,
 *   the heat kernel (spreading of a point pulse) and the transient slab with convective
 *   faces, whose eigenvalues ζ_n solve ζ tan ζ = Bi.
 * - Convection: lumped (Newton) cooling and the Biot number that decides when it applies.
 * - Radiation: the Planck spectrum, band fractions, gray-body exchange and the colour of a
 *   black body.
 * - Diffusion: lattice random walks and the Langevin equation, whose mean squared
 *   displacement follows Ornstein–Fürth and tends to 2dDt with D = k_B T / ζ (Einstein).
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { b_Wien, c as C_LIGHT, h as H_PLANCK, k_B, sigma_SB } from '@simengr/kernel/constants';
import { exact, gaussLegendre } from '@simengr/kernel';
import { brent } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';

const SIGMA = sigma_SB.value;
const KB = k_B.value;
const HC = H_PLANCK.value * C_LIGHT.value;

// --- Conduction ----------------------------------------------------------------------

/** Conduction resistance of a slab, R = L/(kA), in K/W. */
export function slabResistance(L: number, k: number, A = 1): number {
  return L / (k * A);
}

/** Convection resistance of a surface, R = 1/(hA), in K/W. */
export function convectionResistance(h: number, A = 1): number {
  return 1 / (h * A);
}

/** Resistances in series add. */
export function seriesResistance(rs: readonly number[]): number {
  return rs.reduce((s, r) => s + r, 0);
}

/** Resistances in parallel add as conductances. */
export function parallelResistance(rs: readonly number[]): number {
  return 1 / rs.reduce((s, r) => s + 1 / r, 0);
}

export interface Layer {
  /** Thickness, m. */
  readonly L: number;
  /** Thermal conductivity, W/(m·K). */
  readonly k: number;
}

export interface WallSolution {
  /** Heat flow, W (positive from the hot face to the cold face). */
  readonly Qdot: number;
  /** Total resistance, K/W. */
  readonly R: number;
  /** Temperatures at the faces and interfaces, from the hot side: layers.length + 1 values. */
  readonly temps: readonly number[];
}

/**
 * Steady conduction through layers in series between two fixed face temperatures.
 * The same heat flows through every layer, so each drops a share of ΔT proportional to its
 * resistance.
 */
export function seriesWall(layers: readonly Layer[], T1: number, T2: number, A = 1): WallSolution {
  const rs = layers.map((l) => slabResistance(l.L, l.k, A));
  const R = seriesResistance(rs);
  const Qdot = (T1 - T2) / R;
  const temps = [T1];
  let T = T1;
  for (const r of rs) {
    T -= Qdot * r;
    temps.push(T);
  }
  temps[temps.length - 1] = T2;
  return { Qdot, R, temps };
}

/** Steady temperature at x in a uniform slab of thickness L with faces at T1 (x = 0) and T2. */
export function linearProfile(x: number, L: number, T1: number, T2: number): number {
  return T1 + ((T2 - T1) * x) / L;
}

/**
 * Heat kernel in d dimensions: the temperature rise per unit of deposited heat capacity
 * (E/(ρc) = 1) a distance r from a point pulse after time t, (4παt)^{−d/2} e^{−r²/(4αt)}.
 * It integrates to 1 over space at every time, and its variance per axis is 2αt.
 */
export function heatKernel(r: number, t: number, alpha: number, d: 1 | 2 | 3 = 1): number {
  const s = 4 * alpha * t;
  return exact.pow(Math.PI * s, -d / 2) * exact.exp((-r * r) / s);
}

/**
 * The first n positive roots of ζ tan ζ = Bi, the eigenvalues of a slab of half-thickness L
 * cooled by convection on both faces (Bi = hL/k). Root n lies in (nπ, nπ + π/2).
 */
export function slabEigenvalues(Bi: number, n = 20): number[] {
  const out: number[] = [];
  // ζ sin ζ − Bi cos ζ has the same roots without the poles of tan.
  const f = (z: number) => z * exact.sin(z) - Bi * exact.cos(z);
  for (let i = 0; i < n; i++) {
    const a = i * Math.PI;
    const b = a + Math.PI / 2;
    out.push(brent(f, a === 0 ? 0 : a, b, { tol: 1e-15 }).root);
  }
  return out;
}

export interface SlabSolution {
  /** Eigenvalues ζ_n of ζ tan ζ = Bi. */
  readonly zeta: readonly number[];
  /** Mean dimensionless temperature θ̄/θ_i at Fourier number Fo. */
  mean(Fo: number): number;
  /** Centre-plane dimensionless temperature θ_0/θ_i. */
  centre(Fo: number): number;
  /** Surface dimensionless temperature θ_s/θ_i. */
  surface(Fo: number): number;
}

/**
 * Exact eigenfunction series for a slab of half-thickness L (Bi = hL/k) cooled on both faces,
 * θ/θ_i = Σ C_n cos(ζ_n x/L) e^{−ζ_n² Fo}, C_n = 4 sin ζ_n/(2ζ_n + sin 2ζ_n). The eigenvalues
 * are found once, so the result is cheap to evaluate at many times.
 */
export function slabSolution(Bi: number, terms = 60): SlabSolution {
  const zeta = slabEigenvalues(Bi, terms);
  const C = zeta.map((z) => (4 * exact.sin(z)) / (2 * z + exact.sin(2 * z)));
  const series = (Fo: number, w: (z: number) => number) => {
    let sum = 0;
    for (let n = 0; n < zeta.length; n++) {
      const z = zeta[n]!;
      sum += C[n]! * w(z) * exact.exp(-z * z * Fo);
    }
    return sum;
  };
  return {
    zeta,
    mean: (Fo) => series(Fo, (z) => exact.sin(z) / z),
    centre: (Fo) => series(Fo, () => 1),
    surface: (Fo) => series(Fo, (z) => exact.cos(z)),
  };
}

/**
 * Mean dimensionless temperature θ̄/θ_i = (T̄ − T∞)/(T_i − T∞) of a slab (half-thickness L,
 * Bi = hL/k) at Fourier number Fo = αt/L², from the exact eigenfunction series.
 */
export function slabMeanTemperature(Bi: number, Fo: number, terms = 60): number {
  return slabSolution(Bi, terms).mean(Fo);
}

/** Centre-plane dimensionless temperature of the slab, θ_0/θ_i. */
export function slabCenterTemperature(Bi: number, Fo: number, terms = 60): number {
  return slabSolution(Bi, terms).centre(Fo);
}

// --- Convection and lumped cooling -----------------------------------------------------

/** Biot number Bi = h L_c / k. */
export function biotNumber(h: number, Lc: number, k: number): number {
  return (h * Lc) / k;
}

/** Lumped time constant τ = C/(hA). */
export function lumpedTimeConstant(C: number, h: number, A: number): number {
  return C / (h * A);
}

/** Newton cooling: T(t) = T∞ + (T₀ − T∞) e^{−t/τ}. */
export function newtonCooling(t: number, T0: number, Tinf: number, tau: number): number {
  return Tinf + (T0 - Tinf) * exact.exp(-t / tau);
}

/** Time for a lumped body to cool from T0 to T, t = τ ln((T₀ − T∞)/(T − T∞)). */
export function coolingTime(T: number, T0: number, Tinf: number, tau: number): number {
  return tau * exact.log((T0 - Tinf) / (T - Tinf));
}

// --- Radiation ---------------------------------------------------------------------------

/** Planck spectral exitance M_λ = 2πhc²/λ⁵ / (e^{hc/λk_BT} − 1), in W/m³ (W per m² per m). */
export function planckExitance(lambda: number, T: number): number {
  const x = HC / (lambda * KB * T);
  return (2 * Math.PI * HC * C_LIGHT.value) / exact.pow(lambda, 5) / exact.expm1(x);
}

/** Wavelength of the peak of M_λ, λ_max = b/T. */
export function peakWavelength(T: number): number {
  return b_Wien.value / T;
}

/** Total exitance of a black body, σT⁴. */
export function blackbodyExitance(T: number): number {
  return SIGMA * exact.pow(T, 4);
}

/**
 * Fraction of black-body emission at wavelengths below λ, F(0→λT), as a function of λT
 * (m·K): 15/π⁴ ∫_x^∞ u³/(e^u − 1) du with x = hc/(λk_BT).
 */
export function bandFraction(lambdaT: number): number {
  if (!(lambdaT > 0)) return 0;
  const x = HC / (lambdaT * KB);
  const norm = 15 / exact.pow(Math.PI, 4);
  if (x >= 4) {
    // Σ e^{−nx}/n (x³ + 3x²/n + 6x/n² + 6/n³): converges like e^{−4n}.
    let sum = 0;
    for (let n = 1; n <= 40; n++) {
      const term =
        (exact.exp(-n * x) / n) *
        (exact.pow(x, 3) + (3 * x * x) / n + (6 * x) / n ** 2 + 6 / exact.pow(n, 3));
      sum += term;
      if (term < 1e-18 * sum) break;
    }
    return norm * sum;
  }
  // 1 − (integral from 0 to x); the integrand u³/(e^u − 1) → u² is smooth at 0.
  const g = (u: number) => (u === 0 ? 0 : (u * u * u) / exact.expm1(u));
  return 1 - norm * gaussLegendre(g, 0, x, 64);
}

/** Fraction of black-body emission between two wavelengths at temperature T. */
export function bandFractionBetween(lambda1: number, lambda2: number, T: number): number {
  return bandFraction(lambda2 * T) - bandFraction(lambda1 * T);
}

/** Net power a small gray body (ε, A) at T exchanges with large surroundings at T_sur. */
export function smallBodyExchange(eps: number, A: number, T: number, Tsur: number): number {
  return eps * SIGMA * A * (exact.pow(T, 4) - exact.pow(Tsur, 4));
}

/** Net flux between two large parallel gray plates, σ(T₁⁴ − T₂⁴)/(1/ε₁ + 1/ε₂ − 1). */
export function parallelPlatesFlux(T1: number, T2: number, eps1: number, eps2: number): number {
  return (SIGMA * (exact.pow(T1, 4) - exact.pow(T2, 4))) / (1 / eps1 + 1 / eps2 - 1);
}

/**
 * Radiative heat transfer coefficient h_r = εσ(T + T_sur)(T² + T_sur²), so that the
 * exchange can be written like convection, h_r A (T − T_sur).
 */
export function radiativeCoefficient(eps: number, T: number, Tsur: number): number {
  return eps * SIGMA * (T + Tsur) * (T * T + Tsur * Tsur);
}

/** Two-lobe Gaussian used by the colour-matching fit. */
function lobe(l: number, mu: number, s1: number, s2: number): number {
  const t = (l - mu) / (l < mu ? s1 : s2);
  return exact.exp(-0.5 * t * t);
}

/**
 * CIE 1931 2° colour-matching functions (λ in nm), from the multi-lobe fit of Wyman, Sloan
 * and Shirley, "Simple Analytic Approximations to the CIE XYZ Color Matching Functions",
 * JCGT 2(2), 2013. Accurate to a few per cent, ample for display colour.
 */
export function colorMatching(lnm: number): [number, number, number] {
  const x =
    1.056 * lobe(lnm, 599.8, 37.9, 31.0) +
    0.362 * lobe(lnm, 442.0, 16.0, 26.7) -
    0.065 * lobe(lnm, 501.1, 20.4, 26.2);
  const y = 0.821 * lobe(lnm, 568.8, 46.9, 40.5) + 0.286 * lobe(lnm, 530.9, 16.3, 31.1);
  const z = 1.217 * lobe(lnm, 437.0, 11.8, 36.0) + 0.681 * lobe(lnm, 459.0, 26.0, 13.8);
  return [x, y, z];
}

export interface BlackbodyColor {
  /** CIE 1931 chromaticity. */
  readonly x: number;
  readonly y: number;
  /** Gamma-encoded sRGB in [0, 1], scaled so the largest channel is 1. */
  readonly rgb: readonly [number, number, number];
  /** The same colour as #rrggbb. */
  readonly hex: string;
}

function srgbEncode(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * exact.pow(v, 1 / 2.4) - 0.055;
}

/**
 * Colour of a black body at T: the Planck spectrum weighted by the colour-matching functions
 * (360–830 nm), converted to sRGB. Brightness is normalised away; only the hue is kept.
 */
export function blackbodyColor(T: number): BlackbodyColor {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let l = 360; l <= 830; l += 1) {
    const m = planckExitance(l * 1e-9, T);
    const [xb, yb, zb] = colorMatching(l);
    X += m * xb;
    Y += m * yb;
    Z += m * zb;
  }
  const s = X + Y + Z;
  const x = X / s;
  const y = Y / s;
  // XYZ (Y = 1) → linear sRGB (D65), IEC 61966-2-1.
  const Xn = x / y;
  const Zn = (1 - x - y) / y;
  const lin = [
    3.2406 * Xn - 1.5372 - 0.4986 * Zn,
    -0.9689 * Xn + 1.8758 + 0.0415 * Zn,
    0.0557 * Xn - 0.204 + 1.057 * Zn,
  ].map((v) => Math.max(0, v));
  const top = Math.max(...lin);
  const rgb = lin.map((v) => (v === top ? 1 : srgbEncode(v / top))) as [number, number, number];
  const hex =
    '#' +
    rgb
      .map((v) =>
        Math.round(Math.min(1, Math.max(0, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  return { x, y, rgb, hex };
}

// --- Diffusion and Brownian motion ---------------------------------------------------------

/** Diffusion coefficient of a lattice walk with step ℓ every τ in d dimensions, ℓ²/(2dτ). */
export function randomWalkD(step: number, tau: number, d: number): number {
  return (step * step) / (2 * d * tau);
}

/** Einstein relation D = k_B T / ζ. */
export function einsteinD(T: number, zeta: number): number {
  return (KB * T) / zeta;
}

/** Stokes drag on a sphere, ζ = 6πηr. */
export function stokesDrag(eta: number, r: number): number {
  return 6 * Math.PI * eta * r;
}

/**
 * Ornstein–Fürth mean squared displacement of a Langevin particle with momentum relaxation
 * time τ_p = m/ζ: 2dD[t − τ_p(1 − e^{−t/τ_p})]. Ballistic (d k_BT/m · t²) for t ≪ τ_p and
 * diffusive (2dDt) for t ≫ τ_p.
 */
export function ornsteinFurthMsd(t: number, D: number, tauP: number, d: number): number {
  return 2 * d * D * (t + tauP * exact.expm1(-t / tauP));
}

export interface WalkOptions {
  readonly walkers: number;
  readonly steps: number;
  readonly d: 1 | 2 | 3;
  /** Step length (default 1). */
  readonly step?: number;
}

/**
 * Ensemble of lattice random walks: each step moves along one random axis by ±ℓ. Returns
 * ⟨r²⟩ after 0 … steps steps (length steps + 1); its expectation is n ℓ².
 */
export function randomWalkMsd(rng: Rng, { walkers, steps, d, step = 1 }: WalkOptions): number[] {
  const pos = new Float64Array(walkers * d);
  const msd = [0];
  for (let s = 1; s <= steps; s++) {
    let sum = 0;
    for (let w = 0; w < walkers; w++) {
      const axis = rng.int(d);
      pos[w * d + axis]! += rng.next() < 0.5 ? -step : step;
      let r2 = 0;
      for (let a = 0; a < d; a++) r2 += pos[w * d + a]! ** 2;
      sum += r2;
    }
    msd.push(sum / walkers);
  }
  return msd;
}

export interface LangevinOptions {
  readonly particles: number;
  readonly steps: number;
  readonly dt: number;
  readonly d: 1 | 2 | 3;
  readonly mass: number;
  /** Drag coefficient ζ. */
  readonly zeta: number;
  /** k_B T. */
  readonly kT: number;
  /** Record ⟨r²⟩ every this many steps (default 1). */
  readonly every?: number;
}

export interface LangevinResult {
  /** Times of the samples (t = 0 first). */
  readonly t: number[];
  readonly msd: number[];
  /** ⟨v²⟩ at the end, which should equal d k_BT/m. */
  readonly v2: number;
}

/**
 * Free Langevin particles, m dv = −ζ v dt + √(2ζk_BT) dW, integrated with the BAOAB
 * splitting: half drift, exact Ornstein–Uhlenbeck velocity update, half drift. Velocities
 * start from the Maxwell–Boltzmann distribution so the ensemble is stationary.
 */
export function langevinMsd(rng: Rng, o: LangevinOptions): LangevinResult {
  const { particles, steps, dt, d, mass, zeta, kT, every = 1 } = o;
  const n = particles * d;
  const x = new Float64Array(n);
  const v = new Float64Array(n);
  const vth = Math.sqrt(kT / mass);
  for (let i = 0; i < n; i++) v[i] = vth * rng.normal();
  const cdec = exact.exp((-zeta / mass) * dt);
  const kick = vth * Math.sqrt(1 - cdec * cdec);
  const t = [0];
  const msd = [0];
  for (let s = 1; s <= steps; s++) {
    for (let i = 0; i < n; i++) {
      let xi = x[i]! + 0.5 * dt * v[i]!;
      const vi = cdec * v[i]! + kick * rng.normal();
      xi += 0.5 * dt * vi;
      x[i] = xi;
      v[i] = vi;
    }
    if (s % every === 0) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += x[i]! ** 2;
      t.push(s * dt);
      msd.push(sum / particles);
    }
  }
  let v2 = 0;
  for (let i = 0; i < n; i++) v2 += v[i]! ** 2;
  return { t, msd, v2: v2 / particles };
}

// --- Entropy production (curriculum 6.1) ----------------------------------------------------

/**
 * Entropy produced per second when heat Q̇ flows from a reservoir at T_h to one at T_c:
 * σ = Q̇(1/T_c − 1/T_h) ≥ 0 (W/K). In a steady state the conductor between them stores
 * nothing, so this is also the net entropy it exports to the reservoirs.
 */
export function entropyProductionRate(Qdot: number, Th: number, Tc: number): number {
  return Qdot * (1 / Tc - 1 / Th);
}

/**
 * Local entropy production density in a conductor, k|∇T|²/T² (W/(K·m³)). Integrated over a
 * slab with the steady linear profile it gives kA·ΔT²/(L·T_h·T_c) = Q̇(1/T_c − 1/T_h).
 */
export function entropyProductionDensity(k: number, gradT: number, T: number): number {
  return (k * gradT * gradT) / (T * T);
}

/** Steady entropy production of a slab of conductivity k, area A and thickness L, W/K. */
export function slabEntropyProduction(
  k: number,
  A: number,
  L: number,
  Th: number,
  Tc: number,
): number {
  return (k * A * (Th - Tc) ** 2) / (L * Th * Tc);
}
