# 0004 — Points pot payouts and private photo storage

**Date:** 2026-12-23
**Status:** Accepted (design approved by Malcolm)

## Context
Every car sold adds to a monthly team pot that salespeople split by approved points, and each point can carry evidence (optional since later that day, decided by Malcolm) that may be a phone photo showing customer names. The pot has to reach pay without a spreadsheet and without finished months changing on their own. Design: `docs/superpowers/specs/2026-12-23-points-pot-design.md`.

## Decision
- **An admin closes each finished month** (Malcolm's pick). Closing stores the cars, per-car amount, pot and each person's points and amount, and adds the payouts as spiffs (`adjustments`). Only reopening undoes it.
- **The app calculates the split; the database verifies it.** `splitPot` in `src/lib/commission/pot.ts` is the only copy of the formula. `close_pot` checks the submitted figures against its own cars, points and pot, and refuses them if anything changed since the admin reviewed them.
- **Photos live in the private `point-photos` Supabase bucket**, readable by their owner and admins. The phone uploads straight to storage through a signed upload link.

## Alternatives rejected
- Automatic share inside commission totals — pay totals could drop when a teammate earned a point, and late changes would alter finished months.
- Tracking points only — commission totals would not match what people are paid.
- A second copy of the split formula in SQL — two copies of a pay rule.
- Sending photos through our server — Vercel limits requests to 4.5 MB.
- Public photo links — photos may show customer names.

## Consequences
- One extra step a month; pay screens show a notice while a finished month's pot is open.
- A closed payout does not follow later deal edits; admins see a note with the difference and can reopen.
- The database accepts each amount within one cent of the exact share (and requires the total to equal the pot), so which person gets a leftover cent is decided only by `splitPot` and its tests.
- First use of Supabase storage in this app. A photo uploaded but never saved on a request stays in the bucket; nothing cleans these up.
