import { describe, expect, it } from 'vitest';
import { DIM, dim, dimEquals, formatDimension } from './dimension.js';
import { UnitError, convert, parseQuantity, parseUnit, toSI } from './units.js';

describe('dimensions', () => {
  it('formats SI dimensions', () => {
    expect(formatDimension(DIM.pressure)).toBe('m⁻¹·kg·s⁻²');
    expect(formatDimension(DIM.none)).toBe('1');
  });
});

describe('unit parsing', () => {
  it('parses compound units into the right dimension and factor', () => {
    const u = parseUnit('J/(mol·K)');
    expect(dimEquals(u.dimension, DIM.molarHeatCapacity)).toBe(true);
    expect(u.factor).toBe(1);
    expect(dimEquals(parseUnit('kg m^-1 s^-2').dimension, DIM.pressure)).toBe(true);
    expect(dimEquals(parseUnit('W/m²').dimension, DIM.irradiance)).toBe(true);
    expect(dimEquals(parseUnit('m³').dimension, DIM.volume)).toBe(true);
    expect(parseUnit('kJ/kg').factor).toBe(1000);
    expect(parseUnit('g/cm^3').factor).toBeCloseTo(1000, 10);
  });

  it('understands SI prefixes without confusing them with units', () => {
    expect(parseUnit('kPa').factor).toBe(1e3);
    expect(parseUnit('mL').factor).toBeCloseTo(1e-6, 20);
    expect(parseUnit('min').factor).toBe(60);
    expect(parseUnit('mmol').factor).toBeCloseTo(1e-3, 18);
    expect(parseUnit('µm').factor).toBeCloseTo(1e-6, 20);
    expect(parseUnit('ms').factor).toBeCloseTo(1e-3, 18);
    expect(dimEquals(parseUnit('mol').dimension, dim({ mol: 1 }))).toBe(true);
  });

  it('rejects unknown units and affine temperatures inside compound units', () => {
    expect(() => parseUnit('furlong')).toThrow(UnitError);
    expect(() => parseUnit('J/(kg·°C)')).toThrow(/affine/);
  });
});

describe('conversion', () => {
  it('converts temperature scales', () => {
    expect(toSI(0, '°C')).toBeCloseTo(273.15, 12);
    expect(convert(100, '°C', '°F')).toBeCloseTo(212, 10);
    expect(convert(-40, '°F', '°C')).toBeCloseTo(-40, 10);
    expect(convert(300, 'K', '°C')).toBeCloseTo(26.85, 10);
  });

  it('converts pressure, volume and energy', () => {
    expect(convert(1, 'atm', 'kPa')).toBeCloseTo(101.325, 12);
    expect(convert(1, 'bar', 'Pa')).toBe(1e5);
    expect(convert(760, 'Torr', 'atm')).toBeCloseTo(1, 12);
    expect(convert(22.4, 'L', 'm³')).toBeCloseTo(0.0224, 12);
    expect(convert(1, 'kcal', 'J')).toBeCloseTo(4184, 9);
    expect(convert(1, 'eV', 'J')).toBe(1.602176634e-19);
  });

  it('refuses to convert between different dimensions', () => {
    expect(() => convert(1, 'J', 'Pa')).toThrow(UnitError);
  });
});

describe('parseQuantity (answer checking)', () => {
  it('reads numbers with units', () => {
    expect(parseQuantity('233 kPa').si).toBeCloseTo(233_000, 9);
    expect(parseQuantity('2.33 bar').si).toBeCloseTo(233_000, 9);
    expect(parseQuantity('1.2e5 Pa').si).toBe(120_000);
    expect(parseQuantity('3 × 10^5 Pa').si).toBeCloseTo(300_000, 9);
    expect(parseQuantity('27 °C').si).toBeCloseTo(300.15, 12);
    expect(parseQuantity('300K').si).toBe(300);
    expect(parseQuantity('−5 J').si).toBe(-5);
    expect(parseQuantity('0.4').si).toBe(0.4);
  });

  it('checks the dimension when one is expected', () => {
    expect(() => parseQuantity('5 kg', DIM.pressure)).toThrow(UnitError);
    expect(parseQuantity('5 atm', DIM.pressure).si).toBeCloseTo(506_625, 9);
  });
});
