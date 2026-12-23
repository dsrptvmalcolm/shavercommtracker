// Checks migrations 0012 to 0015 (points and pot): access rules, money rules and concurrency.
// Run with `npm run test:db`, which starts a throwaway local cluster. Refuses any database that isn't
// reached through a local socket, and never reads .env.local.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { splitPot } from "../../src/lib/commission/pot";

const url = process.env.TEST_DATABASE_URL ?? "";
const connect = async (): Promise<pg.Client> => {
  const client = new pg.Client({ connectionString: url });
  if (!url || !client.host.startsWith("/")) {
    console.error("TEST_DATABASE_URL must point to a local socket path. Run `npm run test:db`.");
    process.exit(1);
  }
  await client.connect();
  return client;
};

// Messages and people --------------------------------------------------------

const MSG = {
  closed: "This pot is closed — ask an admin to reopen it",
  alreadyClosed: "This pot is already closed",
  changed: "This request changed — review it again",
  numbers: "Points or deals changed — check the new numbers and close again",
  waiting: "Clear the waiting requests first",
  notOver: "This month isn't over yet",
  future: "The work date can't be in the future",
  note: "Add a note",
  link: "Links must start with http:// or https://",
  reason: "Say why it was declined",
};
const DENIED = { code: "42501" };

type Person = "A" | "B" | "C" | "admin" | "porter" | "sellerAdmin" | "former";
const PEOPLE: Record<Person, { id: string; flags: Partial<Record<"is_salesperson" | "is_admin" | "is_porter" | "active", boolean>> }> = {
  A: { id: "aaaaaaaa-0000-4000-8000-000000000001", flags: { is_salesperson: true } },
  B: { id: "bbbbbbbb-0000-4000-8000-000000000002", flags: { is_salesperson: true } },
  C: { id: "cccccccc-0000-4000-8000-000000000003", flags: { is_salesperson: true } },
  admin: { id: "dddddddd-0000-4000-8000-000000000004", flags: { is_admin: true } },
  porter: { id: "eeeeeeee-0000-4000-8000-000000000005", flags: { is_porter: true } },
  sellerAdmin: { id: "ffffffff-0000-4000-8000-000000000006", flags: { is_salesperson: true, is_admin: true } },
  former: { id: "99999999-0000-4000-8000-000000000007", flags: { is_salesperson: true, active: false } },
};
const id = (p: Person) => PEOPLE[p].id;
const email = (p: Person) => `${p.toLowerCase()}@shaver.test`;
type Viewer = Person | "stranger" | "anon";

const NEW_TABLES = ["points_config", "point_items", "point_requests", "pot_closes", "pot_payouts"];
const PUBLIC_FUNCTIONS = [
  "save_point_request(jsonb)",
  "withdraw_point_request(uuid)",
  "decide_point_request(uuid,boolean,text,timestamptz)",
  "pot_summary(text)",
  "close_pot(text,integer,numeric,jsonb)",
  "reopen_pot(text)",
];

const day = (month: string) => `${month}-10`;

// Runner ---------------------------------------------------------------------

type Row = Record<string, unknown>;
type Expected = { message?: string; code?: string };

const main = async () => {
  const db = await connect();
  const sql = async (text: string, params: unknown[] = []): Promise<Row[]> => (await db.query(text, params)).rows;
  const one = async (text: string, params: unknown[] = []): Promise<Row> => (await sql(text, params))[0];

  // Signs a connection in the way PostgREST does: the API role plus the JWT claims
  const signIn = async (client: pg.Client, who: Viewer, local: boolean) => {
    await client.query(`set ${local ? "local " : ""}role ${who === "anon" ? "anon" : "authenticated"}`);
    const claims = who === "anon" ? { role: "anon" } : { role: "authenticated", email: who === "stranger" ? "stranger@shaver.test" : email(who) };
    await client.query("select set_config('request.jwt.claims', $1, $2)", [JSON.stringify(claims), local]);
  };

  // One statement as a user, inside the current transaction; an error undoes only that statement
  const as = async (who: Viewer, text: string, params: unknown[] = []): Promise<pg.QueryResult<Row>> => {
    await db.query("savepoint as_user");
    try {
      await signIn(db, who, true);
      const res = await db.query<Row>(text, params);
      await db.query("reset role");
      await db.query("select set_config('request.jwt.claims', '', true)");
      await db.query("release savepoint as_user");
      return res;
    } catch (err) {
      await db.query("rollback to savepoint as_user");
      throw err;
    }
  };

  const refused = async (attempt: Promise<unknown>, expected: Expected) => {
    const err = await attempt.then(
      () => assert.fail(`Expected to be refused with ${JSON.stringify(expected)}, but it succeeded`),
      (e: Error & { code?: string }) => {
        if (e instanceof assert.AssertionError) throw e;
        return e;
      },
    );
    if (expected.message) assert.equal(err.message, expected.message);
    if (expected.code) assert.equal(err.code, expected.code, err.message);
  };

  let passed = 0;
  const failures: string[] = [];
  const report = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log(`✔ ${name}`);
    } catch (err) {
      failures.push(name);
      console.log(`✖ ${name}\n    ${(err as Error).message.split("\n").join("\n    ")}`);
    }
  };
  const check = (name: string, fn: () => Promise<void>) =>
    report(name, async () => {
      await db.query("begin");
      try {
        await fn();
      } finally {
        await db.query("rollback");
      }
    });

  // Made-up base data (the cluster is deleted afterwards) ------------------------

  const info = await one("select current_setting('listen_addresses') as listen, inet_server_addr() as addr");
  assert.deepEqual(info, { listen: "", addr: null }, "not the throwaway cluster");

  const m = await one(`
    with t as (select (now() at time zone 'America/Chicago')::date d)
    select d::text today, (d + 1)::text tomorrow, to_char(d, 'YYYY-MM') current,
      to_char(d - interval '1 month', 'YYYY-MM') last, to_char(d - interval '2 months', 'YYYY-MM') start,
      to_char(d - interval '3 months', 'YYYY-MM') before, to_char(d + interval '1 month', 'YYYY-MM') next,
      to_char(d - interval '2 months', 'FMMonth YYYY') start_name
    from t`) as Record<"today" | "tomorrow" | "current" | "last" | "start" | "before" | "next" | "start_name", string>;
  const notStarted = `Points start in ${m.start_name}`;

  // The seeded values, before the tests move the start month
  assert.deepEqual(await one("select count(*)::int as n from public.point_requests"), { n: 0 });
  await check("Seeds: start month, the four items, $50 a car and a private photo bucket", async () => {
    assert.deepEqual(await sql("select id, start_month from public.points_config"), [{ id: 1, start_month: "2027-01" }]);
    assert.deepEqual(await sql("select id, name, needs_evidence from public.point_items order by sort_order"), [
      { id: "social", name: "Social content", needs_evidence: false },
      { id: "review", name: "Customer review", needs_evidence: false },
      { id: "marketplace", name: "Facebook Marketplace listing", needs_evidence: false },
      { id: "lot_org", name: "Lot org (weekly)", needs_evidence: false },
    ]);
    assert.deepEqual(await sql("select public, file_size_limit::int size, allowed_mime_types types from storage.buckets where id = 'point-photos'"), [
      { public: false, size: 50 * 1024 * 1024, types: ["image/jpeg"] },
    ]);
  });

  for (const [name, p] of Object.entries(PEOPLE)) {
    await sql(
      "insert into public.staff (id, name, email, is_salesperson, is_admin, is_porter, active) values ($1, $2, $3, $4, $5, $6, $7)",
      [p.id, `Test ${name}`, email(name as Person), p.flags.is_salesperson ?? false, p.flags.is_admin ?? false, p.flags.is_porter ?? false, p.flags.active ?? true],
    );
  }
  await sql("insert into public.commission_settings (effective_month, mini_tiers, store_volume_tiers) values ($1, '[]', '[]')", [m.last]);

  await check("Seeds: the refusal before the start names January 2027", async () => {
    await refused(save("A", { work_date: "2026-12-01" }), { message: "Points start in January 2027" });
  });
  await sql("update public.points_config set start_month = $1", [m.start]);

  // Shorthand ------------------------------------------------------------------

  const photo = (p: Person) => `${id(p)}/${randomUUID()}.jpg`;
  async function save(who: Viewer, fields: Row = {}): Promise<string> {
    const p = { item_id: "social", work_date: day(m.last), note: "Made-up note", link: "https://example.com/post", ...fields };
    return (await as(who, "select public.save_point_request($1) as id", [JSON.stringify(p)])).rows[0].id as string;
  }
  const request = (reqId: string) => one("select *, work_date::text, updated_at::text from public.point_requests where id = $1", [reqId]);
  const decide = async (who: Viewer, reqId: string, approve: boolean | null, reason: string | null = null, stamp?: string | null) =>
    as(who, "select public.decide_point_request($1, $2, $3, $4)", [
      reqId, approve, reason, stamp === undefined ? (await request(reqId))?.updated_at : stamp,
    ]);
  const withdraw = async (who: Viewer, reqId: string) =>
    (await as(who, "select public.withdraw_point_request($1) as path", [reqId])).rows[0].path;
  const summary = async (who: Viewer, month: string) => {
    const r = (await as(who, "select * from public.pot_summary($1)", [month])).rows[0];
    return { cars: r.cars, team_points: r.team_points, closed: r.closed, has_activity: r.has_activity, per_car: Number(r.per_car), pot: Number(r.pot) };
  };
  // Rows written straight to the table, to set a scene quickly
  const points = async (p: Person, n: number, status = "approved", month = m.last) => {
    await sql(
      `insert into public.point_requests (staff_id, item_id, work_date, month, note, status)
       select $1, 'lot_org', ($2 || '-05')::date, $2, 'Made-up note', $3 from generate_series(1, $4)`,
      [id(p), month, status, n],
    );
  };
  const deals = async (n: number, month = m.last) => {
    await sql(
      `insert into public.deals (sale_date, customer_name, stock_number, salesperson_id)
       select ($1 || '-05')::date, 'Test Customer', 'T' || g, $2 from generate_series(1, $3) g`,
      [month, id("A"), n],
    );
  };
  type Payout = { staff_id: unknown; points: unknown; amount: unknown };
  const shares = (pot: number, standing: Partial<Record<Person, number>>): Payout[] =>
    splitPot(pot, Object.entries(standing).map(([p, n]) => ({ staffId: id(p as Person), points: n }))).map((s) => ({
      staff_id: s.staffId, points: s.points, amount: s.amount,
    }));
  const CLOSE = "select public.close_pot($1, $2, $3, $4)";
  const close = (who: Viewer, cars: number | null, payouts: unknown, perCar: number | null = 50, month: string | null = m.last) =>
    as(who, CLOSE, [month, cars, perCar, payouts === null ? null : JSON.stringify(payouts)]);
  const reopen = (who: Viewer, month: string | null = m.last) => as(who, "select public.reopen_pot($1)", [month]);
  const potSpiffs = () =>
    sql("select staff_id, amount::float, note, month, created_by from public.adjustments where pot_month is not null order by staff_id");
  // 3 cars, A 6 points, B 3: a $150 pot
  const scene = async () => {
    await deals(3);
    await points("A", 6);
    await points("B", 3);
    return shares(150, { A: 6, B: 3 });
  };
  const closedScene = async () => {
    const payouts = await scene();
    await close("admin", 3, payouts);
    return payouts;
  };

  // Requests -------------------------------------------------------------------

  await check("Requests: a salesperson creates a waiting request in the work date's month", async () => {
    const r = await request(await save("A", { note: "  Made-up note \n" }));
    assert.equal(r.staff_id, id("A"));
    assert.equal(r.status, "waiting");
    assert.equal(r.month, m.last);
    assert.equal(r.note, "Made-up note");
    assert.equal(r.decided_by, null);
  });
  await check("Requests: sending someone else's staff_id, status or month is ignored", async () => {
    const r = await request(await save("A", { staff_id: id("B"), status: "approved", month: m.start, decided_by: id("admin") }));
    assert.deepEqual([r.staff_id, r.status, r.month, r.decided_by], [id("A"), "waiting", m.last, null]);
  });
  await check("Requests: only active salespeople can request", async () => {
    for (const who of ["porter", "admin", "former", "stranger", "anon"] as const) await refused(save(who), DENIED);
    assert.equal((await request(await save("sellerAdmin"))).staff_id, id("sellerAdmin"));
  });
  await check("Requests: work date can't be in the future, missing, or before the start month", async () => {
    await refused(save("A", { work_date: m.tomorrow }), { message: MSG.future });
    await refused(save("A", { work_date: "infinity" }), { message: MSG.future });
    await refused(save("A", { work_date: day(m.before) }), { message: notStarted });
    await refused(save("A", { work_date: "-infinity" }), { message: notStarted });
    await refused(save("A", { work_date: "" }), {});
    await refused(save("A", { work_date: "2026-02-31" }), {});
    await save("A", { work_date: `${m.start}-01` });
  });
  await check("Requests: today means today in Chicago, whatever the clock or session timezone says", async () => {
    assert.deepEqual(
      await one("select public.chicago_today('2027-01-16 03:00+00')::text winter, public.chicago_today('2027-07-16 04:30+00')::text summer"),
      { winter: "2027-01-15", summer: "2027-07-15" },
    );
    // One of these zones is always on a different date from Chicago
    for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12", "UTC"]) {
      await sql(`set local timezone = '${zone}'`);
      await save("A", { work_date: m.today });
      await refused(save("A", { work_date: m.tomorrow }), { message: MSG.future });
    }
    // save_point_request uses that helper: stop the clock at 9pm Jan 15 in Chicago, Jan 16 in UTC
    await sql(`create or replace function public.chicago_today(ts timestamptz default now()) returns date language sql stable
      as $$ select ('2027-01-16 03:00+00'::timestamptz at time zone 'America/Chicago')::date $$`);
    await sql("update public.points_config set start_month = '2027-01'");
    await save("A", { work_date: "2027-01-15" });
    await refused(save("A", { work_date: "2027-01-16" }), { message: MSG.future });
  });
  await check("Requests: a note is required for everything except lot org", async () => {
    for (const note of ["", "   ", "\n\t ", null]) {
      for (const item_id of ["social", "review", "marketplace"]) await refused(save("A", { item_id, note }), { message: MSG.note });
      assert.equal((await request(await save("A", { item_id: "lot_org", note, link: null }))).note, "");
    }
  });
  await check("Requests: links must be http or https", async () => {
    for (const link of ["javascript:alert(1)", "example.com", "data:text/html,x", " javascript:https://x", "x\nhttps://example.com", "https://"]) {
      await refused(save("A", { link }), { message: MSG.link });
    }
    assert.equal((await request(await save("A", { link: " HTTPS://example.com/a " }))).link, "HTTPS://example.com/a");
  });
  await check("Requests: a link can't hide its real site behind a user or password", async () => {
    for (const link of ["https://facebook.com@evil.com/x", "https://user:pass@example.com", "HTTP://facebook.com@evil.com?a=1"]) {
      await refused(save("A", { link }), { code: "23514" });
    }
    for (const link of ["https://medium.com/@name/post", "https://example.com?to=a@example.com", "http://example.com:8080/a#b@c"]) {
      assert.equal((await request(await save("A", { link }))).link, link);
    }
  });
  await check("Requests: notes, links and decline reasons stop at 5,000 characters", async () => {
    const link = (length: number) => "https://example.com/".padEnd(length, "a");
    const r = await save("A", { note: "é".repeat(5000), link: link(5000) });
    await refused(save("A", { note: "a".repeat(5001) }), { code: "23514" });
    await refused(save("A", { link: link(5001) }), { code: "23514" });
    await refused(decide("admin", r, false, "a".repeat(5001)), { code: "23514" });
    await decide("admin", r, false, "a".repeat(5000));
  });
  await check("Requests: a link or photo is optional for every item", async () => {
    for (const item_id of ["social", "review", "marketplace", "lot_org"]) {
      const r = await request(await save("A", { item_id, link: " ", photo_path: "" }));
      assert.deepEqual([r.link, r.photo_path], [null, null]);
    }
    await save("A", { item_id: "review", link: null, photo_path: photo("A") });
    const lot = await request(await save("A", { item_id: "lot_org", link: null }));
    assert.deepEqual([lot.link, lot.photo_path], [null, null]);
    await refused(save("A", { item_id: "nope" }), {});
    await refused(save("A", { item_id: null }), {});
  });
  await check("Requests: a photo must be exactly <own id>/<uuid>.jpg", async () => {
    const good = photo("A");
    const bad = [
      photo("B"), good.replace(".jpg", ".png"), `${good}\n`, `${good}/x.jpg`, ` x${good}`, `${id("A")}/../${photo("B")}`,
      `${id("A")}/not-a-uuid.jpg`, `${id("A")}//${randomUUID()}.jpg`, `/${good}`, good.replace(".jpg", "xjpg"),
    ];
    for (const photo_path of bad) await refused(save("A", { photo_path }), {});
    assert.equal((await request(await save("A", { photo_path: good }))).photo_path, good);
  });
  await check("Requests: malformed input is refused", async () => {
    for (const p of ["null", "[]", "\"x\"", "{}"]) await refused(as("A", "select public.save_point_request($1)", [p]), {});
    await refused(as("A", "select public.save_point_request(null)"), {});
  });
  await check("Requests: a waiting request can be edited, moved between months and withdrawn", async () => {
    const first = photo("A");
    const r = await save("A", { photo_path: first });
    const before = await request(r);
    assert.equal(await save("A", { id: r, item_id: "review", work_date: day(m.start), note: "Changed", link: "https://example.com/2", photo_path: first }), r);
    const after = await request(r);
    assert.deepEqual([after.item_id, after.month, after.work_date, after.note, after.status], ["review", m.start, day(m.start), "Changed", "waiting"]);
    assert.notEqual(after.updated_at, before.updated_at);
    assert.equal(await withdraw("A", r), first);
    assert.equal(await request(r), undefined);
    assert.equal(await withdraw("A", await save("A")), null);
  });
  await check("Requests: nobody can edit or withdraw someone else's, not even an admin", async () => {
    const r = await save("B");
    const before = await request(r);
    for (const who of ["A", "sellerAdmin"] as const) await refused(save(who, { id: r, note: "Hijacked" }), { message: "Request not found" });
    for (const who of ["A", "admin", "sellerAdmin"] as const) await refused(withdraw(who, r), { message: "Request not found" });
    for (const who of ["former", "stranger", "anon"] as const) await refused(withdraw(who, r), DENIED);
    await refused(save("A", { id: randomUUID() }), { message: "Request not found" });
    assert.deepEqual(await request(r), before);
  });

  // Privacy --------------------------------------------------------------------

  await check("Privacy: people read their own requests and payouts, admins read all, outsiders read none", async () => {
    const payouts = await closedScene();
    await save("B", { work_date: m.today });
    // Signed-out visitors may get "permission denied" instead of no rows, depending on the project's default grants
    const count = async (who: Viewer, table: string) =>
      as(who, `select * from public.${table}`).then(
        (res) => res.rows,
        (e: { code?: string }) => {
          if (who === "anon" && e.code === "42501") return [];
          throw e;
        },
      );
    for (const table of ["point_requests", "pot_payouts"]) {
      const mine = await count("A", table);
      assert.ok(mine.length > 0 && mine.every((r) => r.staff_id === id("A")), `${table}: A sees only A's`);
      assert.equal((await as("A", `select * from public.${table} where staff_id = $1`, [id("B")])).rows.length, 0);
      for (const who of ["C", "porter", "former", "stranger", "anon"] as const) assert.equal((await count(who, table)).length, 0, `${who} ${table}`);
    }
    assert.equal((await count("admin", "point_requests")).length, 10);
    assert.equal((await count("admin", "pot_payouts")).length, payouts.length);
    assert.equal((await count("admin", "pot_closes")).length, 1);
    for (const who of ["A", "porter", "former", "stranger", "anon"] as const) assert.equal((await count(who, "pot_closes")).length, 0, who);
    const spiffs = (await as("A", "select * from public.adjustments")).rows;
    assert.ok(spiffs.length === 1 && spiffs[0].staff_id === id("A"));
    for (const table of ["points_config", "point_items"]) {
      for (const who of ["A", "porter", "admin"] as const) assert.ok((await count(who, table)).length > 0, `${who} ${table}`);
      for (const who of ["former", "stranger", "anon"] as const) assert.equal((await count(who, table)).length, 0, `${who} ${table}`);
    }
  });
  await check("Privacy: direct writes to every new table change nothing, for salespeople and admins alike", async () => {
    await closedScene();
    await save("A", { work_date: m.today });
    const snapshot = async () => {
      const rows: Row[][] = [];
      for (const t of NEW_TABLES) rows.push(await sql(`select to_jsonb(t) j from public.${t} t order by to_jsonb(t)::text`));
      return rows;
    };
    const before = JSON.stringify(await snapshot());
    const writes = [
      `insert into public.points_config (id, start_month) values (1, '2020-01') on conflict (id) do update set start_month = '2020-01'`,
      `update public.points_config set start_month = '2020-01'`,
      `insert into public.point_items (id, name, needs_evidence, sort_order) values ('free', 'Free', false, 9)`,
      `update public.point_items set needs_evidence = false`,
      `insert into public.point_requests (staff_id, item_id, work_date, month, note, status) values ('${id("A")}', 'social', '${day(m.last)}', '${m.last}', 'x', 'approved')`,
      `update public.point_requests set status = 'approved'`,
      `insert into public.pot_closes (month, cars, per_car, pot, team_points) values ('${m.start}', 1, 1, 1, 1)`,
      `update public.pot_closes set pot = 9999`,
      `insert into public.pot_payouts (month, staff_id, points, amount) values ('${m.last}', '${id("C")}', 1, 1)`,
      `update public.pot_payouts set amount = 9999`,
      ...NEW_TABLES.map((t) => `delete from public.${t}`),
    ];
    for (const who of ["A", "sellerAdmin", "anon"] as const) {
      for (const w of writes) {
        const outcome = await as(who, w).then((r) => r.rowCount, (e: { code?: string }) => e.code);
        assert.ok(outcome === 0 || outcome === "42501", `${who}: ${w} → ${outcome}`);
      }
    }
    assert.equal(JSON.stringify(await snapshot()), before);
  });
  await check("Privacy: photos can be added, read and deleted only as allowed", async () => {
    const add = (who: Viewer, name: string, bucket = "point-photos") =>
      as(who, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);
    const read = async (who: Viewer) => (await as(who, "select name from storage.objects")).rows.map((r) => r.name);
    const remove = async (who: Viewer, name: string) => (await as(who, "delete from storage.objects where name = $1", [name])).rowCount;
    const [a, spare, b] = [photo("A"), photo("A"), photo("B")];
    await add("A", a);
    await add("A", spare);
    await add("B", b);
    await refused(add("A", photo("B")), DENIED);
    await refused(add("A", `${id("A")}/evil.html`), DENIED);
    await refused(add("A", `${id("A")}/deep/${randomUUID()}.jpg`), DENIED);
    await refused(add("A", `${randomUUID()}.jpg`), DENIED);
    await sql("insert into storage.buckets (id, name) values ('other', 'other')");
    await refused(add("A", photo("A"), "other"), DENIED);
    for (const who of ["porter", "admin", "former"] as const) await refused(add(who, photo(who)), DENIED);
    for (const who of ["stranger", "anon"] as const) await refused(add(who, photo("A")), DENIED);

    assert.deepEqual((await read("A")).sort(), [a, spare].sort());
    assert.deepEqual(await read("B"), [b]);
    assert.equal((await read("admin")).length, 3);
    for (const who of ["C", "porter", "former", "stranger", "anon"] as const) assert.deepEqual(await read(who), [], who);

    const r = await save("A", { photo_path: a });
    assert.equal(await remove("A", a), 0, "a photo on a request stays");
    assert.equal(await remove("A", spare), 1);
    assert.equal(await remove("A", b), 0);
    assert.equal(await remove("admin", b), 0);
    for (const who of ["A", "admin"] as const) assert.equal((await as(who, "update storage.objects set name = name || 'x'")).rowCount, 0);
    await withdraw("A", r);
    assert.equal(await remove("A", a), 1, "a withdrawn request frees its photo");
  });
  await check("Privacy: pot_summary returns only its six columns, to active staff only", async () => {
    await scene();
    const res = await as("A", "select * from public.pot_summary($1)", [m.last]);
    assert.deepEqual(res.fields.map((f) => f.name), ["cars", "per_car", "pot", "team_points", "closed", "has_activity"]);
    assert.equal(res.rows.length, 1);
    assert.deepEqual(await summary("porter", m.last), await summary("admin", m.last));
    for (const who of ["former", "stranger", "anon"] as const) await refused(summary(who, m.last), DENIED);
  });
  await check("Privacy: functions, helpers and tables are locked down in the catalog", async () => {
    for (const fn of PUBLIC_FUNCTIONS) {
      assert.deepEqual(
        await one(
          `select prosecdef definer, proconfig config, has_function_privilege('authenticated', oid, 'execute') auth,
             has_function_privilege('anon', oid, 'execute') anon from pg_proc where oid = $1::regprocedure`,
          [`public.${fn}`],
        ),
        { definer: true, config: ["search_path=public"], auth: true, anon: false },
        fn,
      );
    }
    const internal = await sql(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace
         and proname in ('chicago_today', 'check_points_month', 'lock_points_months', 'pot_per_car_for', 'approved_points')
         and not has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')`,
    );
    assert.equal(internal.length, 5);
    assert.deepEqual(
      await sql("select relname from pg_class where relname = any($1) and relnamespace = 'public'::regnamespace and not relrowsecurity", [NEW_TABLES]),
      [],
    );
    assert.deepEqual(await sql("select policyname from pg_policies where schemaname = 'public' and tablename = any($1) and cmd <> 'SELECT'", [NEW_TABLES]), []);
    assert.deepEqual(
      (await sql("select cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' order by cmd")).map((r) => r.cmd),
      ["DELETE", "INSERT", "SELECT"],
    );
  });

  // Decisions ------------------------------------------------------------------

  await check("Decisions: only admins decide", async () => {
    const r = await save("A");
    for (const who of ["A", "B", "porter", "former", "stranger", "anon"] as const) {
      await refused(decide(who, r, true), DENIED);
      await refused(decide(who, r, false, "No"), DENIED);
    }
    assert.equal((await request(r)).status, "waiting");
  });
  await check("Decisions: an admin approves, and the approver is recorded", async () => {
    const r = await save("A");
    await decide("admin", r, true);
    const row = await request(r);
    assert.deepEqual([row.status, row.decided_by, row.decline_reason], ["approved", id("admin"), null]);
    assert.ok(row.decided_at);
  });
  await check("Decisions: an admin who sells can approve their own", async () => {
    const r = await save("sellerAdmin");
    await decide("sellerAdmin", r, true);
    assert.equal((await request(r)).decided_by, id("sellerAdmin"));
  });
  await check("Decisions: a request that changed after it was loaded must be reviewed again", async () => {
    const r = await save("A");
    const stamp = (await request(r)).updated_at as string;
    await save("A", { id: r, note: "Edited while the admin was looking" });
    await refused(decide("admin", r, true, null, stamp), { message: MSG.changed });
    await refused(decide("admin", r, false, "No", stamp), { message: MSG.changed });
    await refused(decide("admin", r, true, null, null), { message: MSG.changed });
    await withdraw("A", r);
    await refused(decide("admin", r, true, null, stamp), { message: MSG.changed });
  });
  await check("Decisions: declining needs a reason", async () => {
    const r = await save("A");
    for (const reason of [null, "", " \n "]) await refused(decide("admin", r, false, reason), { message: MSG.reason });
    await refused(decide("admin", r, null, "No"), {});
    await decide("admin", r, false, " Link doesn't open ");
    const row = await request(r);
    assert.deepEqual([row.status, row.decline_reason], ["declined", "Link doesn't open"]);
  });
  await check("Decisions: an approval can be reversed, but nothing else can be re-decided", async () => {
    const r = await save("A");
    await decide("admin", r, true);
    await refused(decide("admin", r, true), { message: MSG.changed });
    await decide("admin", r, false, "Wrong person");
    assert.equal((await request(r)).status, "declined");
    await refused(decide("admin", r, true), { message: MSG.changed });
    await refused(decide("admin", r, false, "Again"), { message: MSG.changed });
  });
  await check("Decisions: a declined request can be resubmitted and starts clean", async () => {
    const r = await save("A");
    await decide("admin", r, false, "Link doesn't open");
    await refused(withdraw("A", r), { message: MSG.changed });
    await save("A", { id: r, link: "https://example.com/fixed" });
    const row = await request(r);
    assert.deepEqual([row.status, row.decline_reason, row.decided_by, row.decided_at], ["waiting", null, null, null]);
  });
  await check("Decisions: an approved request is locked to the salesperson", async () => {
    const r = await save("A");
    await decide("admin", r, true);
    const before = await request(r);
    await refused(save("A", { id: r, note: "Swap" }), { message: MSG.changed });
    await refused(withdraw("A", r), { message: MSG.changed });
    assert.deepEqual(await request(r), before);
  });

  // Summary --------------------------------------------------------------------

  await check("Summary: a split deal and a house deal each count as one car", async () => {
    await deals(1);
    await sql("insert into public.deals (sale_date, customer_name, stock_number, salesperson_id, split_salesperson_id) values ($1, 'Test', 'S1', $2, $3)", [day(m.last), id("A"), id("B")]);
    await sql("insert into public.deals (sale_date, customer_name, stock_number, is_house) values ($1, 'Test', 'H1', true)", [day(m.last)]);
    await deals(2, m.start);
    assert.deepEqual(await summary("A", m.last), { cars: 3, per_car: 50, pot: 150, team_points: 0, closed: false, has_activity: false });
  });
  await check("Summary: only approved points from active people count", async () => {
    await scene();
    await points("C", 4, "waiting");
    await points("C", 4, "declined");
    await points("A", 5, "approved", m.start);
    assert.equal((await summary("A", m.last)).team_points, 9);
    await sql("update public.staff set active = false where id = $1", [id("B")]);
    assert.equal((await summary("A", m.last)).team_points, 6);
  });
  await check("Summary: has_activity means an active person's waiting or approved request", async () => {
    const active = async () => (await summary("A", m.last)).has_activity;
    await points("former", 1);
    await points("former", 1, "waiting");
    await points("A", 1, "declined");
    assert.equal(await active(), false);
    await points("A", 1, "waiting");
    assert.equal(await active(), true);
    await sql("delete from public.point_requests where status = 'waiting'");
    await points("B", 1);
    assert.equal(await active(), true);
  });
  await check("Summary: a rate change next month leaves this month alone; the earliest rate covers older months", async () => {
    await deals(2, m.current);
    await deals(1, m.start);
    await sql("insert into public.commission_settings (effective_month, mini_tiers, store_volume_tiers, pot_per_car) values ($1, '[]', '[]', 75)", [m.next]);
    assert.deepEqual(await summary("A", m.current), { cars: 2, per_car: 50, pot: 100, team_points: 0, closed: false, has_activity: false });
    assert.equal((await summary("A", m.next)).per_car, 75);
    assert.equal((await summary("A", m.start)).pot, 50);
    await refused(sql("update public.commission_settings set pot_per_car = -1"), { code: "23514" });
  });
  await check("Summary: zeros before the start month", async () => {
    await deals(3, m.before);
    assert.deepEqual(await summary("A", m.before), { cars: 0, per_car: 0, pot: 0, team_points: 0, closed: false, has_activity: false });
  });
  await check("Summary, close and reopen: a badly formed or missing month is refused", async () => {
    for (const month of ["2027-13", "2027-1", "nope", null]) {
      await refused(as("A", "select * from public.pot_summary($1)", [month]), {});
      await refused(close("admin", 0, [], 50, month), {});
      await refused(reopen("admin", month), {});
    }
  });

  // Close ----------------------------------------------------------------------

  await check("Close: admins only", async () => {
    const payouts = await scene();
    for (const who of ["A", "porter", "former", "stranger", "anon"] as const) await refused(close(who, 3, payouts), DENIED);
    await close("sellerAdmin", 3, payouts);
  });
  await check("Close: refused while the month is running or before points start", async () => {
    await refused(close("admin", 0, [], 50, m.current), { message: MSG.notOver });
    await refused(close("admin", 0, [], 50, m.next), { message: MSG.notOver });
    await refused(close("admin", 0, [], 50, m.before), { message: notStarted });
  });
  await check("Close: refused while an active person has a waiting request, but not an inactive one", async () => {
    const payouts = await scene();
    await points("former", 1, "waiting");
    await points("C", 1, "waiting");
    await refused(close("admin", 3, payouts), { message: MSG.waiting });
    await sql("update public.staff set active = false where id = $1", [id("C")]);
    await close("admin", 3, payouts);
  });
  await check("Close: cars and per-car must match the database", async () => {
    const payouts = await scene();
    await refused(close("admin", 2, payouts), { message: MSG.numbers });
    await refused(close("admin", 4, shares(200, { A: 6, B: 3 })), { message: MSG.numbers });
    await refused(close("admin", 3, shares(300, { A: 6, B: 3 }), 100), { message: MSG.numbers });
    await refused(close("admin", null, payouts), { message: MSG.numbers });
    await refused(close("admin", 3, payouts, null), { message: MSG.numbers });
  });
  await check("Close: payouts must cover exactly the active people with points", async () => {
    await scene();
    await points("former", 3);
    const bad: Record<string, Payout[]> = {
      "missing person": shares(150, { A: 6 }),
      "inactive person": shares(150, { A: 6, B: 3, former: 3 }),
      "person with no points": [...shares(150, { A: 6, B: 3 }), { staff_id: id("C"), points: 0, amount: 0 }],
      "someone else instead": shares(150, { A: 6, C: 3 }),
      "unknown staff": [...shares(150, { A: 6, B: 3 }), { staff_id: randomUUID(), points: 1, amount: 0 }],
      "wrong points": shares(150, { A: 7, B: 2 }),
      "same share, wrong points": shares(150, { A: 2, B: 1 }),
      empty: [],
    };
    for (const [name, payouts] of Object.entries(bad)) {
      await refused(close("admin", 3, payouts), { message: MSG.numbers }).catch((e) => assert.fail(`${name}: ${e.message}`));
    }
  });
  await check("Close: amounts must add up to the pot and be each person's exact share", async () => {
    await scene();
    const pay = (a: unknown, b: unknown): Payout[] => [
      { staff_id: id("A"), points: 6, amount: a },
      { staff_id: id("B"), points: 3, amount: b },
    ];
    // Under, over, moved between people, negative, fractions of a cent
    for (const [a, b] of [[100, 49.99], [100, 50.01], [100.02, 49.98], [50, 100], [150, 0], [160, -10], [100.005, 49.995], [100.001, 49.999]]) {
      await refused(close("admin", 3, pay(a, b)), { message: MSG.numbers });
    }
    await close("admin", 3, pay(100, 50));
  });
  await check("Close: malformed payouts are refused", async () => {
    const [a, b] = await scene();
    const bad: unknown[] = [
      null, {}, "x", 5, [null], [[]], ["x"], [a, null], [a, b, null], [a, a], [a, a, b], [a, b, b],
      [a, { ...b, staff_id: null }], [a, { ...b, staff_id: "x" }], [a, { ...b, staff_id: 5 }],
      [a, { ...b, points: null }], [a, { ...b, points: "3" }], [a, { ...b, points: 3.5 }], [a, { ...b, points: -3 }],
      [a, { ...b, amount: null }], [a, { ...b, amount: "50" }], [a, { ...b, amount: "NaN" }],
      [a, { staff_id: b.staff_id, points: b.points }],
    ];
    for (const payouts of bad) {
      await refused(close("admin", 3, payouts), { message: MSG.numbers }).catch((e) => assert.fail(`${JSON.stringify(payouts)}: ${e.message}`));
    }
    await refused(as("admin", CLOSE, [m.last, 3, 50, "null"]), { message: MSG.numbers });
    assert.deepEqual(await sql("select * from public.pot_closes"), []);
    assert.deepEqual(await potSpiffs(), []);
  });
  await check("Close: listing one person twice is refused even when the shares add up", async () => {
    await deals(3);
    await points("A", 6);
    const half = { staff_id: id("A"), points: 6, amount: 75 };
    await refused(close("admin", 3, [half, half]), { message: MSG.numbers });
  });
  await check("Close: records the close and payouts and adds matching spiffs", async () => {
    await scene();
    await points("former", 2);
    const payouts = shares(150, { A: 6, B: 3 });
    await close("admin", 3, payouts);
    const c = await one("select month, cars, per_car::float, pot::float, team_points, closed_by, closed_at from public.pot_closes");
    assert.ok(c.closed_at);
    assert.deepEqual({ ...c, closed_at: 0 }, { month: m.last, cars: 3, per_car: 50, pot: 150, team_points: 9, closed_by: id("admin"), closed_at: 0 });
    assert.deepEqual(await sql("select staff_id, points, amount::float from public.pot_payouts order by staff_id"), payouts);
    assert.deepEqual(await potSpiffs(), [
      { staff_id: id("A"), amount: 100, note: "Points pot — 6 of 9 points", month: m.last, created_by: id("admin") },
      { staff_id: id("B"), amount: 50, note: "Points pot — 3 of 9 points", month: m.last, created_by: id("admin") },
    ]);
    await refused(close("admin", 3, payouts), { message: MSG.alreadyClosed });
    assert.equal((await potSpiffs()).length, 2);
  });
  await check("Close: every split splitPot can produce is accepted and paid to the cent", async () => {
    await sql("update public.commission_settings set pot_per_car = 33.37");
    await deals(1);
    const people: Person[] = ["A", "B", "C", "sellerAdmin"];
    for (const counts of [[1, 1, 1, 0], [1, 1, 1, 1], [7, 2, 1, 3], [1, 0, 0, 0], [13, 11, 1, 1], [2, 2, 3, 0], [6, 1, 1, 1]]) {
      await sql("delete from public.point_requests");
      for (const [i, n] of counts.entries()) await points(people[i], n);
      const payouts = shares(33.37, Object.fromEntries(people.map((p, i) => [p, counts[i]])));
      await close("admin", 1, payouts, 33.37);
      assert.deepEqual(await one("select sum(amount)::float total from public.adjustments where pot_month = $1", [m.last]), { total: 33.37 }, String(counts));
      await reopen("admin");
    }
  });
  await check("Close: with no points and an empty list it closes and pays nobody", async () => {
    await deals(3);
    await refused(close("admin", 3, [{ staff_id: id("A"), points: 0, amount: 150 }]), { message: MSG.numbers });
    await close("admin", 3, []);
    assert.deepEqual(await potSpiffs(), []);
    assert.deepEqual(await sql("select * from public.pot_payouts"), []);
    assert.equal((await summary("A", m.last)).closed, true);
  });
  await check("Close: with points but no cars it records $0 payouts and adds no spiffs", async () => {
    await points("A", 2);
    await refused(close("admin", 0, []), { message: MSG.numbers });
    await close("admin", 0, [{ staff_id: id("A"), points: 2, amount: 0 }]);
    assert.deepEqual(await sql("select staff_id, points, amount::float from public.pot_payouts"), [{ staff_id: id("A"), points: 2, amount: 0 }]);
    assert.deepEqual(await sql("select * from public.adjustments"), []);
  });

  // After close ----------------------------------------------------------------

  await check("After close: that month's requests are frozen", async () => {
    await scene();
    const [waiting, approved, declined, elsewhere] = [
      await save("C"), await save("A"), await save("B"), await save("A", { work_date: day(m.start) }),
    ];
    await decide("admin", approved, true);
    await decide("admin", declined, false, "No");
    // C leaves with a request still waiting, the pot closes, then C comes back
    await sql("update public.staff set active = false where id = $1", [id("C")]);
    await close("admin", 3, shares(150, { A: 7, B: 3 }));
    await sql("update public.staff set active = true where id = $1", [id("C")]);
    const before = await sql("select * from public.point_requests order by id");
    const closed = { message: MSG.closed };
    await refused(save("A"), closed);
    await refused(save("C", { id: waiting }), closed);
    await refused(save("B", { id: declined }), closed);
    await refused(withdraw("C", waiting), closed);
    await refused(decide("admin", waiting, true), closed);
    await refused(decide("admin", waiting, false, "No"), closed);
    await refused(decide("admin", approved, false, "No"), closed);
    await refused(save("C", { id: waiting, work_date: day(m.start) }), closed);
    await refused(save("A", { id: elsewhere, work_date: day(m.last) }), closed);
    assert.deepEqual(await sql("select * from public.point_requests order by id"), before);
    await save("A", { id: elsewhere, work_date: day(m.start), note: "Another month still works" });
  });
  await check("After close: an admin can't touch pot spiffs directly, but ordinary spiffs still work", async () => {
    await closedScene();
    const before = await potSpiffs();
    const row = await one("select id from public.adjustments where pot_month is not null limit 1");
    for (const who of ["admin", "sellerAdmin", "A"] as const) {
      for (const w of [
        "delete from public.adjustments where id = $1",
        "update public.adjustments set amount = 9999 where id = $1",
        "update public.adjustments set pot_month = null where id = $1",
      ]) assert.equal((await as(who, w, [row.id])).rowCount, 0, w);
    }
    const add = "insert into public.adjustments (staff_id, month, amount, note, pot_month) values ($1, $2, 25, 'Ordinary', $3) returning id";
    await refused(as("admin", add, [id("C"), m.last, m.last]), DENIED);
    const mine = (await as("admin", add, [id("C"), m.last, null])).rows[0].id;
    await refused(as("admin", "update public.adjustments set pot_month = $2 where id = $1", [mine, m.last]), DENIED);
    assert.equal((await as("admin", "update public.adjustments set amount = 30 where id = $1", [mine])).rowCount, 1);
    assert.equal((await as("admin", "delete from public.adjustments where id = $1", [mine])).rowCount, 1);
    await refused(as("A", add, [id("A"), m.last, null]), DENIED);
    assert.deepEqual(await potSpiffs(), before);
  });
  await check("After close: later deals, rates and staff changes leave the closed figures alone", async () => {
    await closedScene();
    await deals(2);
    await sql("update public.commission_settings set pot_per_car = 80");
    await sql("update public.staff set active = false where id = $1", [id("B")]);
    assert.deepEqual(await summary("A", m.last), { cars: 3, per_car: 50, pot: 150, team_points: 9, closed: true, has_activity: true });
    assert.equal((await potSpiffs()).length, 2);
  });
  await check("After close: an admin can't delete someone who was paid", async () => {
    await closedScene();
    await refused(as("admin", "delete from public.staff where id = $1", [id("A")]), { code: "23503" });
  });

  // Reopen ---------------------------------------------------------------------

  await check("Reopen: admins only, and only a closed pot", async () => {
    await refused(reopen("admin"), { message: "This pot isn't closed" });
    await closedScene();
    for (const who of ["A", "porter", "former", "stranger", "anon"] as const) await refused(reopen(who), DENIED);
    assert.equal((await potSpiffs()).length, 2);
  });
  await check("Reopen: removes that month's pot spiffs and payouts only, and closing again works", async () => {
    await points("A", 1, "approved", m.start);
    await deals(1, m.start);
    await close("admin", 1, shares(50, { A: 1 }), 50, m.start);
    const payouts = await closedScene();
    await as("admin", "insert into public.adjustments (staff_id, month, amount, note) values ($1, $2, 25, 'Ordinary')", [id("A"), m.last]);
    await reopen("admin");
    assert.deepEqual(await sql("select month, note from public.adjustments order by month"), [
      { month: m.start, note: "Points pot — 1 of 1 points" },
      { month: m.last, note: "Ordinary" },
    ]);
    assert.deepEqual(await sql("select month from public.pot_payouts"), [{ month: m.start }]);
    assert.deepEqual(await sql("select month from public.pot_closes"), [{ month: m.start }]);
    assert.equal((await summary("A", m.last)).closed, false);
    await save("A");
    await sql("delete from public.point_requests where status = 'waiting'");
    await close("admin", 3, payouts);
    assert.equal((await sql("select 1 from public.adjustments where pot_month = $1", [m.last])).length, 2);
  });

  // Concurrency: committed data and separate connections ---------------------------

  const settle = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.message);
  const waiters = async (n: number) => {
    for (let i = 0; i < 200; i += 1) {
      const r = await one("select count(*)::int n from pg_locks where locktype = 'advisory' and not granted");
      if (r.n === n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    assert.fail(`Expected ${n} connection(s) waiting on the month's lock`);
  };
  const race = (name: string, fn: (one: pg.Client, two: pg.Client) => Promise<void>) =>
    report(name, async () => {
      const [first, second] = [await connect(), await connect()];
      try {
        await fn(first, second);
      } finally {
        await first.end();
        await second.end();
        await sql("truncate public.adjustments, public.pot_payouts, public.pot_closes, public.point_requests, public.deals cascade");
      }
    });
  const closeArgs = (payouts: Payout[]) => [m.last, 3, 50, JSON.stringify(payouts)];

  await race("Concurrency: two admins closing at once — both wait on the lock, exactly one succeeds", async (first, second) => {
    const payouts = await scene();
    await signIn(first, "admin", false);
    await signIn(second, "sellerAdmin", false);
    const holder = await connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext('points:' || $1::text))", [m.last]);
    const calls = [settle(first.query(CLOSE, closeArgs(payouts))), settle(second.query(CLOSE, closeArgs(payouts)))];
    await waiters(2).finally(() => holder.end());
    assert.deepEqual((await Promise.all(calls)).sort(), [MSG.alreadyClosed, "ok"].sort());
    assert.equal((await sql("select 1 from public.pot_closes")).length, 1);
    assert.deepEqual((await potSpiffs()).map((s) => s.amount), [100, 50]);
  });
  await race("Concurrency: a close waits for a request being saved, then refuses", async (first, second) => {
    const payouts = await scene();
    await signIn(first, "C", false);
    await signIn(second, "admin", false);
    await first.query("begin");
    await first.query("select public.save_point_request($1)", [JSON.stringify({ item_id: "lot_org", work_date: day(m.last), note: "Late" })]);
    const call = settle(second.query(CLOSE, closeArgs(payouts)));
    await waiters(1);
    await first.query("commit");
    assert.equal(await call, MSG.waiting);
  });
  await race("Concurrency: a close waits for an approval being reversed, then refuses the old numbers", async (first, second) => {
    const payouts = await scene();
    const r = await one("select id, updated_at::text stamp from public.point_requests where staff_id = $1 limit 1", [id("A")]);
    await signIn(first, "sellerAdmin", false);
    await signIn(second, "admin", false);
    await first.query("begin");
    await first.query("select public.decide_point_request($1, false, 'No', $2)", [r.id, r.stamp]);
    const call = settle(second.query(CLOSE, closeArgs(payouts)));
    await waiters(1);
    await first.query("commit");
    assert.equal(await call, MSG.numbers);
  });
  for (const [name, statement] of [
    ["an edit moving a request out of the month", "save"],
    ["a withdrawal", "withdraw"],
    ["a decision", "decide"],
  ]) {
    await race(`Concurrency: ${name} waits for a close, then finds the pot closed`, async (first, second) => {
      const payouts = await scene();
      // C's request is still waiting, and C is away until after the close checks it
      await points("C", 1, "waiting");
      const r = await one("select id, updated_at::text stamp from public.point_requests where staff_id = $1", [id("C")]);
      await sql("update public.staff set active = false where id = $1", [id("C")]);
      try {
        await signIn(first, "admin", false);
        await signIn(second, statement === "decide" ? "sellerAdmin" : "C", false);
        await first.query("begin");
        await first.query(CLOSE, closeArgs(payouts));
        await sql("update public.staff set active = true where id = $1", [id("C")]);
        const call = settle(
          statement === "save"
            ? second.query("select public.save_point_request($1)", [JSON.stringify({ id: r.id, item_id: "lot_org", work_date: day(m.start), note: "Moved" })])
            : statement === "withdraw"
              ? second.query("select public.withdraw_point_request($1)", [r.id])
              : second.query("select public.decide_point_request($1, true, null, $2)", [r.id, r.stamp]),
        );
        await waiters(1);
        await first.query("commit");
        assert.equal(await call, MSG.closed);
        assert.equal((await one("select status from public.point_requests where id = $1", [r.id])).status, "waiting");
      } finally {
        await first.query("rollback");
        await sql("update public.staff set active = true where id = $1", [id("C")]);
      }
    });
  }
  await race("Concurrency: two edits swapping months take the locks in the same order, so they can't deadlock", async (first, second) => {
    await points("A", 1, "waiting", m.last);
    await points("B", 1, "waiting", m.start);
    const reqOf = async (p: Person) => (await one("select id from public.point_requests where staff_id = $1", [id(p)])).id;
    const [a, b] = [await reqOf("A"), await reqOf("B")];
    await signIn(first, "A", false);
    await signIn(second, "B", false);
    const move = (client: pg.Client, reqId: unknown, month: string) =>
      settle(client.query("select public.save_point_request($1)", [JSON.stringify({ id: reqId, item_id: "lot_org", work_date: day(month), note: "Moved" })]));
    // Hold the earlier month: both edits must queue for it before taking the later one
    const holder = await connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext('points:' || $1::text))", [m.start]);
    const calls = [move(first, a, m.start), move(second, b, m.last)];
    await waiters(2)
      .then(async () => assert.deepEqual(await one("select count(*)::int n from pg_locks where locktype = 'advisory' and granted"), { n: 1 }))
      .finally(() => holder.end());
    assert.deepEqual(await Promise.all(calls), ["ok", "ok"]);
  });

  await db.end();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) process.exit(1);
};

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
