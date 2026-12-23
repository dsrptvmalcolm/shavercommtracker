import { z } from "zod";

const MESSAGE = "Points pot per car must be 0 or more, with no more than 2 decimals";
const MAX_PER_CAR = 10_000;

/** Plain digits or commas as thousands separators (so "62,50" isn't read as 6250), up to 2 decimals. */
const AMOUNT = /^((\d+|[1-9]\d{0,2}(,\d{3})+)(\.\d{0,2})?|\.\d{1,2})$/;

/** The Settings field for the pot's dollars per car. Blank is refused, never read as 0. */
export const potPerCarSchema = z
  .string({ error: MESSAGE })
  .transform((v) => v.replace(/[$\s]/g, ""))
  .refine((v) => AMOUNT.test(v), { error: MESSAGE, abort: true })
  .transform((v) => Number(v.replaceAll(",", "")))
  .refine((n) => n <= MAX_PER_CAR, "Points pot per car can't be more than $10,000");
