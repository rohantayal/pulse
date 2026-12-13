import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Image as ImageIcon, Trash2 } from "lucide-react";
import { useApp } from "../store/app";
import { useUi } from "../store/ui";
import type { Meal, MealPhoto } from "../types";
import { compressImage, deletePhotoFile, savePhoto, usePhoto } from "../lib/photos";
import { uid } from "../lib/id";
import { Button, Confirm, Sheet, inputCls } from "./ui";

/** Small square thumbnail; tap to open. */
function Thumb({ photo, onOpen }: { photo: MealPhoto; onOpen: () => void }) {
  const src = usePhoto(photo.id);
  return (
    <button onClick={onOpen} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-surf2 active:opacity-80" aria-label="Open meal photo">
      {src && <img src={src} alt={photo.note || "Meal photo"} className="h-full w-full object-cover" />}
    </button>
  );
}

/** Row of a meal's photos. Renders nothing when there are none. */
export function PhotoStrip({ photos }: { photos: MealPhoto[] }) {
  const [open, setOpen] = useState<MealPhoto | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <div className="flex gap-2 overflow-x-auto border-b border-line px-4 py-3 no-scrollbar">
        {photos.map((p) => (
          <Thumb key={p.id} photo={p} onOpen={() => setOpen(p)} />
        ))}
      </div>
      {/* portal: the day view is transformed while swiping, which would trap a fixed sheet inside it */}
      {open && createPortal(<PhotoViewer photo={open} onClose={() => setOpen(null)} />, document.body)}
    </>
  );
}

function PhotoViewer({ photo, onClose }: { photo: MealPhoto; onClose: () => void }) {
  const src = usePhoto(photo.id);
  const [note, setNote] = useState(photo.note ?? "");
  const [confirm, setConfirm] = useState(false);
  const meals = useApp((s) => s.meals);
  const label = meals.find((m) => m.id === photo.meal)?.label ?? "Meal";
  const close = () => {
    if (note.trim() !== (photo.note ?? "")) useApp.getState().updateMealPhoto(photo.id, { note: note.trim() || undefined });
    onClose();
  };
  return (
    <Sheet open onClose={close} title={`${label} photo`}>
      {src ? <img src={src} alt={note || "Meal photo"} className="w-full rounded-2xl" /> : <div className="aspect-square w-full rounded-2xl bg-surf2" />}
      <input
        className={`${inputCls} mt-3`}
        placeholder="What's in it? e.g. 2 roti, dal, sabzi (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-label="Photo note"
      />
      <div className="mt-3 flex gap-2">
        <Button variant="danger" className="flex-1" onClick={() => setConfirm(true)}>
          <Trash2 size={16} /> Delete
        </Button>
        <Button className="flex-1" onClick={close}>
          Done
        </Button>
      </div>
      <Confirm
        open={confirm}
        title="Delete this photo?"
        message="It's removed from your diary and your phone."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          useApp.getState().removeMealPhoto(photo.id);
          void deletePhotoFile(photo.id);
          onClose();
        }}
      />
    </Sheet>
  );
}

/** "Photo" button for a meal: take a picture or pick one from the gallery. */
export function AddPhotoButton({ date, meal, className }: { date: string; meal: Meal; className?: string }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [choose, setChoose] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onFiles(files: FileList | null) {
    setChoose(false);
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const id = uid();
        await savePhoto(id, await compressImage(f));
        useApp.getState().addMealPhoto({ id, date, meal, takenAt: Date.now() });
      }
      useUi.getState().showToast(files.length > 1 ? `${files.length} photos added` : "Photo added");
    } catch (e) {
      useUi.getState().showToast(e instanceof Error ? e.message : "Couldn't add that photo");
    } finally {
      setBusy(false);
      if (camera.current) camera.current.value = "";
      if (gallery.current) gallery.current.value = "";
    }
  }

  return (
    <>
      <button
        onClick={() => setChoose(true)}
        disabled={busy}
        className={className ?? "flex items-center gap-1.5 px-4 py-3 text-sm font-semibold text-acc active:bg-surf2 disabled:opacity-50"}
      >
        <Camera size={16} /> {busy ? "Saving…" : "Photo"}
      </button>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onFiles(e.target.files)} />
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
      {createPortal(
      <Sheet open={choose} onClose={() => setChoose(false)} title="Add a meal photo">
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="h-20 flex-col" onClick={() => camera.current?.click()}>
            <Camera size={22} /> Take photo
          </Button>
          <Button variant="secondary" className="h-20 flex-col" onClick={() => gallery.current?.click()}>
            <ImageIcon size={22} /> From gallery
          </Button>
        </div>
        <p className="mt-3 text-xs text-tx3">A photo alone counts as logging the meal. Adding the foods too keeps your calories and protein accurate.</p>
      </Sheet>,
        document.body,
      )}
    </>
  );
}
