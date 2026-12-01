/** Shape returned by GET /api/credits — shared by the route and the widget. */
export interface CreditsPayload {
  /** Remaining credits for the current billing period. */
  balance: number;
  /** Credits included in the plan, used for the progress bar. */
  included: number;
  currency: string;
  planName: string;
  /** ISO date of the next renewal. */
  renewsOn: string;
}
