export * as idealGasProcess from './ideal-gas-process.js';
export * as thermalContact from './thermal-contact.js';
export * as einsteinSolid from './einstein-solid.js';
export * as maxwellBoltzmann from './maxwell-boltzmann.js';
export * as virial from './virial.js';
export * as collision from './collision.js';
export * as statMech from './stat-mech.js';
export * as realGas from './real-gas.js';
export * as heatTransfer from './heat-transfer.js';
// Real fluids are a separate entry, `@simengr/equations/real-fluids`: their tables (~36 KB gzipped)
// load only on pages that draw a cycle.
export * as fluctuations from './fluctuations.js';
export * as information from './information.js';
export * as headLoss from './head-loss.js';
