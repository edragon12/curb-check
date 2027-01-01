/** Official SDOT street-parking payment guidance for Seattle Beta. */
export const SEATTLE_PAYMENT_NOTE =
  "Pay at a pay station or with the PayByPhone app using the Mobile Payment Zone Number for the side of the street where you parked. Look for the zone number on the pay station or signage.";

export const SEATTLE_PAYMENT_COMPACT = "Pay at the pay station or PayByPhone. Check posted signs for the zone.";

export function seattlePaymentNote(options: { feeExempt: boolean; zoneKnown: boolean }): string | null {
  if (options.feeExempt) return null;
  if (!options.zoneKnown) return "Check posted signs / payment app.";
  return SEATTLE_PAYMENT_COMPACT;
}
