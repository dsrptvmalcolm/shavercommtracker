import { shiftMonth } from "./months";

/**
 * Months the history table lists: the current one back to the first with a record, newest first.
 * `recorded` is every month the person has cars, a paid record or a spiff (a pot payout is one), in any order.
 */
export const historyMonths = (recorded: string[], current: string): string[] => {
  const first = recorded.filter((m) => m <= current).sort()[0] ?? current;
  const months: string[] = [];
  for (let m = current; m >= first; m = shiftMonth(m, -1)) months.push(m);
  return months;
};
