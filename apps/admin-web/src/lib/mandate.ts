/**
 * AutoPay mandate states, safe to import anywhere (no server code).
 * `mandateStatus` is Razorpay's status for the school's subscription.
 */

/**
 * States in which AutoPay will still charge: approved and waiting for its
 * first charge, charging, or retrying a failed charge.
 */
const LIVE_MANDATE_STATES = ["authenticated", "active", "pending"];

export const hasLiveMandate = (mandateStatus?: string | null) =>
  Boolean(mandateStatus && LIVE_MANDATE_STATES.includes(mandateStatus));

/** Razorpay's final states: a mandate never comes back from one. */
export const ENDED_MANDATE_STATES = ["cancelled", "completed", "expired"];

/** A charge failed and Razorpay is retrying, or has stopped retrying. */
export const isMandateFailing = (mandateStatus?: string | null) =>
  mandateStatus === "pending" || mandateStatus === "halted";
