// On its own so the request form doesn't send zod to phones
/** Lot org can be sent without a note. `save_point_request` has the same rule. */
export const needsNote = (itemId: string): boolean => itemId !== "lot_org";
