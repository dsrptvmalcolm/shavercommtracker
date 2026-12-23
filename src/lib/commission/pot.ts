export type PointStanding = { staffId: string; points: number };
export type PotShare = PointStanding & { amount: number }; // dollars, 2 decimals

// Splits a monthly pot by share of points, working in whole cents so no
// floating-point error can change who gets a leftover cent. Each share is
// floored, then leftover cents go to the largest remainders (ties by staffId).
export const splitPot = (pot: number, standings: PointStanding[]): PotShare[] => {
  const eligible = standings
    .filter((s) => s.points > 0)
    .sort((a, b) => (a.staffId < b.staffId ? -1 : a.staffId > b.staffId ? 1 : 0));
  const teamPoints = eligible.reduce((t, s) => t + s.points, 0);
  if (teamPoints === 0) return [];

  const cents = Math.round(pot * 100);
  const base = eligible.map((s) => Math.floor((cents * s.points) / teamPoints));
  const remainders = eligible.map((s) => (cents * s.points) % teamPoints);
  const leftover = cents - base.reduce((t, c) => t + c, 0);

  const byRemainder = eligible
    .map((_, i) => i)
    .sort((i, j) => remainders[j] - remainders[i] || (i - j));
  const extra = new Set(byRemainder.slice(0, leftover));

  return eligible.map((s, i) => ({
    ...s,
    amount: (base[i] + (extra.has(i) ? 1 : 0)) / 100,
  }));
};

// Projected share for one person, for display before the month closes.
export const estimateShare = (pot: number, points: number, teamPoints: number): number => {
  if (teamPoints <= 0) return 0;
  return Math.round((Math.round(pot * 100) * points) / teamPoints) / 100;
};
