import { readFileSync } from "node:fs";
import {
  asset,
  catalog,
  controllerNames,
  vendor,
  kitURL,
  modulesURL,
} from "../src/features/modules";
import { parts } from "../src/features/parts";
import { describe, it, expect } from "vitest";
import {
  layout,
  modelFor,
  terminal,
  pitch,
  controller,
  routable,
} from "../src/features/benchLayout";
import { samplePins } from "../src/features/esp32";

describe("IoT workbench", () => {
  it.each([
    ["button", "led"],
    ["distance", "led", "buzzer"],
    ["light", "led"],
  ])("fits %s lesson on a single breadboard", (...kinds: string[]) => {
    const { slots, extra } = layout(kinds.map((kind) => ({ kind, id: kind })));
    expect(extra).toEqual([]);
    const pins = samplePins(kinds.slice(0, 1), kinds.slice(1));
    for (const slot of slots) {
      const [x, , z] = terminal(slot);
      expect(Math.abs(x)).toBeLessThanOrEqual(31 * pitch);
      expect(x / pitch).toBeCloseTo(Math.round(x / pitch));
      expect(Math.abs(z / pitch) % 1).toBeCloseTo(0.5);
      expect(routable.map((p) => p.gpio)).toContain(pins[slot.id]);
    }
  });
  it("aligns both socket rows with ESP32", () => {
    expect(controller[0] / pitch).toBeCloseTo(-19);
    for (const side of [-1, 1])
      expect(Math.abs((controller[2] + side * 12.7) / pitch) % 1).toBeCloseTo(
        0.5,
      );
  });
  it("puts overflow on extra rows and only omits unknown devices", () => {
    const ids = ["motor", "distance", "rear", "led", "unknown"];
    const { slots, extra } = layout(ids.map((id) => ({ id, kind: id })));
    expect(extra).toEqual(["unknown"]);
    expect(slots.filter((s) => s.outside).map((s) => s.id)).toEqual(["rear"]);
    expect(modelFor("green")).toBe("led");
    expect(modelFor("toString")).toBeUndefined();
  });
});

describe("Local GLB catalogue", () => {
  it("covers every part and all source assets, with no external buffers", () => {
    expect(catalog.length).toBe(47);
    for (const item of catalog)
      expect(
        readFileSync("public/models/thumbs/" + item + ".png").length,
        item,
      ).toBeGreaterThan(500);
    expect(new Set(catalog).size).toBe(catalog.length);
    expect(vendor.length).toBe(20);
    for (const key of Object.keys(parts)) {
      if (!controllerNames.includes(key))
        expect(modelFor(key), key).toBeDefined();
    }
    const sources = JSON.parse(
      readFileSync("public/models/adafruit/sources.json", "utf8"),
    ) as { kind: string }[];
    expect(
      sources
        .filter((s) => s.kind !== "LICENSE")
        .map((s) => s.kind)
        .sort(),
    ).toEqual([...vendor].sort());
    for (const [key, file] of [
      ...catalog.map((k) => [k, asset(k)]),
      ...vendor.map((k) => [k, asset(k, true)]),
    ]) {
      const bytes = readFileSync("public" + file);
      expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
      expect(bytes.readUInt32LE(4)).toBe(2);
      expect(bytes.readUInt32LE(8)).toBe(bytes.length);
      const parsed = JSON.parse(
        bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
      );
      expect(parsed.meshes.length, key).toBeGreaterThan(0);
      for (const b of [...parsed.buffers, ...(parsed.images ?? [])])
        expect(b.uri).toBeUndefined();
      if (file === kitURL || file === modulesURL)
        expect(
          parsed.nodes.map((n: { name: string }) => n.name),
          key,
        ).toContain(key);
    }
  });
  it("keeps each signal visible in the largest teaching layouts", () => {
    for (const names of [
      "soil light temp pump fan led",
      "distance rear servo lcd",
      "temp humidity lcd fan oled",
      "clock red green yellow",
    ]) {
      const parts = names.split(" ").map((id) => ({ id, kind: id }));
      const { slots, extra } = layout(parts);
      expect(extra).toEqual([]);
      expect(slots.length).toBe(parts.length);
      expect(new Set(slots.map((s) => [s.x, s.z].join())).size).toBe(
        slots.length,
      );
      expect(slots.flatMap(terminal).every(Number.isFinite)).toBe(true);
    }
  });
});
