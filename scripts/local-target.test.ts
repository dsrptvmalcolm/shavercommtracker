import { describe, expect, it } from "vitest";
import { localTargetError } from "./local-target";

const local = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  POSTGRES_URL_NON_POOLING: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
};

describe("localTargetError", () => {
  it("allows 127.0.0.1 and localhost", () => {
    expect(localTargetError(local)).toBeNull();
    expect(
      localTargetError({
        NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
        POSTGRES_URL_NON_POOLING: "postgres://postgres:postgres@localhost:54322/postgres?sslmode=disable",
      }),
    ).toBeNull();
  });

  it.each([
    ["a hosted Supabase project", "https://abcdefgh.supabase.co", "postgresql://postgres:pw@db.abcdefgh.supabase.co:5432/postgres"],
    ["a lookalike host", "http://localhost.example.com:54321", "postgresql://postgres:pw@localhost.example.com:5432/postgres"],
    ["credentials containing localhost", "https://localhost@abcdefgh.supabase.co", "postgresql://localhost:127.0.0.1@db.abcdefgh.supabase.co/postgres"],
  ])("refuses %s in either address", (_, api, database) => {
    expect(localTargetError({ ...local, NEXT_PUBLIC_SUPABASE_URL: api })).toMatch(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(localTargetError({ ...local, POSTGRES_URL_NON_POOLING: database })).toMatch(/POSTGRES_URL_NON_POOLING/);
  });

  it.each(["NEXT_PUBLIC_SUPABASE_URL", "POSTGRES_URL_NON_POOLING"] as const)("refuses a missing or unreadable %s", (name) => {
    expect(localTargetError({ ...local, [name]: undefined })).toMatch(name);
    expect(localTargetError({ ...local, [name]: "" })).toMatch(name);
    expect(localTargetError({ ...local, [name]: "localhost" })).toMatch(name);
  });

  it("refuses a query setting that would redirect the database connection", () => {
    const POSTGRES_URL_NON_POOLING = `${local.POSTGRES_URL_NON_POOLING}?host=db.abcdefgh.supabase.co`;
    expect(localTargetError({ ...local, POSTGRES_URL_NON_POOLING })).toMatch(/POSTGRES_URL_NON_POOLING/);
  });

  it("never repeats the address, which can hold a password", () => {
    const POSTGRES_URL_NON_POOLING = "postgresql://postgres:s3cret@db.abcdefgh.supabase.co/postgres";
    expect(localTargetError({ ...local, POSTGRES_URL_NON_POOLING })).not.toMatch(/s3cret|abcdefgh/);
  });
});
