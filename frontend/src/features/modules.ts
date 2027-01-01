import { parts } from "./parts";
export const vendor = [
  "servo",
  "digits",
  "touch",
  "strip",
  "bar",
  "rgb",
  "pressure",
  "relay",
  "toggle",
  "encoder",
  "stick",
  "dial",
  "sound",
  "soil",
  "motor",
  "stepper",
  "matrix",
  "oled",
  "button",
  "bread",
];
export const local = [
  "uno",
  "pico",
  "temp",
  "pir",
  "gas",
  "water",
  "reed",
  "ds",
  "gyro",
  "keypad",
  "dip",
  "lcd",
  "fan",
  "pump",
  "power",
  "and_gate",
  "or_gate",
  "not_gate",
  "xor_gate",
  "clock",
  "tone",
];
export const kitParts = [
  "led",
  "resistor",
  "distance",
  "button",
  "buzzer",
  "light",
  "bread",
];
export const kitURL = "/models/epu-iot-kit.glb";
export const modulesURL = "/models/epu-modules.glb";
export function asset(kind: string, variant = false) {
  if (kind === "board") return "/models/esp32-devkitc-v4.glb";
  if (variant || (!kitParts.includes(kind) && vendor.includes(kind)))
    return "/models/adafruit/" + kind + ".glb";
  return local.includes(kind) ? modulesURL : kitURL;
}
export const catalog = [...Object.keys(parts), "resistor", "clock"];
export const isDigital = (kind: string) =>
  ["button", "reset", "pir", "reed", "toggle", "touch", "dip"].includes(kind);
export const controllerNames = ["board", "uno", "pico"];
export const isInput = (k: string) =>
  !controllerNames.includes(k) &&
  (Object.keys(parts).slice(3, 23).includes(k) ||
    ["clock", "humidity", "rear", "reset"].includes(k) ||
    k === "power");

export function thumbKey(id: string) {
  if (["red", "green", "yellow"].includes(id)) return "led";
  if (id === "humidity") return "temp";
  if (id === "reset") return "button";
  if (id === "rear") return "distance";
  return id;
}
