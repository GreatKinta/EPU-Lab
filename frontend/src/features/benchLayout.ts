import { boardPins, supportsSignal } from "./esp32";
import { vendor, local } from "./modules";

export const pitch = 2.54;
export const controller: [number, number, number] = [
  -19 * pitch,
  6.2,
  pitch / 2,
];
export type Point = [number, number, number];
export type Signal = {
  id: string;
  kind: string;
  label: string;
  input: boolean;
  value: number;
};
const widths = { button: 6, led: 9, light: 9, distance: 19, buzzer: 7 };
export type Model = keyof typeof widths | "module";
export function modelFor(kind: string): Model | undefined {
  switch (kind) {
    case "button":
    case "reset":
      return "button";
    case "led":
    case "red":
    case "yellow":
    case "green":
      return "led";
    case "buzzer":
      return "buzzer";
    case "distance":
    case "rear":
      return "distance";
    case "light":
      return "light";
    default:
      if (kind === "humidity" || vendor.includes(kind) || local.includes(kind))
        return "module";
  }
}
export type Placement = {
  id: string;
  model: Model;
  x: number;
  z: number;
  outside?: boolean;
};
// One grid for all views. A slot includes space for leads and the LED resistor.
export function layout(parts: Pick<Signal, "kind" | "id">[]) {
  const slots: Placement[] = [];
  const extra: string[] = [];
  const external: Placement[] = [];
  let column = -7;
  for (const part of parts) {
    const model = modelFor(part.kind);
    if (!model) {
      extra.push(part.id);
      continue;
    }
    const width = model === "module" ? 10 : widths[model];
    if (column + width > 32) {
      external.push({ id: part.id, model, x: 0, z: 0, outside: true });
      continue;
    }
    const x =
      (column + Math.floor(width / 2) + (model === "buzzer" ? 0.5 : 0)) * pitch;
    slots.push({
      id: part.id,
      model,
      x,
      z:
        (
          {
            button: 0,
            led: 3.5,
            buzzer: 2.5,
            distance: -2.5,
            module: 0,
            light: 0,
          } as const
        )[model] * pitch,
    });
    column += width;
  }
  // Spread out smaller projects so a short circuit remains easy to pick.
  const slack = 32 - column;
  slots.forEach((s, i) => {
    s.x += Math.floor((slack * (i + 0.5)) / slots.length) * pitch;
    if (s.model === "light" || s.model === "distance") s.x += pitch / 2;
  });
  external.forEach((s, i) => {
    const count = Math.min(3, external.length - 3 * Math.floor(i / 3));
    s.x = ((i % 3) - (count - 1) / 2) * 52;
    s.z = -52 - Math.floor(i / 3) * 45;
    slots.push(s);
  });
  return { slots, extra };
}
export const routable = boardPins
  .filter((p) => p.gpio != null && supportsSignal(p.gpio))
  .sort((a, b) => a.gpio! - b.gpio!);
export function terminal(slot: Placement): Point {
  const { x, z, model } = slot;
  if (slot.outside) return [x, 0.1, z + 16];
  switch (model) {
    case "led":
      return [x - 3 * pitch, 0.08, 5.5 * pitch];
    case "button":
      return [x - pitch, 0.08, -3.5 * pitch];
    case "buzzer":
      return [x - 1.5 * pitch, 0.08, 4.5 * pitch];
    case "light":
      return [x - 1.5 * pitch, 5, 4.5 * pitch];
    case "distance":
      return [x - 0.5 * pitch, 0.1, z - 2 * pitch];
    case "module":
      return [x, 0.1, 5.5 * pitch];
  }
}
export function ledColor(kind: string) {
  return kind === "yellow"
    ? "#ffb000"
    : kind === "green"
      ? "#00d67d"
      : "#ff2821";
}
