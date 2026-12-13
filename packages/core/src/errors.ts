/** Business rule failures. The API maps `code` to an HTTP status. */
export type DomainErrorCode =
  | 'not_found'
  | 'invalid_state'
  | 'invalid_input'
  | 'forbidden'
  /** The subscription plan's limit is reached; upgrading lifts it. */
  | 'plan_limit'
  /** Too many of something in a short time; it can be tried again later. */
  | 'rate_limited'

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'DomainError'
  }
}
