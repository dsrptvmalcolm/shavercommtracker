import { describe, expect, it } from "vitest";
import { photoSaveMode } from "./photo-save";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("photoSaveMode", () => {
  it("downloads on Android — its share sheet has no 'save to gallery', downloads land in the gallery", () => {
    expect(photoSaveMode({ userAgent: ANDROID, canShareFiles: true })).toBe("download");
  });

  it("shares on iPhone — the share sheet's 'Save Images' puts them in Photos", () => {
    expect(photoSaveMode({ userAgent: IPHONE, canShareFiles: true })).toBe("share");
  });

  it("downloads where file sharing isn't available", () => {
    expect(photoSaveMode({ userAgent: IPHONE, canShareFiles: false })).toBe("download");
    expect(photoSaveMode({ userAgent: DESKTOP, canShareFiles: false })).toBe("download");
  });
});
