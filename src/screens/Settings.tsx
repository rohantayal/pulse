import { useRef, useState } from "react";
import { CloudUpload, Download, RefreshCw, Scale, Upload, UserRound } from "lucide-react";
import { cn as clsx } from "../lib/cn";
import { useApp } from "../store/app";
import { useUi } from "../store/ui";
import { isNative } from "../lib/platform";
import { describeBackup, makeBackup, parseBackup, saveBackupFile, type BackupFile } from "../lib/backup";
import { Button, Card, Confirm, PageHeader, Screen, SectionTitle } from "../components/ui";
import { reminderPermission, syncReminders } from "../lib/reminders";
import type { Reminders } from "../types";
import { checkRepo, syncNow, useSync } from "../lib/sync";
import { inputCls } from "../components/ui";

function ago(ts?: number) {
  if (!ts) return "never";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d > 1 ? "s" : ""} ago`;
}

export function SettingsPage() {
  const { pop, push, showToast } = useUi();
  const unit = useApp((s) => s.unit);
  const lastBackupAt = useApp((s) => s.lastBackupAt);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function exportNow() {
    try {
      await saveBackupFile(makeBackup(useApp.getState() as unknown as Record<string, unknown>));
      useApp.getState().markBackedUp();
    } catch {
      /* share sheet dismissed */
    }
  }

  async function pickFile(file: File) {
    try {
      setPending(parseBackup(await file.text()));
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  return (
    <Screen>
      <PageHeader title="Settings" onBack={pop} />
      <div className="px-3 pb-12">
        <SectionTitle>Units</SectionTitle>
        <Card className="flex items-center gap-3">
          <Scale size={20} className="text-tx2" />
          <div className="flex-1 font-medium">Weight</div>
          <div className="flex rounded-lg bg-surf2 p-0.5 text-sm font-medium">
            {(["kg", "lb"] as const).map((u) => (
              <button key={u} onClick={() => useApp.getState().setUnit(u)} className={clsx("rounded-md px-4 py-1.5", unit === u ? "bg-acc text-white" : "text-tx2")}>
                {u}
              </button>
            ))}
          </div>
        </Card>

        <RemindersSection />

        <SyncSection />

        <SectionTitle>Backup</SectionTitle>
        <Card>
          <div className="text-sm text-tx2">
            {isNative
              ? "Android backs the app up to your Google Drive about once a day and restores it if you reinstall. For an instant copy, export a backup file."
              : "Your data lives in this browser. Export a backup file to keep it safe or move it to the app."}{" "}
            Meal photos aren't in the backup file; Sync with Claude keeps a copy of them.
          </div>
          <div className="mt-1 text-xs text-tx3">Last backup file: {ago(lastBackupAt)}</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button onClick={exportNow}>
              <Download size={16} /> Export
            </Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> Restore
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void pickFile(f);
            }}
          />
        </Card>

        <SectionTitle>Plan</SectionTitle>
        <Card onClick={() => push({ kind: "onboarding" })} className="flex items-center gap-3">
          <UserRound size={20} className="text-tx2" />
          <div className="flex-1 font-medium">Set up my plan again</div>
        </Card>

        <p className="mt-8 text-center text-xs text-tx3">Pulse {__APP_VERSION__}</p>
      </div>

      <Confirm
        open={!!pending}
        title="Restore this backup?"
        message={pending ? `${describeBackup(pending)}. This replaces everything currently in the app.` : undefined}
        confirmLabel="Replace my data"
        destructive
        onCancel={() => setPending(null)}
        onConfirm={() => {
          if (pending) useApp.getState().restoreData(pending.data);
          setPending(null);
          showToast("Backup restored");
          pop();
        }}
      />
    </Screen>
  );
}

/** Gentle nudges to log meals. Skipped automatically once you've done it. */
function RemindersSection() {
  const reminders = useApp((s) => s.reminders);
  const showToast = useUi((s) => s.showToast);

  async function update(next: Reminders, turningOn: boolean) {
    if (turningOn) {
      if (!isNative) {
        showToast("Reminders work in the Android app");
        return;
      }
      if (!(await reminderPermission())) {
        showToast("Allow notifications for Pulse in Android settings");
        return;
      }
    }
    useApp.getState().setReminders(next);
    void syncReminders();
  }

  const rows: { key: "breakfast" | "lunch" | "dinner"; label: string; hint: string }[] = [
    { key: "breakfast", label: "Breakfast", hint: "Skipped once logged" },
    { key: "lunch", label: "Lunch", hint: "Skipped once logged" },
    { key: "dinner", label: "Dinner", hint: "Skipped once logged" },
  ];
  const get = (k: (typeof rows)[number]["key"]) => reminders.meals[k];
  const put = (k: (typeof rows)[number]["key"], v: { on: boolean; time: string }): Reminders =>
    ({ ...reminders, meals: { ...reminders.meals, [k]: v } });

  return (
    <>
      <SectionTitle>Reminders</SectionTitle>
      <Card className="divide-y divide-line p-0">
        {rows.map((r) => {
          const v = get(r.key);
          return (
            <div key={r.key} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{r.label}</div>
                <div className="truncate text-xs text-tx2">{r.hint}</div>
              </div>
              {/* readable label; the real time input sits invisibly on top and opens the native picker */}
              <label
                className={clsx(
                  "relative shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-medium tabular-nums transition",
                  v.on ? "bg-acc/15 text-acc" : "bg-surf2 text-tx2",
                )}
              >
                {clock(v.time)}
                <input
                  type="time"
                  value={v.time}
                  onChange={(e) => e.target.value && void update(put(r.key, { ...v, time: e.target.value }), false)}
                  className="absolute inset-0 h-full w-full opacity-0"
                  aria-label={`${r.label} reminder time`}
                />
              </label>
              <Switch on={v.on} label={`${r.label} reminder`} onChange={(on) => void update(put(r.key, { ...v, on }), on)} />
            </div>
          );
        })}
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="font-medium">Workout in progress</div>
            <div className="text-xs text-tx2">Shown while you're away mid-workout</div>
          </div>
          <Switch on={reminders.workout !== false} label="Workout in progress notification" onChange={(on) => void update({ ...reminders, workout: on }, on)} />
        </div>
      </Card>
    </>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={clsx("relative h-7 w-12 shrink-0 rounded-full transition", on ? "bg-good" : "bg-surf3")}
    >
      <span className={clsx("absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

function clock(time: string) {
  const [h, m] = time.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Sync with Claude: upload each day to a private GitHub repo that Claude can read. */
function SyncSection() {
  const sync = useSync();
  const showToast = useUi((s) => s.showToast);
  const [editing, setEditing] = useState(false);
  const [repo, setRepo] = useState(sync.repo);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await checkRepo(repo, token);
      useSync.getState().configure(repo, token);
      setEditing(false);
      setToken("");
      await syncNow();
      const err = useSync.getState().lastError;
      showToast(err ? `Connected, but sync failed: ${err}` : "Connected. Your log is synced");
    } catch (e) {
      setError(e instanceof TypeError ? "No internet connection." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function now() {
    setBusy(true);
    await syncNow();
    setBusy(false);
    const err = useSync.getState().lastError;
    showToast(err ? `Sync failed: ${err}` : "Synced");
  }

  return (
    <>
      <SectionTitle>Sync with Claude</SectionTitle>
      <Card>
        {sync.enabled && !editing ? (
          <>
            <div className="flex items-center gap-3">
              <CloudUpload size={20} className="text-acc" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{sync.repo}</div>
                <div className={clsx("text-xs", sync.lastError ? "text-bad" : "text-tx2")}>
                  {sync.lastError ?? `Last synced ${ago(sync.lastSyncAt)}`}
                </div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button onClick={() => void now()} disabled={busy}>
                <RefreshCw size={16} className={busy ? "animate-spin" : undefined} /> Sync now
              </Button>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Change
              </Button>
            </div>
            <button onClick={() => useSync.getState().disable()} className="mt-3 w-full text-center text-xs font-semibold text-tx3">
              Turn off sync
            </button>
          </>
        ) : (
          <>
            <div className="text-sm text-tx2">
              Pulse uploads your meals, meal photos and workouts to your own <b>private</b> GitHub repo, so Claude can review them without you
              sending anything. It syncs when you leave the app.
            </div>
            <input className={clsx(inputCls, "mt-3")} placeholder="owner/repo, e.g. yourname/pulse-data" value={repo} onChange={(e) => setRepo(e.target.value)} autoCapitalize="off" autoCorrect="off" aria-label="Data repo" />
            <input
              className={clsx(inputCls, "mt-2")}
              type="password"
              placeholder="GitHub token (github_pat_…)"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              aria-label="GitHub token"
            />
            <div className="mt-2 text-xs text-tx3">
              Make the token at github.com → Settings → Developer settings → Fine-grained tokens. Repository access: only the data repo. Permissions:
              Contents, Read and write. The token stays on this phone.
            </div>
            {error && <div className="mt-2 text-sm text-bad">{error}</div>}
            <div className="mt-3 flex gap-2">
              {editing && (
                <Button variant="secondary" className="flex-1" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
              <Button className="flex-1" disabled={busy || !repo.trim() || !token.trim()} onClick={() => void connect()}>
                {busy ? "Checking…" : "Connect"}
              </Button>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
