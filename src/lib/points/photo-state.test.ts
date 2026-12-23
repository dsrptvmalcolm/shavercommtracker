import { describe, expect, it } from "vitest";
import { blobUrls, photoReducer, startPhoto, type PhotoAction, type PhotoState } from "./photo-state";

const run = (from: PhotoState, ...actions: PhotoAction[]) => actions.reduce(photoReducer, from);
const empty = startPhoto();
const uploadA: PhotoAction[] = [
  { type: "pick", pick: 1 },
  { type: "ready", pick: 1, url: "blob:a" },
  { type: "uploaded", pick: 1, path: "me/a.jpg" },
];
const photoA = { path: "me/a.jpg", url: "blob:a" };

describe("photoReducer", () => {
  it("attaches the first photo once it has uploaded", () => {
    expect(run(empty, ...uploadA.slice(0, 2))).toEqual({ saved: null, pending: { pick: 1, url: "blob:a" } });
    expect(run(empty, ...uploadA)).toEqual({ saved: photoA, pending: null });
  });

  it("has no photo when the first one fails", () => {
    expect(run(empty, { type: "pick", pick: 1 }, { type: "failed", pick: 1, message: "no" })).toEqual({ saved: null, pending: null, error: "no" });
  });

  it("keeps the last good photo while its replacement uploads, then swaps", () => {
    const uploading = run(empty, ...uploadA, { type: "pick", pick: 2 }, { type: "ready", pick: 2, url: "blob:b" });
    expect(uploading).toEqual({ saved: photoA, pending: { pick: 2, url: "blob:b" } });
    expect(run(uploading, { type: "uploaded", pick: 2, path: "me/b.jpg" })).toEqual({ saved: { path: "me/b.jpg", url: "blob:b" }, pending: null });
  });

  it("keeps the last good photo when a replacement can't be read or uploaded", () => {
    const failed: PhotoAction = { type: "failed", pick: 2, message: "no" };
    const kept = { saved: photoA, pending: null, error: "no" };
    expect(run(empty, ...uploadA, { type: "pick", pick: 2 }, failed)).toEqual(kept);
    expect(run(empty, ...uploadA, { type: "pick", pick: 2 }, { type: "ready", pick: 2, url: "blob:b" }, failed)).toEqual(kept);
  });

  it("keeps A when C, picked while B was uploading, fails", () => {
    const state = run(
      empty,
      ...uploadA,
      { type: "pick", pick: 2 },
      { type: "ready", pick: 2, url: "blob:b" },
      { type: "pick", pick: 3 },
      { type: "uploaded", pick: 2, path: "me/b.jpg" },
      { type: "failed", pick: 3, message: "no" },
    );
    expect(state).toEqual({ saved: photoA, pending: null, error: "no" });
  });

  it("ignores everything an earlier pick reports late", () => {
    const state = run(empty, { type: "pick", pick: 1 }, { type: "pick", pick: 2 });
    expect(run(state, { type: "ready", pick: 1, url: "blob:a" })).toBe(state);
    expect(run(state, { type: "uploaded", pick: 1, path: "me/a.jpg" })).toBe(state);
    expect(run(state, { type: "failed", pick: 1, message: "no" })).toBe(state);
  });

  it("leaves no photo after Remove, even during an upload that finishes later", () => {
    const none = { saved: null, pending: null };
    expect(run(empty, ...uploadA, { type: "remove" })).toEqual(none);
    const removed = run(empty, ...uploadA, { type: "pick", pick: 2 }, { type: "ready", pick: 2, url: "blob:b" }, { type: "remove" });
    expect(removed).toEqual(none);
    expect(run(removed, { type: "uploaded", pick: 2, path: "me/b.jpg" })).toEqual(none);
  });

  it("keeps the path of a saved photo with no link after a failed replacement", () => {
    const state = run(startPhoto({ path: "me/old.jpg" }), { type: "pick", pick: 1 }, { type: "failed", pick: 1, message: "no" });
    expect(state).toEqual({ saved: { path: "me/old.jpg" }, pending: null, error: "no" });
  });

  it("clears an old error on the next pick or Remove", () => {
    const failed = run(empty, { type: "pick", pick: 1 }, { type: "failed", pick: 1, message: "no" });
    expect(run(failed, { type: "pick", pick: 2 }).error).toBeUndefined();
    expect(run(failed, { type: "remove" }).error).toBeUndefined();
  });
});

describe("blobUrls", () => {
  it("lists the previews still needed, not signed links", () => {
    expect(blobUrls(startPhoto({ path: "me/old.jpg", url: "https://x.test/old" }))).toEqual([]);
    const replacing = run(empty, ...uploadA, { type: "pick", pick: 2 }, { type: "ready", pick: 2, url: "blob:b" });
    expect(blobUrls(replacing)).toEqual(["blob:a", "blob:b"]);
    expect(blobUrls(run(replacing, { type: "failed", pick: 2, message: "no" }))).toEqual(["blob:a"]);
    expect(blobUrls(run(replacing, { type: "uploaded", pick: 2, path: "me/b.jpg" }))).toEqual(["blob:b"]);
    expect(blobUrls(run(replacing, { type: "remove" }))).toEqual([]);
  });
});
