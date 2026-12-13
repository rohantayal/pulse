import { Directory, Filesystem } from "@capacitor/filesystem";
import { useEffect, useState } from "react";
import { isNative } from "./platform";

/**
 * Meal photos. Only the photo's id/date/meal live in app state; the image itself is a small JPEG
 * kept in the app's private files on Android (localStorage in a browser), so saved state stays light.
 */

const MAX_SIDE = 1024;
const QUALITY = 0.72;
const DIR = "photos";

const cache = new Map<string, string>();

const path = (id: string) => `${DIR}/${id}.jpg`;
const webKey = (id: string) => `pulse-photo-${id}`;

/** Shrink a picked/captured image to a JPEG (max 1024 px on the long side). Returns base64 without the data: prefix. */
export async function compressImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("Couldn't read that image"));
      i.src = url;
    });
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't process that image");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", QUALITY).split(",")[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function savePhoto(id: string, base64: string): Promise<void> {
  if (isNative) {
    await Filesystem.writeFile({ path: path(id), data: base64, directory: Directory.Data, recursive: true });
  } else {
    try {
      localStorage.setItem(webKey(id), base64);
    } catch {
      throw new Error("Browser storage is full");
    }
  }
  cache.set(id, base64);
}

/** The photo as base64 (no data: prefix), or null when it's missing. */
export async function loadPhoto(id: string): Promise<string | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  try {
    const data = isNative
      ? ((await Filesystem.readFile({ path: path(id), directory: Directory.Data })).data as string)
      : localStorage.getItem(webKey(id));
    if (data) cache.set(id, data);
    return data ?? null;
  } catch {
    return null;
  }
}

export async function deletePhotoFile(id: string): Promise<void> {
  cache.delete(id);
  try {
    if (isNative) await Filesystem.deleteFile({ path: path(id), directory: Directory.Data });
    else localStorage.removeItem(webKey(id));
  } catch {
    /* already gone */
  }
}

/** Copy a photo into the cache folder and return its URI, so the share sheet can hand it to other apps (Android only). */
export async function photoShareUri(id: string, name: string): Promise<string | null> {
  if (!isNative) return null;
  const data = await loadPhoto(id);
  if (!data) return null;
  try {
    const res = await Filesystem.writeFile({ path: `share/${name}`, data, directory: Directory.Cache, recursive: true });
    return res.uri;
  } catch {
    return null;
  }
}

/** data: URL for an <img>, loaded lazily. */
export function usePhoto(id: string): string | null {
  const [src, setSrc] = useState<string | null>(() => {
    const hit = cache.get(id);
    return hit ? `data:image/jpeg;base64,${hit}` : null;
  });
  useEffect(() => {
    let live = true;
    void loadPhoto(id).then((b) => live && setSrc(b ? `data:image/jpeg;base64,${b}` : null));
    return () => {
      live = false;
    };
  }, [id]);
  return src;
}
