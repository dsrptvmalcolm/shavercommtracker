# Points and monthly pot — design

**Date:** 2026-12-23 · **Owner:** Malcolm Heath · **Status:** Approved by Malcolm 2026-12-23, with the leaver rule changed

Items marked **(my call)** were proposed by Claude, not requested by Malcolm.

## Why

The team agreed on four activities worth rewarding beyond selling cars. Every car sold puts $50 in a team pot, and each salesperson's share of the month's points is their share of the pot. The app needs to let people claim points with evidence, let Joey and the admins approve them, and turn the result into pay.

**Success:** a salesperson can request a point from their phone in under a minute, an admin can clear the queue quickly, and at month end the pot reaches people's pay without a spreadsheet.

## Goals

1. A pot of $50 per car sold, starting fresh each calendar month.
2. Four items worth 1 point each: **Social content, Customer review, Facebook Marketplace listing, Lot org (weekly)**.
3. Salespeople request points with notes and evidence. Admins approve or decline. Only approved points count.
4. An admin closes the month, which adds each person's share to their pay as a spiff.

## Non-goals (this round)

- Limits on points. Malcolm chose no limit to start. Adding limits later should not require reworking stored requests.
- Editing the list of items or their point values in the app.
- Text or email notifications.
- Automatic verification of evidence, or automatic points from the porter's Marketplace "Posted" status.
- Points for porters or admins who aren't salespeople.

## Anti-goals

- A salesperson seeing a teammate's points, requests, evidence or payout.
- A closed month's payout changing without an admin deliberately reopening it.
- An estimate being mistaken for earned pay.
- The pot being paid twice.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **1. Admin closes the month (picked by Malcolm)** | One extra step a month; numbers are reviewed, then locked. Reuses spiffs (`adjustments`). |
| 2. Fully automatic share in commission totals | No month-end step, but pay totals can drop when a teammate earns a point, and late changes alter finished months. |
| 3. Tracking only | Quickest, but commission totals won't match what people are paid. |

## Rules

**Pot**
- Pot = store units for the month × the per-car amount. Store units is the app's existing count: one per deal row by `sale_date`, house deals included, a split deal counted once.
- It is calculated live from deals while the month is open, so edits and deletions correct it.
- The per-car amount is stored with the monthly commission settings (default $50) and follows their rule that changes never rewrite past months. It is editable on Settings → Commission **(my call)**.
- First month is January 2027 **(my call)**. Earlier months have no pot. Until then the page says points start January 1. The start month is a stored value, not hard-coded, so a test database can use an earlier one.

**Points**
- Each request is for exactly one point, for one item, on one work date. The month of the work date is the month it counts toward.
- The work date can't be in the future or before January 1, 2027.
- Requests can be made for a month until its pot is closed, including after month end.
- Statuses: `waiting`, `approved`, `declined`. Declining needs a reason. The salesperson can fix and resubmit a declined request, which returns it to `waiting`.
- The salesperson can edit or withdraw a request while it's waiting. Once approved it's locked to them.
- Before the pot is closed, an admin can reverse an approval by declining it with a reason.
- Admins who also sell can request points, and any admin may approve any request. The approver is recorded **(my call)**.

**Evidence**
- **Changed later on 2026-12-23 (decided by Malcolm):** a link or photo is optional for every item, and Lot org doesn't need a note either. This replaces the next line.
- A note is required. A link and one photo are optional, but at least one of them is required **(my call)**, except for Lot org, where the note alone is enough.
- Photos are private: only the person who submitted them and admins can open them. They may show customer names.

**Split**
- Share = pot × own approved points ÷ team approved points, in cents. Leftover cents from rounding are assigned so shares add up to the pot exactly.
- **People who leave mid-month get no pot share (decided by Malcolm).** Anyone inactive when the pot is closed is excluded. Their points drop out of the team total, so the full pot is split among the remaining salespeople **(my call)**. The same applies to live estimates as soon as someone is made inactive. Their requests stay on record, and any still waiting don't block closing. The close review lists who was excluded **(my call)**.
- The app doesn't record a leaving date. Someone who works the whole month and is made inactive before the pot is closed is also excluded, so the close review tells the admin to close the pot first, or reactivate them, if they should be paid **(my call)**.
- If the team has no approved points, nothing is paid and nothing rolls over.

**Closing**
- Any admin can close a month once it's over (Central time) and no requests from active salespeople for it are waiting.
- The admin sees cars, pot, each person's points and payout before confirming.
- Closing records the cars, per-car amount, pot and each person's points and payout, and adds one spiff per paid person to that month, noted "Points pot — 6 of 24 points". This all succeeds or fails together, and a month can only be closed once.
- If deals or points changed after the admin loaded the review, the close is refused and the figures refresh.
- After closing, that month's requests are locked. If deals change later, the payout stays put and admins see a note with the difference.
- An admin can **reopen** a closed pot, which removes its spiffs and unlocks requests **(my call)**, for fixing mistakes. The confirmation says it changes people's pay.
- Pot spiffs appear on Admin → Spiffs but can't be edited or removed there. Reopening is the only way to remove them. The database must enforce this, because admins can currently write to `adjustments` directly.
- Once a month is over and its pot isn't closed, the dashboard and the admin Store page say "Points pot not closed yet", so pay isn't run without it **(my call)**. No notice shows when the month has no approved or waiting points.
- The app already uses "Month closed" to mean the calendar month is over. Pot screens say "Pot closed" to keep the two apart.

## Screens

**Points (salespeople)** — new nav tab, phone first, with month navigation.

```
JANUARY POT          $1,850  (37 cars)
Your points          6 of 24
Estimated share      $462.50
[ Request a point ]
Waiting: Customer review, Jan 14
Approved: Lot org, Jan 12
Declined: Social content, "link doesn't open"
```

- After closing, "Estimated share" becomes "Paid share" with the locked figure.
- The estimate is never added to the commission total on the dashboard. The closed amount is, through the spiff.
- The request form has item, work date (defaults to today), note, link, and photo from camera or library.

**Points (admins)** — new nav tab with a badge for waiting requests.

- Waiting queue, oldest first: person, item, date, note, link, photo, and how many of that item the person already has approved that month.
- A warning when the same link was already submitted on another request **(my call)**. It warns and doesn't block.
- Approve in one tap. Decline asks for a reason.
- Standings for the month: each person's points by item, percentage and estimated payout.
- The close and reopen controls.
- An admin who also sells sees their own points and the request form here too.

Porter-only users don't see Points and are redirected to Inventory.

## Constraints

- **Access:** Joey needs an admin login. That also lets Joey see all deals and pay, and change settings. There's no separate approver role this round.
- The database enforces every access rule: requests and photos readable by their owner and admins; writes only through security-definer functions; salespeople get the team point total and pot from a function that returns totals only.
- View-as is read-only and must show the viewed person's points, not the admin's.
- The split is a pure, tested TypeScript function. The database checks submitted payouts against its own cars, points and pot total before saving, but doesn't hold a second copy of the split formula.
- Photos must work from iPhone and Android cameras. Vercel's 4.5 MB request limit means they go directly to private Supabase storage, a first for this app. That warrants a short decision record.
- The mobile standards in `CLAUDE.md` apply.
- The only database is production, so the migration needs Malcolm's go-ahead. No test points, requests or payouts are ever created in production, because they would dilute real shares.

## Left to the builder

Table and function names, file layout, photo resizing and size cap, how leftover cents are ordered, wording of empty and error states, and the database mechanism that protects pot spiffs.

## Done when

- Tests cover the split: rounding, no points, one person with every point, an inactive person excluded.
- Checked against the database as a salesperson: can't read a teammate's requests or photos, approve anything, or write to a closed month.
- The full flow is exercised in a browser at 360px: request with photo, decline, resubmit, approve, close, reopen. This runs against a disposable test database with made-up data and an earlier start month, never production **(my call)**. The repo has no test database today, so setting one up is part of the work.
- After the production migration, access rules are re-checked there inside rolled-back transactions.
- `scripts/verify.sh` passes and `npm run audit:mobile` is re-run.
