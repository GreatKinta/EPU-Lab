import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "antd";
import OcrAssistant from "../src/features/OcrAssistant";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("previews AI Vision + Barcode output and applies 5 fields + photo only after explicit user confirmation", async () => {
  const apply = vi.fn();
  const onUseImage = vi.fn();
  const onOpenExisting = vi.fn();

  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            engine: "Gemini Vision + OpenCV Barcode/QR",
            mode_used: "vision",
            raw_text: "QR_CODE: UNO-R3\nARDUINO UNO R3",
            confidence: 0.95,
            detected_codes: [{ format: "QR_CODE", value: "UNO-R3" }],
            existing_match: {
              id: "eq-existing-1",
              code: "UNO-R3",
              name: "Arduino Uno R3",
              product_type: "Vi điều khiển",
              quantity_available: 4,
              quantity_total: 5,
              unit: "cái",
              price: "150000.00",
              description: "ATmega328P",
            },
            suggestions: {
              name: "Arduino Uno R3",
              code_candidate: "UNO-R3",
              product_type: "Vi điều khiển",
              unit: "cái",
              description: "Bo mạch vi điều khiển ATmega328P 5V",
            },
            requires_confirmation: true,
            warning: "Kiểm tra trước khi lưu",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ),
  );
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(() => "blob:device"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });

  const user = userEvent.setup();
  render(
    <App>
      <OcrAssistant
        apply={apply}
        onUseImage={onUseImage}
        onOpenExisting={onOpenExisting}
      />
    </App>,
  );

  await user.click(
    screen.getByRole("button", { name: /Quét ảnh thiết bị \/ Mã vạch/i }),
  );
  expect(
    screen.getByRole("button", { name: "Áp dụng gợi ý vào biểu mẫu" }),
  ).toBeDisabled();

  const sampleFile = new File(["img"], "arduino.png", { type: "image/png" });
  await user.upload(
    screen.getByLabelText("Ảnh thiết bị hoặc mã vạch cần quét"),
    sampleFile,
  );
  expect(await screen.findByAltText("Ảnh thiết bị cần quét")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Phân tích ảnh" }));
  const name = await screen.findByRole("textbox", { name: "Tên thiết bị" });
  expect(name).toHaveValue("Arduino Uno R3");
  expect(screen.getByText("QR_CODE: UNO-R3")).toBeInTheDocument();
  expect(
    screen.getByText(/Đã tìm thấy trong kho: Arduino Uno R3/i),
  ).toBeInTheDocument();
  expect(apply).not.toHaveBeenCalled();

  await user.clear(name);
  await user.type(name, "Arduino đã kiểm tra");
  await user.click(
    screen.getByRole("button", { name: "Áp dụng gợi ý vào biểu mẫu" }),
  );

  expect(apply).toHaveBeenCalledWith(
    {
      name: "Arduino đã kiểm tra",
      code: "UNO-R3",
      product_type: "Vi điều khiển",
      unit: "cái",
      description: "Bo mạch vi điều khiển ATmega328P 5V",
    },
    sampleFile,
  );
  expect(onUseImage).toHaveBeenCalledWith(sampleFile);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/ai/scan/equipment?mode=auto",
    expect.anything(),
  );
});
