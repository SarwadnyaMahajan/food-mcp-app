export type ErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_CITY"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "ALLERGEN_BLOCKED"
  | "ALLERGEN_UNVERIFIED"
  | "DIET_BLOCKED"
  | "RESTAURANT_CLOSED"
  | "OUT_OF_DELIVERY_AREA"
  | "RESTAURANT_CONFLICT"
  | "CART_EMPTY"
  | "OVER_MAX_TOTAL"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "OFFER_NOT_USABLE"
  /** The food cannot arrive at the time they asked for. */
  | "TIME_NOT_POSSIBLE"
  /** The order itself shows that there is no problem, or not yet. */
  | "NOTHING_TO_FIX"
  | "CART_CHANGED"
  | "NEEDS_RECONFIRMATION"
  | "NOT_CANCELLABLE"
  | "PROFILE_MISSING"
  | "VOICE_OFF"
  /** The operator has paused ordering. */
  | "ORDERS_PAUSED"
  /** This token may look but not change anything. */
  | "READ_ONLY"
  | "FORBIDDEN"
  /** Too many people at once. */
  | "OVERLOADED"
  | "BUSY";

/** An expected failure that is safe to show to the caller. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly nextStep?: string,
    /** Extra facts the caller may need, such as an order id. Never put private data here. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
