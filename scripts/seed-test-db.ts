// Fills an empty Supabase copy ON THIS COMPUTER with made-up data for the points and pot browser check.
// Refuses any other address (scripts/local-target.ts) and a database that already has deals.
//
//   npx tsx scripts/seed-test-db.ts <env-out-file>
// Needs NEXT_PUBLIC_SUPABASE_URL, POSTGRES_URL_NON_POOLING and SUPABASE_SERVICE_ROLE_KEY already in the
// environment; it reads no env file. Writes AUDIT_* logins to <env-out-file> (keep it outside the repo).
import { randomBytes } from "node:crypto";
import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { currentMonth, shiftMonth, todayIso } from "../src/lib/months";
import { localTargetError } from "./local-target";

const QA_DOMAIN = "@shaver.test";
const PER_CAR = 50;
// Created by migration 0012 with its own grants; every other table predates it
const POINTS_TABLES = ["points_config", "point_items", "point_requests", "pot_closes", "pot_payouts"];

type Person = "alex" | "sam" | "riley" | "jordan" | "casey" | "drew" | "pat";
type Flags = { is_salesperson?: boolean; is_admin?: boolean; is_porter?: boolean; active?: boolean };
const PEOPLE: Record<Person, { name: string; login: string } & Flags> = {
  alex: { name: "Alex Admin", login: "qa-admin", is_admin: true },
  sam: { name: "Sam Manager", login: "qa-admin2", is_admin: true, is_salesperson: true },
  riley: { name: "Riley Test", login: "qa-sales", is_salesperson: true },
  jordan: { name: "Jordan Test", login: "qa-sales2", is_salesperson: true },
  casey: { name: "Casey Test", login: "qa-sales3", is_salesperson: true },
  drew: { name: "Drew Former", login: "qa-former", is_salesperson: true, active: false },
  pat: { name: "Pat Porter", login: "qa-porter", is_porter: true },
};
const email = (p: Person) => `${PEOPLE[p].login}${QA_DOMAIN}`;
// Every active person can sign in; Casey has no AUDIT_* variables
const LOGINS: [prefix: string, person: Person][] = [
  ["AUDIT_SALES", "riley"],
  ["AUDIT_SALES2", "jordan"],
  ["AUDIT_ADMIN", "alex"],
  ["AUDIT_ADMIN2", "sam"],
  ["AUDIT_PORTER", "pat"],
];

// [day, seller, split partner]; a null seller is a house deal
type Deal = [day: number, seller: Person | null, split?: Person];
const LAST_MONTH_DEALS: Deal[] = [[3, "riley"], [6, "riley"], [9, "jordan"], [12, "casey"], [16, "sam"], [19, null], [23, "riley", "jordan"]];
const THIS_MONTH_DEALS: Deal[] = [[1, "riley"], [2, "jordan"], [3, "casey"], [4, "sam"]];

// Approved points last month. Drew is inactive, so that point must not count.
const POINTS: [person: Person, item: string, day: number][] = [
  ["riley", "social", 4],
  ["riley", "review", 11],
  ["riley", "lot_org", 18],
  ["jordan", "marketplace", 5],
  ["jordan", "lot_org", 12],
  ["casey", "review", 13],
  ["drew", "social", 14],
];

// Worked out by hand, not with splitPot, so the browser check is independent:
// 7 cars × $50 = $350 over 6 active points. 3/6 = 175.00, 2/6 = 116.666… and 1/6 = 58.333…;
// the one leftover cent goes to the larger remainder (the 2-point share).
const EXPECTED = { cars: 7, pot: "$350.00", teamPoints: 6 };
const PAYOUTS: [person: Person, points: number, amount: string][] = [
  ["riley", 3, "$175.00"],
  ["jordan", 2, "$116.67"],
  ["casey", 1, "$58.33"],
  ["sam", 0, "$0.00"],
];

/** Same tracking as scripts/migrate.ts; files the Supabase CLI already applied at start are only recorded. */
const migrate = async (db: pg.Client) => {
  await db.query(
    "create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  await db.query("alter table public._migrations enable row level security");
  const applied = new Set((await db.query("select name from public._migrations")).rows.map((r) => r.name));
  const cliTable = await db.query("select to_regclass('supabase_migrations.schema_migrations') is not null as found");
  const byCli = new Set(
    cliTable.rows[0].found ? (await db.query("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version) : [],
  );
  const dir = join(process.cwd(), "supabase", "migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

  for (const file of files.filter((f) => !applied.has(f))) {
    await db.query("begin");
    try {
      if (!byCli.has(file.split("_")[0])) await db.query(await readFile(join(dir, file), "utf8"));
      await db.query("insert into public._migrations (name) values ($1)", [file]);
      await db.query("commit");
    } catch (err) {
      await db.query("rollback");
      throw new Error(`${file}: ${(err as Error).message}`);
    }
  }
};

/** Production's older tables got Supabase's automatic grants; a new local copy doesn't give them. */
const grantOlderTables = async (db: pg.Client) => {
  const { rows } = await db.query(
    "select format('public.%I', tablename) as name from pg_tables where schemaname = 'public' and tablename <> all ($1)",
    [[...POINTS_TABLES, "_migrations"]],
  );
  await db.query(`grant all on ${rows.map((r) => r.name).join(", ")} to anon, authenticated, service_role`);
  await db.query("notify pgrst, 'reload schema'");
};

const seed = async (db: pg.Client) => {
  const thisMonth = currentMonth();
  const lastMonth = shiftMonth(thisMonth, -1);
  const today = Number(todayIso().slice(8, 10));
  const date = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;

  const ids = {} as Record<Person, string>;
  for (const key of Object.keys(PEOPLE) as Person[]) {
    const p = PEOPLE[key];
    const { rows } = await db.query(
      "insert into public.staff (name, email, is_salesperson, is_admin, is_porter, active) values ($1, $2, $3, $4, $5, $6) returning id",
      [p.name, email(key), !!p.is_salesperson, !!p.is_admin, !!p.is_porter, p.active ?? true],
    );
    ids[key] = rows[0].id;
  }

  await db.query(
    `insert into public.commission_settings
       (effective_month, mini_tiers, front_pct, back_pct, product_hat_trick_bonus, two_car_day_spiff, hat_trick_day_spiff,
        multilingual_spiff, ninety_day_spiff, personal_best_spiff, store_volume_tiers, pot_per_car)
     values ($1, $2, 0, 0.05, 100, 50, 150, 50, 50, 250, $3, $4)`,
    [
      "2026-01",
      JSON.stringify([{ startUnits: 1, amount: 200 }, { startUnits: 8, amount: 250 }]),
      JSON.stringify([{ units: 75, amount: 500 }]),
      PER_CAR,
    ],
  );

  let dealId = "";
  const deals = [
    ...LAST_MONTH_DEALS.map((d) => [lastMonth, ...d] as const),
    // Never dated after today
    ...THIS_MONTH_DEALS.map(([day, seller, split]) => [thisMonth, Math.min(day, today), seller, split] as const),
  ];
  for (const [i, [month, day, seller, split]] of deals.entries()) {
    const n = String(i + 1).padStart(3, "0");
    const { rows } = await db.query(
      `insert into public.deals
         (sale_date, customer_name, stock_number, salesperson_id, split_salesperson_id, is_house, front_gross, back_gross, created_by)
       values ($1, $2, $3, $4, $5, $6, 1500, 600, $7) returning id`,
      [date(month, day), `Test Customer ${n}`, `TEST${n}`, seller && ids[seller], split ? ids[split] : null, !seller, ids.alex],
    );
    if (!dealId && seller === "riley") dealId = rows[0].id;
  }

  await db.query("update public.points_config set start_month = $1", [lastMonth]);
  for (const [person, item, day] of POINTS) {
    await db.query(
      `insert into public.point_requests (staff_id, item_id, work_date, month, note, link, status, decided_by, decided_at)
       values ($1, $2, $3, $4, 'Made-up test work', $5, 'approved', $6, now())`,
      [ids[person], item, date(lastMonth, day), lastMonth, item === "lot_org" ? null : `https://example.com/${person}-${day}`, ids.alex],
    );
  }
  return { ids, dealId, lastMonth };
};

const main = async () => {
  const refusal = localTargetError(process.env);
  if (refusal) throw new Error(refusal);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const [envPath] = process.argv.slice(2);
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  if (!envPath) throw new Error("Usage: npx tsx scripts/seed-test-db.ts <env-out-file>");

  // Not scripts/db.ts: it forces SSL, which a local database doesn't offer
  const url = new URL(process.env.POSTGRES_URL_NON_POOLING!);
  url.search = "";
  const db = new pg.Client({ connectionString: url.toString(), ssl: false, connectionTimeoutMillis: 10000 });
  await db.connect();
  try {
    await migrate(db);
    const { rows } = await db.query("select exists (select 1 from public.deals) as found");
    if (rows[0].found) throw new Error("public.deals already has rows — seed only an empty database");
    await grantOlderTables(db);

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });
    await db.query("begin");
    const { ids, dealId, lastMonth } = await seed(db);

    // Logins an earlier, failed run may have left behind
    const existing = await sb.auth.admin.listUsers({ perPage: 1000 });
    if (existing.error) throw existing.error;
    for (const u of existing.data.users.filter((x) => x.email?.endsWith(QA_DOMAIN))) {
      const { error } = await sb.auth.admin.deleteUser(u.id);
      if (error) throw error;
    }
    const password = randomBytes(18).toString("base64url");
    for (const person of [...LOGINS.map(([, p]) => p), "casey" as const]) {
      const { error } = await sb.auth.admin.createUser({ email: email(person), password, email_confirm: true });
      if (error) throw error;
    }

    const env = [
      ...LOGINS.flatMap(([prefix, person]) => [`${prefix}_EMAIL=${email(person)}`, `${prefix}_PASSWORD=${password}`]),
      `AUDIT_VIEW_AS=${ids.riley}`,
      `AUDIT_DEAL_ID=${dealId}`,
      `AUDIT_MONTH=${lastMonth}`,
    ].join("\n");
    await writeFile(envPath, `${env}\n`, { mode: 0o600 });
    await chmod(envPath, 0o600); // the mode above is ignored if the file already existed
    await db.query("commit");

    const person = (p: Person) => `${PEOPLE[p].name} (${PEOPLE[p].login})`;
    console.log(
      [
        `Seeded. Points start ${lastMonth}. Logins (${QA_DOMAIN}, one shared password) written to ${envPath}`,
        `Staff: ${(Object.keys(PEOPLE) as Person[]).map(person).join(", ")}. Everyone but qa-former can sign in.`,
        `${lastMonth}: ${EXPECTED.cars} cars × $${PER_CAR} = ${EXPECTED.pot} pot, ${EXPECTED.teamPoints} active team points, pot open`,
        "Expected payouts when closed:",
        ...PAYOUTS.map(([p, points, amount]) => `  ${PEOPLE[p].name}: ${points} points, ${amount}`),
        `  ${PEOPLE.drew.name}: inactive, 1 approved point, no share`,
      ].join("\n"),
    );
  } finally {
    await db.end(); // an uncommitted seed is rolled back
  }
};

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
