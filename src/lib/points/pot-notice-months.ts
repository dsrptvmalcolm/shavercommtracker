import { monthLabel, shiftMonth } from "../months";

/** How far back the current month's view looks for pots still open. */
const LOOK_BACK = 3;

/** The months whose pot the notice should check for the month being viewed, oldest first. */
export const potMonthsToCheck = (viewed: string, current: string, start: string): string[] => {
  if (viewed > current) return [];
  const months =
    viewed < current ? [viewed] : Array.from({ length: LOOK_BACK }, (_, i) => shiftMonth(current, i - LOOK_BACK));
  return months.filter((m) => m >= start);
};

/** "January", or "December 2027" when it isn't in the current year. */
export const potMonthName = (month: string, current: string): string =>
  month.slice(0, 4) === current.slice(0, 4) ? monthLabel(month).split(" ")[0] : monthLabel(month);
