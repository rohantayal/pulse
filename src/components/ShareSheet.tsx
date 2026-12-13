import { useState, type ReactNode } from "react";
import { Share } from "@capacitor/share";
import { CalendarDays, CalendarRange, Image as ImageIcon } from "lucide-react";
import { useApp } from "../store/app";
import { useUi } from "../store/ui";
import { addDays } from "../lib/date";
import { isNative } from "../lib/platform";
import { loadPhoto, photoShareUri } from "../lib/photos";
import { dayReport, reportText, type ReportInput } from "../lib/report";
import { Button, Sheet } from "./ui";
import { cn as clsx } from "../lib/cn";

const MAX_PHOTOS = 10;

/** Share a day or the last week as text (+ meal photos) to the Claude app, WhatsApp, anywhere. */
export function ShareSheet({ open, date, onClose }: { open: boolean; date: string; onClose: () => void }) {
  const [span, setSpan] = useState<1 | 7>(1);
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const showToast = useUi((s) => s.showToast);

  async function go() {
    setBusy(true);
    try {
      const s = useApp.getState();
      const input: ReportInput = s;
      const dates = Array.from({ length: span }, (_, i) => addDays(date, i - span + 1));
      const days = dates.map((d) => dayReport(input, d));
      const intro =
        span === 1
          ? "My Pulse log for the day. Please review what I ate and trained and tell me what to change."
          : "My Pulse log for the last 7 days. Please review my eating and training and tell me what to change.";
      const text = `${intro}\n\n${reportText(days)}`;
      const photos = withPhotos ? days.flatMap((d) => d.meals.flatMap((m) => m.photos.map((p) => ({ ...p, date: d.date, meal: m.meal })))).slice(-MAX_PHOTOS) : [];

      if (isNative) {
        const files: string[] = [];
        for (const p of photos) {
          const uri = await photoShareUri(p.id, `${p.date}-${p.meal.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${p.takenAt.replace(":", "")}.jpg`);
          if (uri) files.push(uri);
        }
        await Share.share({ title: "My Pulse log", text, ...(files.length ? { files } : {}), dialogTitle: "Share with Claude" });
        onClose();
        return;
      }
      const files: File[] = [];
      for (const p of photos) {
        const b64 = await loadPhoto(p.id);
        if (!b64) continue;
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        files.push(new File([bin], `${p.date}-${p.id}.jpg`, { type: "image/jpeg" }));
      }
      if (navigator.share && (!files.length || navigator.canShare?.({ files }))) {
        await navigator.share({ title: "My Pulse log", text, ...(files.length ? { files } : {}) });
      } else {
        await navigator.clipboard.writeText(text);
        showToast("Copied. Paste it into Claude");
      }
      onClose();
    } catch {
      /* share cancelled */
    } finally {
      setBusy(false);
    }
  }

  const Choice = ({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: ReactNode; label: string }) => (
    <button
      onClick={onClick}
      className={clsx("flex flex-col items-center gap-1.5 rounded-2xl border p-4 text-sm font-semibold", on ? "border-acc bg-acc/10 text-acc" : "border-line bg-surf2 text-tx2")}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <Sheet open={open} onClose={onClose} title="Share with Claude">
      <p className="mb-3 text-sm text-tx2">Sends your meals, photos and workouts as a message. Pick Claude in the share list and send it.</p>
      <div className="grid grid-cols-2 gap-2">
        <Choice on={span === 1} onClick={() => setSpan(1)} icon={<CalendarDays size={22} />} label="This day" />
        <Choice on={span === 7} onClick={() => setSpan(7)} icon={<CalendarRange size={22} />} label="Last 7 days" />
      </div>
      <button onClick={() => setWithPhotos(!withPhotos)} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-surf2 px-4 py-3 text-left">
        <ImageIcon size={18} className="text-tx2" />
        <span className="flex-1 font-medium">Include meal photos</span>
        <span className={clsx("relative h-6 w-10 rounded-full transition", withPhotos ? "bg-acc" : "bg-surf3")}>
          <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", withPhotos ? "left-[18px]" : "left-0.5")} />
        </span>
      </button>
      <Button className="mt-4 w-full" disabled={busy} onClick={() => void go()}>
        {busy ? "Preparing…" : "Share"}
      </Button>
    </Sheet>
  );
}
