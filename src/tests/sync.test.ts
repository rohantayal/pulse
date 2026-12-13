import { afterEach, describe, expect, it, vi } from "vitest";
import { useApp } from "../store/app";
import { syncNow, useSync, wantedFiles } from "../lib/sync";

const day = "2026-12-13";

function seed() {
  useApp.setState({
    foodLog: [
      { id: "f1", date: day, meal: "lunch", foodId: "x", name: "Dal", serving: "1 katori", servings: 1, per: { calories: 150, protein: 9, carbs: 20, fat: 3 }, createdAt: 1 },
    ],
    mealPhotos: [],
    workouts: [],
    weights: [],
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("sync", () => {
  it("lists one file per day plus the plan", () => {
    seed();
    expect([...wantedFiles(useApp.getState()).keys()]).toEqual([`days/${day}.json`, "plan.json"]);
  });

  it("uploads only what changed, and deletes days that no longer exist", async () => {
    seed();
    const calls: { method: string; url: string; body?: { sha?: string } }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ method: init.method!, url, body: init.body ? JSON.parse(init.body as string) : undefined });
        return new Response(init.method === "DELETE" ? JSON.stringify({}) : JSON.stringify({ content: { sha: "sha-" + calls.length } }), { status: 200 });
      }),
    );
    useSync.setState({ repo: "me/pulse-data", token: "t", enabled: true, files: {} });

    await syncNow();
    expect(calls.map((c) => `${c.method} ${c.url.split("/contents/")[1]}`)).toEqual([`PUT days/${day}.json`, "PUT plan.json"]);
    expect(useSync.getState().lastError).toBeUndefined();

    calls.length = 0;
    await syncNow();
    expect(calls).toHaveLength(0); // nothing changed

    useApp.setState({ foodLog: [] });
    await syncNow();
    expect(calls.map((c) => c.method)).toEqual(["DELETE"]);
    expect(calls[0].body?.sha).toBe("sha-1");
  });
});
