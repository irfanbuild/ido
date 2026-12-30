import { createMemoryPrefs } from "../prefs.ts";
import { CARD_KEYS, DEFAULT_CARDS, LAYOUT, mergeCards, moveCard, TODAY_CARDS_PREF, toggleCard } from "../todayCards.ts";

const onKeys = (cards: { key: string; on: boolean }[]) => cards.filter((c) => c.on).map((c) => c.key);

it("starts with the default tiles on, in order; the three the rings repeat are off", () => {
  const cards = mergeCards(createMemoryPrefs().get(TODAY_CARDS_PREF));
  expect(cards).toEqual(DEFAULT_CARDS);
  expect(cards.map((c) => c.key)).toEqual([...CARD_KEYS]);
  expect(onKeys(cards)).toEqual(["activity", "streak", "hrv", "rhr", "steps", "readiness"]);
});

it("keeps the stored order and switches", () => {
  const stored = [...DEFAULT_CARDS].reverse();
  expect(mergeCards(stored)).toEqual(stored);
});

it("drops unknown keys and broken items, removes duplicates and appends new keys switched off", () => {
  const cards = mergeCards([{ key: "hrv", on: true }, { key: "weight", on: true }, null, "sleep", { key: "sleep", on: "yes" }, { key: "hrv", on: false }]);
  expect(cards.map((c) => c.key)).toEqual(["hrv", "sleep", "activity", "streak", "rhr", "steps", "readiness", "charge", "stress"]);
  expect(onKeys(cards)).toEqual(["hrv"]);
});

it.each(["not json", "{}", "7"])("reads a stored %s as the defaults", (raw) => {
  expect(mergeCards(createMemoryPrefs(new Map([["todayCards", raw]])).get(TODAY_CARDS_PREF))).toEqual(DEFAULT_CARDS);
});

it("moves one place and stops at the ends; a switch changes one card", () => {
  expect(moveCard(DEFAULT_CARDS, "hrv", -1).map((c) => c.key).slice(0, 3)).toEqual(["activity", "hrv", "streak"]);
  expect(moveCard(DEFAULT_CARDS, "activity", -1)).toEqual(DEFAULT_CARDS);
  expect(moveCard(DEFAULT_CARDS, "stress", 1)).toEqual(DEFAULT_CARDS);
  expect(onKeys(toggleCard(DEFAULT_CARDS, "sleep", true))).toContain("sleep");
  expect(onKeys(toggleCard(DEFAULT_CARDS, "rhr", false))).not.toContain("rhr");
});

const before = (on: string[]) => ["activity", "streak", "sleep", "charge", "hrv", "steps", "rhr", "stress", "readiness"].map((key) => ({ key, on: on.includes(key) }));
const OLD_ON = ["activity", "sleep", "charge", "hrv", "steps"];

it("a saved list that is still the old default becomes the new one", () => {
  expect(mergeCards(before(OLD_ON))).toEqual(DEFAULT_CARDS);
});

it("a customised list stays: another switch, another order, or the old layout chosen again since", () => {
  const switched = before([...OLD_ON, "rhr"]);
  expect(mergeCards(switched)).toEqual(switched);
  const [first, second, ...rest] = before(OLD_ON);
  const moved = [second!, first!, ...rest];
  expect(mergeCards(moved)).toEqual(moved);
  expect(mergeCards([...before(OLD_ON), LAYOUT])).toEqual(before(OLD_ON));
});
