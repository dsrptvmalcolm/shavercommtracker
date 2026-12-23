"use client";

import { type ChangeEvent, useEffect, useReducer, useRef } from "react";
import { fitWithin } from "@/lib/points/photo-size";
import { blobUrls, type Photo, photoReducer, startPhoto } from "@/lib/points/photo-state";
import { createPhotoUpload } from "./actions";

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.8;
const MAX_BYTES = 50 * 1024 * 1024; // the bucket's limit
const UNREADABLE = "That photo couldn't be read — try a screenshot or a different photo";
const UPLOAD_FAILED = "The upload didn't finish — check your signal and try again";

/** Always redraws, even small photos: that turns any format into JPEG and drops location data. */
const toJpeg = async (file: File): Promise<Blob> => {
  const source = URL.createObjectURL(file);
  try {
    // An <img> applies the photo's rotation to its size and to what gets drawn
    const img = new Image();
    img.src = source;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("no size");
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, MAX_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "white"; // JPEG has no transparency; see-through screenshots would turn black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    // A browser that can't write JPEG hands back a PNG, which the bucket refuses
    if (!blob || blob.type !== "image/jpeg" || blob.size > MAX_BYTES) throw new Error("no usable JPEG");
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
};

/** The same request supabase-js's uploadToSignedUrl sends for a Blob; the link's token is the authorization. */
const putPhoto = async (url: string, photo: Blob, signal: AbortSignal): Promise<void> => {
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", photo);
  const res = await fetch(url, { method: "PUT", body, signal });
  if (!res.ok) throw new Error(`upload failed: ${res.status}`);
};

type Props = {
  /** The photo already on the request. No url when the file is missing. */
  initial?: Photo;
  onUploading: (uploading: boolean) => void;
};

/**
 * One optional photo. It uploads as soon as it's picked; the form only sends its path (`photo_path`).
 * The last good photo stays attached until a replacement has fully uploaded (see photo-state.ts).
 */
export function PhotoField({ initial, onUploading }: Props) {
  const [state, dispatch] = useReducer(photoReducer, initial, startPhoto);
  const { saved, pending, error } = state;
  const uploading = pending !== null;
  const lastPick = useRef(0);
  const request = useRef<AbortController>(null);
  const previews = useRef<string[]>([]);

  useEffect(() => onUploading(uploading), [uploading, onUploading]);

  // Release previews once nothing can show them again
  useEffect(() => {
    const inUse = blobUrls(state);
    previews.current.filter((url) => !inUse.includes(url)).forEach((url) => URL.revokeObjectURL(url));
    previews.current = inUse;
  }, [state]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const upload = async (file: File) => {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    const pick = ++lastPick.current;
    dispatch({ type: "pick", pick });

    const photo = await toJpeg(file).catch(() => null);
    if (signal.aborted) return;
    if (!photo) return dispatch({ type: "failed", pick, message: UNREADABLE });
    dispatch({ type: "ready", pick, url: URL.createObjectURL(photo) });
    try {
      const target = await createPhotoUpload();
      if (signal.aborted) return;
      if ("error" in target) return dispatch({ type: "failed", pick, message: target.error });
      await putPhoto(target.url, photo, signal);
      dispatch({ type: "uploaded", pick, path: target.path });
    } catch (err) {
      if (signal.aborted) return;
      console.error("point photo upload failed:", (err as Error).message);
      dispatch({ type: "failed", pick, message: UPLOAD_FAILED });
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so picking the same photo again after an error still counts as a change
    if (file) void upload(file);
  };

  const onRemove = () => {
    request.current?.abort();
    dispatch({ type: "remove" });
  };

  const hasPhoto = saved !== null || uploading;
  const preview = pending?.url ?? saved?.url;
  return (
    <div>
      <span className="field-label">Photo (optional)</span>
      <input type="hidden" name="photo_path" value={saved?.path ?? ""} />
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- private signed link or local preview
        <img src={preview} alt="Photo for this request" className="mb-3 max-h-64 max-w-full rounded-md object-contain" />
      ) : (
        saved && <p className="mb-3 text-sm text-on-surface-muted">Photo missing</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {/* No `capture` and no `name`: phones offer camera and library, and the file itself never goes to our server */}
        <label className="btn-secondary relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
          {hasPhoto ? "Change photo" : "Add photo"}
          <input type="file" accept="image/*" onChange={onPick} className="sr-only" />
        </label>
        {hasPhoto && (
          <button type="button" onClick={onRemove} className="btn-secondary">
            Remove photo
          </button>
        )}
        <span role="status" className="text-sm text-on-surface-muted">{uploading && "Uploading…"}</span>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
          {saved && <span className="block text-on-surface">Your earlier photo is still attached.</span>}
        </p>
      )}
    </div>
  );
}
