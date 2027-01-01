import pins from "./esp32Pins.json";

export const boardPins = pins;
export type Pin = (typeof boardPins)[number];
export const modelURL = "/models/esp32-devkitc-v4.glb";
export const pinInfo: Record<string, string> = {
  power: "Nguồn",
  enable: "Kích hoạt",
  flash: "Bộ nhớ flash",
  input: "Chỉ đầu vào",
  io: "Vào / ra",
};
export function description(pin: Pin) {
  if (pin.label === "GND") return "Điểm nối đất chung của mạch.";
  if (pin.role === "power")
    return (
      "Đường nguồn " + (pin.label === "3V3" ? "3,3 V" : "5 V") + " của bo mạch."
    );
  if (pin.role === "enable")
    return "Chân cho phép hoạt động. Kéo xuống mức thấp để đặt lại chip.";
  if (pin.role === "flash")
    return "Đã dành cho bộ nhớ flash. Tránh dùng cho cảm biến và thiết bị ngoài.";
  if (pin.role === "input")
    return "Nhận tín hiệu đầu vào, không dùng để điều khiển LED.";
  if (pin.label === "RX" || pin.label === "TX")
    return "Cổng nối tiếp UART0. Có thể xung đột với giao tiếp USB.";
  if ([0, 2, 5, 12, 15].includes(pin.gpio!))
    return "Chân tham gia cấu hình khởi động. Trạng thái khi đặt lại bo có thể ảnh hưởng khởi động.";
  return "Chân tín hiệu số, có thể cấu hình làm đầu vào hoặc đầu ra.";
}

// Top render is centred 2.8 mm toward the antenna in a 32 × 56 mm viewport.
export function topPosition(id: string) {
  const row = Number(id.slice(3)) - 1;
  return {
    left: 50 + (((id.startsWith("J2") ? -1 : 1) * 12.7) / 32) * 100 + "%",
    top: ((28 + 2.8 - (9 - row) * 2.54) / 56) * 100 + "%",
  };
}

// Legacy projects use one logical line per device. Never infer VCC/GND or
// a second signal (e.g. Echo) from that mapping.
export function legacyIssue(pin: Pin, input: boolean, occupied: boolean) {
  if (pin.gpio == null || pin.role === "flash")
    return "Không phải GPIO khả dụng.";
  if (pin.gpio > 31) return "Mạch 2D cũ chỉ hỗ trợ GPIO 0–31.";
  if (!input && pin.role === "input") return "Chân chỉ nhận tín hiệu.";
  if (occupied) return "Chân đã được gán cho tín hiệu khác.";
  return "";
}

// Keep old saves readable even if their synthetic GPIO has no usable contact.
export function supportsSignal(gpio: number) {
  return boardPins.some(
    (pin) => pin.gpio === gpio && !legacyIssue(pin, false, false),
  );
}

// Prefer ordinary I/O pins over UART, strapping and reserved flash contacts.
export function samplePins(inputs: string[], outputs: string[]) {
  const preferred = [16, 22, 17, 23, 19, 21, 18, 25, 26, 27, 13, 14];
  const pins: Record<string, number> = {};
  for (const key of outputs) {
    const pin = preferred.shift();
    if (pin !== undefined) pins[key] = pin;
  }
  for (const key of inputs) {
    const pin = preferred.pop();
    if (pin !== undefined) pins[key] = pin;
  }
  return pins;
}
