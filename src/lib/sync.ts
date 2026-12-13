import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { useApp } from "../store/app";
import { appStorage } from "./platform";
import { loadPhoto } from "./photos";
import { datesWithData, dayReport, type ReportInput } from "./report";
import { allExercises } from "../store/app";

/**
 * Sync to a private GitHub repo, so Claude can read what you eat and train without you sending it.
 *
 * Layout of the data repo:
 *   days/YYYY-MM-DD.json      one file per day (meals, foods, photo refs, workouts, weight)
 *   photos/YYYY-MM-DD/<id>.jpg meal photos
 *   plan.json                 goals, profile and routines
 *
 * Only changed files are uploaded (a hash of each file is remembered). The token and repo name
 * live in their own storage key, never in backups or in the data repo.
 */

export interface SyncState {
  repo: string; // "owner/name"
  token: string;
  enabled: boolean;
  lastSyncAt?: number;
  lastError?: string;
  /** path → hash of what was uploaded and the blob sha GitHub returned */
  files: Record<string, { hash: string; sha: string }>;
  configure: (repo: string, token: string) => void;
  disable: () => void;
}

export const useSync = create<SyncState>()(
  persist(
    (set) => ({
      repo: "",
      token: "",
      enabled: false,
      files: {},
      configure: (repo, token) =>
        set((s) => ({ repo: repo.trim(), token: token.trim(), enabled: true, lastError: undefined, files: repo.trim() === s.repo ? s.files : {} })),
      disable: () => set({ enabled: false, token: "", lastError: undefined }),
    }),
    { name: "pulse-sync-v1", storage: createJSONStorage(() => appStorage) },
  ),
);

/** djb2 — only used to notice that a file changed. */
export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

function utf8Base64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

type Wanted = { hash: string; content: () => Promise<string | null> };

/** Every file the data repo should hold right now. */
export function wantedFiles(state: ReportInput & Pick<ReturnType<typeof useApp.getState>, "profile" | "routines" | "exerciseGoals" | "unit">): Map<string, Wanted> {
  const out = new Map<string, Wanted>();
  for (const date of datesWithData(state)) {
    const json = JSON.stringify(dayReport(state, date), null, 1);
    out.set(`days/${date}.json`, { hash: hash(json), content: async () => utf8Base64(json) });
  }
  for (const p of state.mealPhotos) {
    out.set(`photos/${p.date}/${p.id}.jpg`, { hash: p.id, content: () => loadPhoto(p.id) });
  }
  const names = new Map(allExercises(state.customExercises).map((e) => [e.id, e.name]));
  const plan = JSON.stringify(
    {
      profile: state.profile,
      unit: state.unit,
      nutritionGoals: state.nutritionGoals,
      exerciseGoals: state.exerciseGoals,
      routines: state.routines.map((r) => ({
        name: r.name,
        notes: r.notes,
        exercises: r.exercises.map((e) => ({ name: names.get(e.exerciseId) ?? "Exercise", sets: e.sets, reps: e.repRange })),
      })),
    },
    null,
    1,
  );
  out.set("plan.json", { hash: hash(plan), content: async () => utf8Base64(plan) });
  return out;
}

class GhError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function gh(token: string, method: string, url: string, body?: unknown) {
  const res = await fetch(`https://api.github.com${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      res.status === 401
        ? "The token is wrong or expired."
        : res.status === 403
          ? "The token can't write to that repo. Give it Contents: Read and write."
          : res.status === 404
            ? "Repo not found, or the token can't see it."
            : (json as { message?: string } | null)?.message ?? `GitHub error ${res.status}`;
    throw new GhError(res.status, msg);
  }
  return json as Record<string, unknown> | null;
}

/** Check a repo + token before saving them. Refuses public repos: your food log and photos stay private. */
export async function checkRepo(repo: string, token: string): Promise<void> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo.trim())) throw new Error("Write the repo as owner/name, e.g. yourname/pulse-data.");
  const r = await gh(token.trim(), "GET", `/repos/${repo.trim()}`);
  if (!r?.private) throw new Error("That repo is public. Use a private repo for your data.");
  const perms = r.permissions as { push?: boolean } | undefined;
  if (perms && !perms.push) throw new Error("The token can't write to that repo. Give it Contents: Read and write.");
}

async function currentSha(token: string, repo: string, path: string): Promise<string | undefined> {
  try {
    const r = await gh(token, "GET", `/repos/${repo}/contents/${path}`);
    return (r?.sha as string) ?? undefined;
  } catch (e) {
    if (e instanceof GhError && e.status === 404) return undefined;
    throw e;
  }
}

let running: Promise<void> | null = null;

/** Upload what changed since last time. Safe to call often; does nothing when sync is off. */
export function syncNow(): Promise<void> {
  if (running) return running;
  running = (async () => {
    if (!useApp.persist.hasHydrated() || !useSync.persist.hasHydrated()) return;
    const cfg = useSync.getState();
    if (!cfg.enabled || !cfg.token || !cfg.repo) return;
    const { repo, token } = cfg;
    const want = wantedFiles(useApp.getState());
    const files = { ...cfg.files };
    const save = () => useSync.setState({ files: { ...files } });
    try {
      for (const [path, w] of want) {
        if (files[path]?.hash === w.hash) continue;
        const content = await w.content();
        if (content == null) continue; // photo file missing on this phone
        const put = async (sha?: string) =>
          gh(token, "PUT", `/repos/${repo}/contents/${path}`, { message: `Pulse: ${path}`, content, ...(sha ? { sha } : {}) });
        let r;
        try {
          r = await put(files[path]?.sha);
        } catch (e) {
          // sha unknown or stale (e.g. first sync on a new phone): look it up and try once more
          if (!(e instanceof GhError) || (e.status !== 409 && e.status !== 422)) throw e;
          r = await put(await currentSha(token, repo, path));
        }
        const sha = ((r?.content as { sha?: string } | undefined)?.sha) ?? "";
        files[path] = { hash: w.hash, sha };
        save();
      }
      for (const path of Object.keys(files)) {
        if (want.has(path)) continue;
        const sha = files[path].sha || (await currentSha(token, repo, path));
        if (sha) {
          try {
            await gh(token, "DELETE", `/repos/${repo}/contents/${path}`, { message: `Pulse: remove ${path}`, sha });
          } catch (e) {
            if (!(e instanceof GhError) || e.status !== 404) throw e;
          }
        }
        delete files[path];
        save();
      }
      useSync.setState({ lastSyncAt: Date.now(), lastError: undefined });
    } catch (e) {
      const offline = e instanceof TypeError; // fetch failed: no internet
      useSync.setState({ lastError: offline ? "No internet. Will retry." : (e as Error).message });
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Sync when the app goes to the background, when it comes back, and a couple of minutes after changes. */
export function startSync(): () => void {
  let timer = 0;
  const later = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void syncNow(), ms);
  };
  const unsub = useApp.subscribe((s, prev) => {
    if (s.foodLog !== prev.foodLog || s.mealPhotos !== prev.mealPhotos || s.workouts !== prev.workouts || s.weights !== prev.weights) later(120_000);
  });
  const onVis = () => {
    if (document.visibilityState === "hidden") void syncNow();
    else later(5_000);
  };
  document.addEventListener("visibilitychange", onVis);
  later(5_000);
  return () => {
    unsub();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVis);
  };
}
