/** A photo that finished uploading. No url when its file is missing. */
export type Photo = { path: string; url?: string };

export type PhotoState = {
  /** The last good photo: what the form sends. Only a finished replacement or Remove changes it. */
  saved: Photo | null;
  /** The pick being read or uploaded; `url` is its preview once it has been read */
  pending: { pick: number; url?: string } | null;
  error?: string;
};

export type PhotoAction =
  | { type: "pick"; pick: number }
  | { type: "ready"; pick: number; url: string }
  | { type: "uploaded"; pick: number; path: string }
  | { type: "failed"; pick: number; message: string }
  | { type: "remove" };

export const startPhoto = (saved?: Photo): PhotoState => ({ saved: saved ?? null, pending: null });

export const photoReducer = (state: PhotoState, action: PhotoAction): PhotoState => {
  if (action.type === "remove") return { saved: null, pending: null };
  if (action.type === "pick") return { saved: state.saved, pending: { pick: action.pick } };
  // A later pick or Remove replaced this one
  if (state.pending?.pick !== action.pick) return state;
  switch (action.type) {
    case "ready":
      return { ...state, pending: { pick: action.pick, url: action.url } };
    case "uploaded":
      return { saved: { path: action.path, url: state.pending.url }, pending: null };
    case "failed":
      return { saved: state.saved, pending: null, error: action.message };
  }
};

/** Local previews still in use. Any other blob URL can be released. */
export const blobUrls = ({ saved, pending }: PhotoState): string[] =>
  [saved?.url, pending?.url].filter((url): url is string => url?.startsWith("blob:") ?? false);
