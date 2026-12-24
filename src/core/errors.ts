export type ErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_CITY"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "NOT_FOUND";

/** An expected failure that is safe to show to the caller. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly nextStep?: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
