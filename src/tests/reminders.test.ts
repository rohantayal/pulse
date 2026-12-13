import { describe, expect, it } from "vitest";
import type { Reminders } from "../types";
import { planReminders } from "../lib/reminders";
import { addDays, todayKey } from "../lib/date";

const off = { on: false, time: "10:00" };
const base: Reminders = { meals: { breakfast: off, lunch: off, dinner: off } };
const input = (reminders: Reminders, extra: Partial<Parameters<typeof planReminders>[0]> = {}) => ({
  reminders,
  foodLog: [],
  ...extra,
});
const morning = () => {
  const d = new Date();
  d.setHours(6, 0, 0, 0);
  return d;
};

describe("planReminders", () => {
  it("plans a week of meal reminders with stable ids", () => {
    const r = { ...base, meals: { ...base.meals, lunch: { on: true, time: "13:00" } } };
    const plan = planReminders(input(r), morning());
    expect(plan).toHaveLength(7);
    expect(plan[0].id).toBe(5001);
    expect(plan[0].at.getHours()).toBe(13);
    expect(plan[6].extra.date).toBe(addDays(todayKey(), 6));
  });

  it("skips today's reminder once that meal is logged", () => {
    const r = { ...base, meals: { ...base.meals, lunch: { on: true, time: "13:00" } } };
    const plan = planReminders(input(r, { foodLog: [{ date: todayKey(), meal: "lunch" }] }), morning());
    expect(plan).toHaveLength(6);
    expect(plan[0].extra.date).toBe(addDays(todayKey(), 1));
  });

});
