import { z } from "zod";

const MESSAGE = "Points pot per car must be 0 or more, with no more than 2 decimals";

/** The Settings field for the pot's dollars per car. Blank is refused, never read as 0. */
export const potPerCarSchema = z
  .string({ error: MESSAGE })
  .transform((v) => v.replace(/[$,\s]/g, ""))
  .refine((v) => /^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(v), MESSAGE)
  .transform(Number);
