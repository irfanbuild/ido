// The web side of the detail pane: Escape closes it and the focus goes back to what opened it.
import { act, renderHook } from "@testing-library/react-native";
import { Platform } from "react-native";
import { usePane } from "../usePane.ts";

const focus = jest.fn();
const opener = { focus };
const asked: string[] = [];
let onKey: ((e: { key: string }) => void) | null = null;
const fake = {
  getElementById: (id: string) => { asked.push(id); return opener; },
  addEventListener: (_: string, f: (e: { key: string }) => void) => { onKey = f; },
  removeEventListener: () => { onKey = null; },
};

beforeAll(() => { jest.replaceProperty(Platform, "OS", "web"); Object.assign(globalThis, { document: fake }); });
afterAll(() => { jest.restoreAllMocks(); delete (globalThis as { document?: unknown }).document; });

it("Escape closes the pane and focus returns to the opener", async () => {
  const { result } = await renderHook(() => usePane(true));
  await act(async () => { result.current.open("hrv"); });
  expect(result.current.pane).toBe("hrv");
  await act(async () => { onKey!({ key: "Enter" }); });
  expect(result.current.pane).toBe("hrv");
  await act(async () => { onKey!({ key: "Escape" }); });
  expect(result.current.pane).toBeNull();
  expect(focus).toHaveBeenCalledTimes(1);
  expect(asked).toEqual(["open-hrv"]);
  await act(async () => { result.current.open("badges", "streak"); });
  await act(async () => { result.current.close(); });
  expect(asked[1]).toBe("open-streak");
  expect(onKey).toBeNull();
});
