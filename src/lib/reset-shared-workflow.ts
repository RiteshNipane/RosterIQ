type WorkflowCleanupActions = {
  listNotificationIds(): Promise<string[]>;
  deleteNotificationReads(ids: string[]): Promise<unknown>;
  deleteLeaves(): Promise<unknown>;
  deleteNotifications(): Promise<unknown>;
  deleteApprovals(): Promise<unknown>;
};

export async function clearSharedDemoWorkflowData(actions: WorkflowCleanupActions): Promise<void> {
  const noticeIds = await actions.listNotificationIds();
  if (noticeIds.length) await actions.deleteNotificationReads(noticeIds);
  await actions.deleteLeaves();
  await actions.deleteNotifications();
  await actions.deleteApprovals();
}
