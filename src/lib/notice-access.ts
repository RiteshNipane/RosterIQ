export function isNoticeVisible(notice: Record<string, unknown>, role: string, employeeId: string | null): boolean {
  if (role === "OPS_MANAGER") return notice.user_role === "OPS_MANAGER";
  return Boolean(employeeId && notice.recipient_employee_id === employeeId);
}
