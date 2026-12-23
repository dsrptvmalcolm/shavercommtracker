import { describe, expect, it } from "vitest";
import { readAll } from "./read-all";

const rows = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** A server holding `total` rows that returns at most `cap` per request, whatever range is asked for. */
const server = (total: number, cap: number) => {
  const all = rows(total);
  const asked: [number, number][] = [];
  const fetchPage = async (from: number, to: number) => {
    asked.push([from, to]);
    return { data: all.slice(from, Math.min(to + 1, from + cap)), error: null };
  };
  return { fetchPage, asked };
};

describe("readAll", () => {
  it("reads past one page", async () => {
    const { fetchPage } = server(2500, 1000);
    expect(await readAll(fetchPage)).toEqual(rows(2500));
  });

  it("reads everything when the server returns fewer rows than asked for", async () => {
    const { fetchPage, asked } = server(250, 100);
    expect(await readAll(fetchPage)).toEqual(rows(250));
    expect(asked.map(([from]) => from)).toEqual([0, 100, 200, 250]);
  });

  it("returns nothing for an empty table", async () => {
    const { fetchPage, asked } = server(0, 1000);
    expect(await readAll(fetchPage)).toEqual([]);
    expect(asked).toEqual([[0, 999]]);
  });

  it("throws when any page fails, rather than returning part of the list", async () => {
    const failure = new Error("page 2 failed");
    const fetchPage = async (from: number) =>
      from === 0 ? { data: rows(10), error: null } : { data: null, error: failure };
    await expect(readAll(fetchPage)).rejects.toBe(failure);
  });
});
