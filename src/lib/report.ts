import type { Exercise, FoodLogEntry, Macros, MealDef, MealPhoto, NutritionGoals, WeightEntry, Workout } from "../types";
import { amountLabel, entryMacros, sumEntries } from "./nutrition";
import { allExercises } from "../store/app";
import { longDate } from "./date";

/**
 * A day of Pulse data in a plain shape meant for a coach (or Claude) to read:
 * what was eaten per meal, meal photos, workouts set by set, and body weight.
 * Used by "Share with Claude" (as text) and by the data sync (as JSON + Markdown).
 */

export interface ReportInput {
  foodLog: FoodLogEntry[];
  mealPhotos: MealPhoto[];
  workouts: Workout[];
  weights: WeightEntry[];
  meals: MealDef[];
  nutritionGoals: NutritionGoals;
  customExercises: Exercise[];
}

const r0 = (n: number) => Math.round(n);
const macros = (m: Macros) => ({ calories: r0(m.calories), protein: r0(m.protein), carbs: r0(m.carbs), fat: r0(m.fat) });

export interface DayReport {
  date: string;
  goals: { calories: number; protein: number; carbs: number; fat: number };
  eaten: { calories: number; protein: number; carbs: number; fat: number };
  burnedInWorkouts: number;
  weightKg?: number;
  meals: {
    meal: string;
    eaten: { calories: number; protein: number; carbs: number; fat: number };
    foods: { name: string; amount: string; calories: number; protein: number; carbs: number; fat: number; loggedAt: string }[];
    photos: { id: string; file: string; takenAt: string; note?: string }[];
  }[];
  workouts: {
    name: string;
    startedAt: string;
    minutes: number;
    calories: number;
    notes?: string;
    exercises: { name: string; sets: string[] }[];
  }[];
}

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Where a photo lives in the synced data folder (and its file name when shared). */
export const photoFile = (p: MealPhoto) => `photos/${p.date}/${p.id}.jpg`;

/** Every date that has food, photos, a workout or a weigh-in, oldest first. */
export function datesWithData(input: ReportInput): string[] {
  const s = new Set<string>();
  for (const e of input.foodLog) s.add(e.date);
  for (const p of input.mealPhotos) s.add(p.date);
  for (const w of input.workouts) s.add(w.date);
  for (const w of input.weights) s.add(w.date);
  return [...s].sort();
}

export function dayReport(input: ReportInput, date: string): DayReport {
  const names = new Map(allExercises(input.customExercises).map((e) => [e.id, e.name]));
  const food = input.foodLog.filter((e) => e.date === date);
  const photos = input.mealPhotos.filter((p) => p.date === date);
  const workouts = input.workouts.filter((w) => w.date === date).sort((a, b) => a.startedAt - b.startedAt);
  const known = new Set(input.meals.map((m) => m.id));
  // meals in the user's order, plus any orphaned meal ids at the end
  const mealIds = [...input.meals.map((m) => m.id), ...new Set([...food, ...photos].map((x) => x.meal).filter((m) => !known.has(m)))];
  const label = (id: string) => input.meals.find((m) => m.id === id)?.label ?? id;

  const g = input.nutritionGoals;
  return {
    date,
    goals: macros(g),
    eaten: macros(sumEntries(food)),
    burnedInWorkouts: workouts.reduce((a, w) => a + w.caloriesBurned, 0),
    weightKg: input.weights.find((w) => w.date === date)?.kg,
    meals: mealIds
      .map((id) => {
        const entries = food.filter((e) => e.meal === id).sort((a, b) => a.createdAt - b.createdAt);
        return {
          meal: label(id),
          eaten: macros(sumEntries(entries)),
          foods: entries.map((e) => ({ name: e.name, amount: amountLabel(e), ...macros(entryMacros(e)), loggedAt: clock(e.createdAt) })),
          photos: photos
            .filter((p) => p.meal === id)
            .sort((a, b) => a.takenAt - b.takenAt)
            .map((p) => ({ id: p.id, file: photoFile(p), takenAt: clock(p.takenAt), ...(p.note ? { note: p.note } : {}) })),
        };
      })
      .filter((m) => m.foods.length || m.photos.length),
    workouts: workouts.map((w) => ({
      name: w.name,
      startedAt: clock(w.startedAt),
      minutes: Math.max(1, Math.round((w.endedAt - w.startedAt) / 60000)),
      calories: w.caloriesBurned,
      ...(w.notes ? { notes: w.notes } : {}),
      exercises: w.exercises.map((e) => ({
        name: names.get(e.exerciseId) ?? "Exercise",
        sets: e.sets
          .filter((s) => s.done)
          .map((s) => `${s.warmup ? "warm-up " : ""}${s.kg ? `${+s.kg.toFixed(2)} kg × ` : ""}${s.reps ?? 0}${s.kg ? "" : " reps"}`),
      })),
    })),
  };
}

const m4 = (m: DayReport["eaten"]) => `${m.calories} kcal · P ${m.protein} g · C ${m.carbs} g · F ${m.fat} g`;

/** Plain text, readable in a chat message or a Markdown file. */
export function reportText(days: DayReport[]): string {
  const out: string[] = [];
  for (const d of days) {
    out.push(`## ${longDate(d.date)} (${d.date})`);
    out.push(`Eaten: ${m4(d.eaten)}  (goal ${d.goals.calories} kcal, P ${d.goals.protein} g)`);
    if (d.burnedInWorkouts) out.push(`Workout burn: ~${d.burnedInWorkouts} kcal`);
    if (d.weightKg != null) out.push(`Weight: ${d.weightKg} kg`);
    for (const m of d.meals) {
      out.push("", `### ${m.meal}${m.foods.length ? ` — ${m.eaten.calories} kcal, P ${m.eaten.protein} g` : ""}`);
      for (const f of m.foods) out.push(`- ${f.name}, ${f.amount}: ${f.calories} kcal, P ${f.protein} / C ${f.carbs} / F ${f.fat} (${f.loggedAt})`);
      for (const p of m.photos) out.push(`- 📷 photo ${p.takenAt}${p.note ? `: ${p.note}` : ""}`);
    }
    for (const w of d.workouts) {
      out.push("", `### 🏋️ ${w.name} — ${w.startedAt}, ${w.minutes} min`);
      if (w.notes) out.push(`Notes: ${w.notes}`);
      for (const e of w.exercises) out.push(`- ${e.name}: ${e.sets.join(", ")}`);
    }
    if (!d.meals.length && !d.workouts.length) out.push("Nothing logged.");
    out.push("");
  }
  return out.join("\n").trim();
}
