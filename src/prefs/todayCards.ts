// The tiles on Home: which are on and their order. The stored keys are from the
// first version, so saved settings still load. Pure.
import type { PrefKey } from "./prefs.ts";

export const CARD_KEYS = ["activity", "streak", "hrv", "rhr", "steps", "readiness", "sleep", "charge", "stress"] as const;
export type CardKey = (typeof CARD_KEYS)[number];
export interface CardSetting { key: CardKey; on: boolean }

// The rings already show these three, so their tiles start off.
const OPTIONAL: readonly CardKey[] = ["sleep", "charge", "stress"];
export const DEFAULT_CARDS: CardSetting[] = CARD_KEYS.map((key) => ({ key, on: !OPTIONAL.includes(key) }));

// The default before the tiles. A saved list that is still exactly this was never really chosen,
// so it becomes the new default, once: every list saved from now on carries LAYOUT and is kept as it is.
const OLD_DEFAULT: CardSetting[] = (["activity", "streak", "sleep", "charge", "hrv", "steps", "rhr", "stress", "readiness"] as const)
  .map((key) => ({ key, on: !["streak", "rhr", "stress", "readiness"].includes(key) }));
export const LAYOUT = { layout: 2 }; // not a card, so merging drops it

const isOldDefault = (stored: readonly unknown[]): boolean => stored.length === OLD_DEFAULT.length
  && OLD_DEFAULT.every((c, i) => { const s = (stored[i] ?? {}) as Partial<CardSetting>; return s.key === c.key && s.on === c.on; });

const isCardKey = (x: unknown): x is CardKey => (CARD_KEYS as readonly unknown[]).includes(x);

// What was stored may come from another version of the app: unknown keys are dropped, the first of a
// duplicate wins, and a key it does not have is added at the end, switched off.
export function mergeCards(stored: readonly unknown[]): CardSetting[] {
  if (isOldDefault(stored)) return DEFAULT_CARDS;
  const out = new Map<CardKey, boolean>();
  for (const item of stored) {
    const { key, on } = (item ?? {}) as { key?: unknown; on?: unknown };
    if (isCardKey(key) && !out.has(key)) out.set(key, on === true);
  }
  for (const key of CARD_KEYS) if (!out.has(key)) out.set(key, false);
  return [...out].map(([key, on]) => ({ key, on }));
}

export const TODAY_CARDS_PREF: PrefKey<unknown[]> = { name: "todayCards", fallback: DEFAULT_CARDS, is: (v): v is unknown[] => Array.isArray(v) };

export const toggleCard = (cards: CardSetting[], key: CardKey, on: boolean): CardSetting[] => cards.map((c) => (c.key === key ? { key, on } : c));

// One place up (-1) or down (1); unchanged at either end.
export function moveCard(cards: CardSetting[], key: CardKey, by: -1 | 1): CardSetting[] {
  const from = cards.findIndex((c) => c.key === key);
  const to = from + by;
  if (from < 0 || to < 0 || to >= cards.length) return cards;
  const next = [...cards];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
