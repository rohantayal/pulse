import { describe, expect, it } from "vitest";
import { dayReport, datesWithData, reportText, type ReportInput } from "../lib/report";
import { DEFAULT_MEALS } from "../types";

const at = (h: number, m = 0) => new Date(2026, 11, 13, h, m).getTime();
const input: ReportInput = {
  meals: DEFAULT_MEALS,
  nutritionGoals: { calories: 1980, protein: 140, carbs: 248, fat: 50 },
  customExercises: [],
  weights: [{ date: "2026-12-13", kg: 75.2 }],
  foodLog: [
    {
      id: "f1", date: "2026-12-13", meal: "breakfast", foodId: "x", name: "Boiled egg", serving: "1 egg", servings: 3,
      per: { calories: 78, protein: 6.3, carbs: 0.6, fat: 5.3 }, createdAt: at(9, 5),
    },
  ],
  mealPhotos: [
    { id: "p1", date: "2026-12-13", meal: "lunch", takenAt: at(14, 10), note: "rice, dal, paneer" },
    { id: "p2", date: "2026-12-12", meal: "dinner", takenAt: at(21) },
  ],
  workouts: [
    {
      id: "w1", name: "Push A", date: "2026-12-13", startedAt: at(7), endedAt: at(8, 5), caloriesBurned: 300,
      exercises: [
        {
          id: "we", exerciseId: "pre:bench-press-bb",
          sets: [
            { id: "s0", kg: 20, reps: 10, done: true, warmup: true },
            { id: "s1", kg: 60, reps: 8, done: true },
            { id: "s2", kg: 60, reps: null, done: false },
          ],
        },
      ],
    },
  ],
};

describe("dayReport", () => {
  it("lists foods, photos (as their own meal) and done sets", () => {
    const d = dayReport(input, "2026-12-13");
    expect(d.eaten.calories).toBe(234);
    expect(d.weightKg).toBe(75.2);
    expect(d.meals.map((m) => m.meal)).toEqual(["Breakfast", "Lunch"]);
    expect(d.meals[1].photos[0]).toMatchObject({ file: "photos/2026-12-13/p1.jpg", takenAt: "14:10", note: "rice, dal, paneer" });
    expect(d.workouts[0]).toMatchObject({ name: "Push A", minutes: 65 });
    expect(d.workouts[0].exercises[0].sets).toEqual(["warm-up 20 kg × 10", "60 kg × 8"]);
  });

  it("renders readable text and finds every date with data", () => {
    const text = reportText([dayReport(input, "2026-12-13")]);
    expect(text).toMatch(/Boiled egg, 3 .*234 kcal/);
    expect(text).toMatch(/📷 photo 14:10: rice, dal, paneer/);
    expect(datesWithData(input)).toEqual(["2026-12-12", "2026-12-13"]);
  });
});
