// Queue names and payloads shared by the API (send) and the worker (work).
export const queues = {
  ping: 'system.ping',
} as const

export type JobData = {
  [queues.ping]: { at: string }
}
