import { afterEach, expect, it, vi } from "vitest";
import { loadVolume, saveVolume } from "@/lib/storage";

afterEach(() => vi.unstubAllGlobals());

it.each([null, "", "  ", "bad", "-1", "1.5"])("defaults to 85%% for %j", raw => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => raw });
  expect(loadVolume()).toBe(0.85);
});

it.each([0, 0.08, 0.75, 1])("retains saved player volume %s", volume => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  saveVolume(volume);
  expect(loadVolume()).toBe(volume);
});
