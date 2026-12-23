// Temporary QA logins for browser testing and `npm run audit:mobile`. Writes to the PRODUCTION database —
// ask Malcolm first, and always run `delete` when done (QA staff appear on the live Store leaderboard).
//
//   npm run qa:accounts -- create <env-file-path>   creates qa-sales@ / qa-admin@ / qa-porter@shaver.test with a random password
//                                                   and writes AUDIT_* variables for scripts/mobile-audit.ts
//   npm run qa:accounts -- delete                   removes every @shaver.test login and staff row
//
// Keep the env file outside the repo (e.g. your scratchpad or /tmp) — it holds a password.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const QA_DOMAIN = "@shaver.test";
const QA_USERS = [
  { email: `qa-sales${QA_DOMAIN}`, name: "QA Salesperson", is_salesperson: true, is_admin: false, is_porter: false },
  { email: `qa-admin${QA_DOMAIN}`, name: "QA Admin", is_salesperson: false, is_admin: true, is_porter: false },
  { email: `qa-porter${QA_DOMAIN}`, name: "QA Porter", is_salesperson: false, is_admin: false, is_porter: true },
];
// A salesperson with real history, viewed read-only through "View as" so audits see populated screens
const VIEW_AS_NAME = "Khristian Ayala";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

const remove = async () => {
  // Logins first: if anything below fails, no working QA login is left behind
  const { data: logins, error: loginsError } = await sb.auth.admin.listUsers({ perPage: 1000 });
  if (loginsError) throw loginsError;
  const users = logins.users.filter((u) => u.email?.endsWith(QA_DOMAIN));
  for (const u of users) {
    const { error } = await sb.auth.admin.deleteUser(u.id);
    if (error) throw error;
  }

  const { data: qaStaff, error: qaStaffError } = await sb.from("staff").select("id").like("email", `%${QA_DOMAIN}`);
  if (qaStaffError) throw qaStaffError;
  const ids = (qaStaff ?? []).map((s) => s.id as string);
  if (ids.length) {
    // A closed pot is real pay, so only an admin may undo it
    const payouts = await sb.from("pot_payouts").select("month").in("staff_id", ids);
    if (payouts.error) throw payouts.error;
    const closes = await sb.from("pot_closes").select("month").in("closed_by", ids);
    if (closes.error) throw closes.error;
    const months = [...new Set([...payouts.data, ...closes.data].map((p) => p.month as string))].sort();
    if (months.length) {
      throw new Error(
        `Stopped: a QA person was paid from or closed the pot for ${months.join(", ")}. ${users.length} QA logins were removed; ` +
          "the QA staff rows and their points were not. Have an admin reopen each pot on the Points page, run delete again, then close the pot again.",
      );
    }

    // Points: drop QA people's own requests; on real people's rows only forget which QA admin decided or created them.
    // Inventory: drop their test alerts/posts/posted events, keep refresh runs but forget who ran them
    for (const res of [
      await sb.from("point_requests").delete().in("staff_id", ids),
      await sb.from("point_requests").update({ decided_by: null }).in("decided_by", ids),
      await sb.from("adjustments").update({ created_by: null }).in("created_by", ids),
      await sb.from("deals").update({ created_by: null }).in("created_by", ids),
      await sb.from("inventory_alerts").delete().in("staff_id", ids),
      await sb.from("vehicle_posts").delete().in("posted_by", ids),
      await sb.from("vehicle_events").delete().in("by_staff", ids),
      await sb.from("inventory_runs").update({ triggered_by: null }).in("triggered_by", ids),
      await sb.from("inventory_feed").update({ updated_by: null }).in("updated_by", ids),
    ]) {
      if (res.error) throw res.error;
    }
  }
  const { count, error } = await sb.from("staff").delete({ count: "exact" }).like("email", `%${QA_DOMAIN}`);
  if (error) throw error;
  console.log(`Removed ${count ?? 0} QA staff rows and ${users.length} QA logins`);
};

const create = async (envPath: string) => {
  await remove();
  const password = randomBytes(18).toString("base64url");
  for (const u of QA_USERS) {
    const auth = await sb.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (auth.error) throw auth.error;
    const staff = await sb.from("staff").insert(u);
    if (staff.error) throw staff.error;
  }
  const { data: viewAs } = await sb.from("staff").select("id").eq("name", VIEW_AS_NAME).single();
  const { data: deal } = await sb.from("deals").select("id").eq("salesperson_id", viewAs!.id).order("sale_date", { ascending: false }).limit(1).single();
  const env = [
    `AUDIT_SALES_EMAIL=${QA_USERS[0].email}`,
    `AUDIT_SALES_PASSWORD=${password}`,
    `AUDIT_ADMIN_EMAIL=${QA_USERS[1].email}`,
    `AUDIT_ADMIN_PASSWORD=${password}`,
    `AUDIT_PORTER_EMAIL=${QA_USERS[2].email}`,
    `AUDIT_PORTER_PASSWORD=${password}`,
    `AUDIT_VIEW_AS=${viewAs!.id}`,
    `AUDIT_DEAL_ID=${deal!.id}`,
  ].join("\n");
  await writeFile(envPath, `${env}\n`, { mode: 0o600 });
  console.log(`Created QA logins; credentials written to ${envPath}. Run \`npm run qa:accounts -- delete\` when done.`);
};

const [cmd, envPath] = process.argv.slice(2);
(cmd === "create" && envPath ? create(envPath) : cmd === "delete" ? remove() : Promise.reject(new Error("Usage: create <env-file> | delete"))).catch(
  (err) => {
    console.error(err.message ?? err);
    process.exit(1);
  },
);
