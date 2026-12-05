export type PhotoSaveMode = "share" | "download";

/**
 * How the Marketplace kit saves photos to the phone.
 * - iPhone: the share sheet's "Save Images" puts them straight into Photos.
 * - Android: the share sheet only lists apps (no "save to gallery"), so download instead — Chrome saves to
 *   Downloads, which shows up in the gallery. Sharing stays available as a secondary option.
 * - Anything without file sharing (most desktops): download.
 */
export const photoSaveMode = ({ userAgent, canShareFiles }: { userAgent: string; canShareFiles: boolean }): PhotoSaveMode =>
  canShareFiles && !/Android/i.test(userAgent) ? "share" : "download";
