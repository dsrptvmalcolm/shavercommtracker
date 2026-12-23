import { describe, expect, it } from "vitest";
import {
  approvedCount,
  cleanLink,
  duplicateLinkIds,
  requestSchema,
  requestSchemaAt,
  standingsFor,
  type PointRequest,
} from "./request";

const req = (over: Partial<PointRequest> = {}): PointRequest => ({
  id: "r1",
  staffId: "a",
  itemId: "social",
  workDate: "2027-01-10",
  month: "2027-01",
  note: "Posted a walkaround",
  link: null,
  photoPath: null,
  status: "approved",
  declineReason: null,
  createdAt: "2027-01-10T15:00:00.000001+00:00",
  updatedAt: "2027-01-10T15:00:00.000001+00:00",
  ...over,
});

const BAD_LINK = "Links must start with http:// or https://";

describe("cleanLink", () => {
  it("adds https:// when there is no scheme", () => {
    expect(cleanLink("facebook.com/x")).toBe("https://facebook.com/x");
    expect(cleanLink("  facebook.com/x  ")).toBe("https://facebook.com/x");
    expect(cleanLink("example.com:8080/x")).toBe("https://example.com:8080/x");
  });

  it("keeps an http or https link as it is", () => {
    expect(cleanLink("https://facebook.com/x")).toBe("https://facebook.com/x");
    expect(cleanLink("http://facebook.com/x/?id=1#top")).toBe("http://facebook.com/x/?id=1#top");
  });

  it("returns null when blank", () => {
    expect(cleanLink("")).toBeNull();
    expect(cleanLink("  ")).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "ftp://x.com",
    "mailto:me@x.com",
    "data:text/html,hi",
    "javascript:1",
    "https://",
    "lot",
    "not a link",
  ])("throws on %s", (raw) => {
    expect(() => cleanLink(raw)).toThrow(BAD_LINK);
  });
});

describe("requestSchema", () => {
  // 11 PM Central on January 31: UTC is already February 1
  const schema = requestSchemaAt(() => new Date("2027-02-01T05:00:00Z"));
  const input = { item_id: "social", work_date: "2027-01-31", note: "Posted a walkaround", link: "", photo_path: "" };
  const messages = (over: Record<string, unknown>) =>
    schema.safeParse({ ...input, ...over }).error?.issues.map((i) => i.message);

  it("trims the note and turns blank link and photo into null", () => {
    expect(schema.parse({ ...input, note: "  hi  " })).toEqual({
      item_id: "social",
      work_date: "2027-01-31",
      note: "hi",
      link: null,
      photo_path: null,
    });
  });

  it("accepts a missing link and photo, and keeps an id", () => {
    const parsed = schema.parse({ id: "abc", item_id: "lot_org", work_date: "2027-01-31", note: "Swept" });
    expect(parsed).toMatchObject({ id: "abc", link: null, photo_path: null });
  });

  it("cleans the link", () => {
    expect(schema.parse({ ...input, link: " facebook.com/x " }).link).toBe("https://facebook.com/x");
  });

  it("reports a bad link as an issue instead of throwing", () => {
    expect(messages({ link: "javascript:alert(1)" })).toEqual([BAD_LINK]);
  });

  it("limits the note to 1-500 characters after trimming", () => {
    expect(messages({ note: "   " })).toEqual(["Add a note"]);
    expect(messages({ note: ` ${"a".repeat(500)} ` })).toBeUndefined();
    expect(messages({ note: "a".repeat(501) })).toEqual(["Keep the note to 500 characters or fewer"]);
  });

  it("limits the link to 2,000 characters", () => {
    const base = "https://facebook.com/";
    expect(messages({ link: base + "a".repeat(2000 - base.length) })).toBeUndefined();
    expect(messages({ link: base + "a".repeat(2001 - base.length) })).toEqual(["That link is too long"]);
  });

  it("needs an item and a real date", () => {
    expect(messages({ item_id: "" })).toEqual(["Choose what the point is for"]);
    expect(messages({ work_date: "" })).toEqual(["Add the work date"]);
    expect(messages({ work_date: "2027-02-30" })).toEqual(["Add the work date"]);
  });

  it("refuses a date after today in Central time", () => {
    expect(messages({ work_date: "2027-01-31" })).toBeUndefined();
    expect(messages({ work_date: "2027-02-01" })).toEqual(["The work date can't be in the future"]);
  });

  it("uses the real clock by default", () => {
    expect(requestSchema.safeParse({ ...input, work_date: "2020-01-01" }).success).toBe(true);
    expect(requestSchema.safeParse({ ...input, work_date: "2999-01-01" }).success).toBe(false);
  });
});

describe("duplicateLinkIds", () => {
  it("ignores host case and a trailing slash", () => {
    const ids = duplicateLinkIds([
      req({ id: "1", link: "https://Facebook.com/x/" }),
      req({ id: "2", link: "https://facebook.com/x" }),
      req({ id: "3", link: "https://facebook.com/y" }),
    ]);
    expect(ids).toEqual(new Set(["1", "2"]));
  });

  it("ignores blank links", () => {
    expect(duplicateLinkIds([req({ id: "1" }), req({ id: "2" }), req({ id: "3", link: "" })])).toEqual(new Set());
  });

  it("keeps different query strings and paths apart", () => {
    const ids = duplicateLinkIds([
      req({ id: "1", link: "https://facebook.com/x?id=1" }),
      req({ id: "2", link: "https://facebook.com/x?id=2" }),
      req({ id: "3", link: "https://facebook.com/X?id=1" }),
    ]);
    expect(ids).toEqual(new Set());
  });

  it("still compares a stored link it can't parse", () => {
    const ids = duplicateLinkIds([req({ id: "1", link: "https://[" }), req({ id: "2", link: "https://[" })]);
    expect(ids).toEqual(new Set(["1", "2"]));
  });
});

describe("standingsFor", () => {
  it("counts approved only, leaves out inactive people and sorts by points then staffId", () => {
    const standings = standingsFor(
      [
        req({ id: "1", staffId: "c" }),
        req({ id: "2", staffId: "b" }),
        req({ id: "3", staffId: "d" }),
        req({ id: "4", staffId: "d", itemId: "review" }),
        req({ id: "5", staffId: "d", itemId: "review" }),
        req({ id: "6", staffId: "b", status: "waiting" }),
        req({ id: "7", staffId: "c", status: "declined" }),
        req({ id: "8", staffId: "gone" }),
        req({ id: "9", staffId: "e", status: "waiting" }),
      ],
      new Set(["b", "c", "d", "e"]),
    );
    expect(standings).toEqual([
      { staffId: "d", points: 3, byItem: { social: 1, review: 2 } },
      { staffId: "b", points: 1, byItem: { social: 1 } },
      { staffId: "c", points: 1, byItem: { social: 1 } },
    ]);
  });
});

describe("approvedCount", () => {
  it("counts only that person, item, month and approved status", () => {
    const requests = [
      req({ id: "1" }),
      req({ id: "2" }),
      req({ id: "3", staffId: "b" }),
      req({ id: "4", itemId: "review" }),
      req({ id: "5", month: "2027-02" }),
      req({ id: "6", status: "waiting" }),
      req({ id: "7", status: "declined" }),
    ];
    expect(approvedCount(requests, "a", "social", "2027-01")).toBe(2);
  });
});
