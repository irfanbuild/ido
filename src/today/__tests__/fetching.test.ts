// The rows of "Fetching your data": one for the days, one for the workouts, in plain words, and the quiet loading tile.
import { Network, NotSignedIn } from "../../garmin/auth/index.ts";
import type { FirstSync } from "../../session/session.ts";
import { fetchingRows, loadingTile, shortReason } from "../fetching.ts";

const base: FirstSync = { done: 0, total: 9, workouts: null, cards: [] };
const states = (p: FirstSync, error?: unknown) => Object.fromEntries(fetchingRows(p, error).map((r) => [r.key, r.state]));
const details = (p: FirstSync, error?: unknown) => Object.fromEntries(fetchingRows(p, error).map((r) => [r.key, r.detail]));

it("has two rows, the days and the workouts, named the way a person would say them", () => {
  expect(fetchingRows(base).map((r) => r.label)).toEqual(["Sleep, heart, stress and steps", "Workouts"]);
});

it("starts with the workout list loading and the days waiting behind it", () => {
  expect(states(base)).toEqual({ days: "waiting", workouts: "loading" });
});

it("finishes the workout list first, then the days load and count up", () => {
  const listed: FirstSync = { ...base, workouts: 4 };
  expect(states(listed)).toEqual({ days: "loading", workouts: "done" });
  expect(details(listed)).toMatchObject({ workouts: "4 workouts", days: "0 of 9 days" });
  expect(details({ ...listed, done: 3 }).days).toBe("3 of 9 days");
});

it("says one workout, and none found, in words", () => {
  expect(details({ ...base, workouts: 1 }).workouts).toBe("1 workout");
  expect(details({ ...base, workouts: 0 }).workouts).toBe("None found");
});

it("takes a first day in as the list being in, even when no count came", () => {
  expect(states({ ...base, done: 1 })).toEqual({ days: "loading", workouts: "done" });
});

it("ticks the days when the last one is in", () => {
  expect(states({ done: 9, total: 9, workouts: 2, cards: [] })).toEqual({ days: "done", workouts: "done" });
  expect(details({ done: 9, total: 9, workouts: 2, cards: [] }).days).toBe("9 of 9 days");
});

it("turns what is not done into a failure with one short reason, and keeps what is", () => {
  const stopped: FirstSync = { done: 4, total: 9, workouts: 3, cards: [], failed: true };
  expect(states(stopped, new Network())).toEqual({ days: "failed", workouts: "done" });
  expect(details(stopped, new Network()).days).toBe("No connection");
  // Stopped before Garmin sent the list: even that fails.
  expect(states({ ...base, failed: true }, new NotSignedIn())).toEqual({ days: "failed", workouts: "failed" });
  expect(details({ ...base, failed: true }, new NotSignedIn()).workouts).toBe("Signed out");
});

it("a pass that stopped with every day in still shows done, not failed", () => {
  expect(states({ done: 9, total: 9, workouts: 1, cards: [], failed: true }, new Network())).toEqual({ days: "done", workouts: "done" });
});

it("words a reason without repeating the error's own text", () => {
  const rate = Object.assign(new Error("429 from https://example.test/?token=secret"), { name: "RateLimited" });
  expect(shortReason(rate)).toBe("Garmin is limiting requests");
  expect(shortReason(new Error("boom with a secret"))).toBe("Garmin did not answer");
  expect(shortReason(undefined)).toBe("Garmin did not answer");
});

it("a tile still loading names itself and says Loading, never no data", () => {
  const tile = loadingTile("hrv");
  expect(tile).toMatchObject({ key: "hrv", title: "HRV status", words: "Loading…", value: "", target: null, spoken: "HRV status. Loading" });
  expect(JSON.stringify(tile)).not.toMatch(/no data/i);
});
