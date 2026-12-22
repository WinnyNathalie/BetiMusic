import { describe, expect, it } from "vitest";
import { completeLength, evictionPlan, type Entry } from "@/lib/mediaPolicy";

function item(id: string, accessed: number, kind: Entry["kind"] = "temporary"): Entry {
  return { key: id, trackId: id, size: 8, version: "v1", kind,
    cachedAt: 0, accessed, mime: "audio/mpeg", complete: true };
}

describe("FR-25 response validation", () => {
  it.each([
    [200, "8", "", 8], [206, "8", "bytes 0-7/8", 8],
    [206, "4", "bytes 4-7/8", 0], [206, "4", "bytes 0-3/8", 0],
    [206, "8", "bytes 0-7/*", 0], [206, "7", "bytes 0-7/8", 0],
    [200, "7", "", 0], [200, "8", "bytes 0-7/8", 0],
    [401, "8", "", 0], [416, "8", "bytes */8", 0],
  ] as const)("validates %s length %s range %s", (status, length, range, expected) => {
    const h = new Headers({"content-length": length});
    if (range) h.set("content-range", range);
    expect(completeLength(status, h, 8)).toBe(expected);
  });
});

describe("FR-25 storage", () => {
  const rows = [item("hot", 10), item("old", 2), item("playing", 1),
    item("saved", 0, "permanent"), item("art", 1, "cover")];
  it("accounts for pending writes and protects permanent and active audio", () => {
    const plan = evictionPlan(rows, "temporary", 24 - 9, new Set(["playing"]));
    expect(plan.remove.map(e => e.key)).toEqual(["old", "hot"]);
    expect(plan.fits).toBe(true);
  });
  it("declines writes if only protected audio remains", () => {
    expect(evictionPlan(rows, "temporary", 7, new Set(["playing"])).fits).toBe(false);
  });
  it("separates artwork storage", () => {
    expect(evictionPlan(rows, "cover", 0, new Set()).remove).toEqual([rows[4]]);
  });
});
