/**
 * Who the Store page lists for a month, and how many of them count as salespeople.
 * Someone with only a pot payout is listed, so their pay shows, but isn't on the team: they get no store volume spiff.
 */
export const storeRoster = <T extends { id: string }>(
  staff: T[],
  teamIds: ReadonlySet<string>,
  potIds: ReadonlySet<string>,
): { listed: T[]; teamSize: number } => {
  const listed = staff.filter((s) => teamIds.has(s.id) || potIds.has(s.id));
  return { listed, teamSize: listed.filter((s) => teamIds.has(s.id)).length };
};
