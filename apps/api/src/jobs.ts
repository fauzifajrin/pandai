// Queue names and payloads shared by the API (send) and the worker (work).
export const queues = {
  ping: 'system.ping',
  invoiceReminders: 'invoices.reminders',
} as const

export type JobData = {
  [queues.ping]: { at: string }
  [queues.invoiceReminders]: Record<string, never>
}
