import { describe, expect, it } from "vitest";
import { cleanLink } from "./request";

const BAD_LINK = "Links must start with http:// or https://";

// A link like facebook.com@evil.com reads as Facebook to the approving admin but opens evil.com
describe("cleanLink with a user or password in the address", () => {
  it.each([
    "facebook.com@evil.com",
    "https://facebook.com@evil.com/x",
    "https://user:secret@evil.com",
    "https://:secret@evil.com",
    "me@x.com",
  ])("throws on %s", (raw) => {
    expect(() => cleanLink(raw)).toThrow(BAD_LINK);
  });

  it("still accepts @ in the path or query", () => {
    expect(cleanLink("https://www.tiktok.com/@shaver/video/1")).toBe("https://www.tiktok.com/@shaver/video/1");
    expect(cleanLink("tiktok.com/@shaver")).toBe("https://tiktok.com/@shaver");
    expect(cleanLink("https://x.com/a?email=me@x.com")).toBe("https://x.com/a?email=me@x.com");
  });
});
