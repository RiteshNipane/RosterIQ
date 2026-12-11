export function canUseDemoApproval(input: { demoMode: boolean; role: string; requested: boolean }): boolean {
  return input.demoMode && input.role === "OPS_MANAGER" && input.requested;
}
