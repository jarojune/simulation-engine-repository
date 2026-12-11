/** The name of an engine's conformance suite, which `buildVerification` looks for. */
export function suiteName(engineId: string): string {
  return `${engineId}: conformance`;
}
