import { describe, expect, it } from "vitest";
import {
  boardPins,
  legacyIssue,
  samplePins,
  supportsSignal,
  topPosition,
} from "../src/features/esp32";

describe("ESP32 DevKitC V4 · 38 pin map", () => {
  it("only assigns exposed signal contacts in templates and the 2D editor", () => {
    const mapped = Object.values(
      samplePins(["a", "b", "c"], ["led", "buzzer", "fan"]),
    );
    expect(new Set(mapped).size).toBe(6);
    expect(mapped.every(supportsSignal)).toBe(true);
    for (const n of [6, 11, 20, 24, 28, 31, 34])
      expect(supportsSignal(n)).toBe(false);
    expect(supportsSignal(18)).toBe(true);
  });
  it("keeps all physical pins distinct, including common ground", () => {
    expect(new Set(boardPins.map((p) => p.id)).size).toBe(38);
    const grounds = boardPins.filter((p) => p.label === "GND");
    expect(grounds.map((p) => p.id)).toEqual(["J2_14", "J3_01", "J3_07"]);
    expect(boardPins.find((p) => p.gpio === 18)?.id).toBe("J3_09");
    for (const p of boardPins) {
      const { top, left } = topPosition(p.id);
      expect(parseFloat(top)).toBeGreaterThan(0);
      expect(parseFloat(top)).toBeLessThan(100);
      expect(parseFloat(left) < 50).toBe(p.id.startsWith("J2"));
    }
  });
  it("does not remap reserved, non-GPIO or occupied contacts into v1", () => {
    for (const p of boardPins) {
      expect(legacyIssue(p, true, true)).toBeTruthy();
      const available = p.role === "io" && p.gpio !== null && p.gpio < 32;
      expect(!legacyIssue(p, false, false)).toBe(available);
    }
  });
});
