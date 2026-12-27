import { App as AntdApp } from "antd";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import IotLabPage from "../src/features/IotLabPage";

vi.mock("../src/features/auth", () => ({
  useAuth: () => ({
    user: {
      id: "u1",
      full_name: "Dương Văn Long",
      email: "user@epu.vn",
      role: "student",
      student_code: "23810310437",
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
    },
  }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="loan-route">{`${loc.pathname}${loc.search}`}</div>;
}

describe("IotLabPage workbench", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("loads templates, runs simulation, displays metrics/firmware, and navigates to prefilled loan", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/iot-lab/templates")) {
        return new Response(
          JSON.stringify({
            templates: [
              {
                key: "smart_server_env",
                title: "Bài 1: Giám sát nhiệt độ phòng Server",
                category: "IoT Giám sát môi trường",
                difficulty: "Cơ bản",
                summary: "Lọc nhiễu nhiệt độ và bật cảnh báo.",
                paper_reference: "IEEE IoT Monitoring",
                controller_code: "EQ-0011",
                sensor_codes: ["EQ-0006"],
                actuator_codes: ["EQ-0026"],
                instrument_codes: [],
                signal_profile: "thermal_drift",
                signal_label: "Nhiệt độ phòng Server",
                unit: "°C",
                min_value: 20,
                max_value: 50,
                base_value: 31,
                amplitude: 8,
                trigger_mode: "above",
                default_config: {
                  algorithm: "MOVING_AVERAGE",
                  compare_algorithm: "KALMAN_1D",
                  samples: 40,
                  window_size: 5,
                  kalman_q: 0.08,
                  kalman_r: 2.5,
                  threshold: 35,
                  hysteresis: 2,
                  noise_std: 2.2,
                  spike_prob: 0.06,
                  seed: 2026,
                  language: "arduino_cpp",
                },
                kit: [],
              },
            ],
            components: [
              {
                code: "EQ-0011",
                role: "controller",
                label: "ESP32 DevKit",
                short_name: "ESP32-WROOM",
                bus: "Wi-Fi",
                default_pin: "MCU",
                voltage: "3.3V",
                equipment_id: "eq-esp32",
                equipment_code: "EQ-0011",
                equipment_name: "ESP32 DevKit",
                image_path: null,
                quantity_available: 6,
                quantity_total: 8,
                asset_value: "210000.00",
                in_inventory: true,
              },
              {
                code: "EQ-0006",
                role: "sensor",
                label: "Cảm biến nhiệt độ",
                short_name: "DHT22",
                bus: "1-Wire",
                default_pin: "GPIO4",
                equipment_id: "eq-temp",
                equipment_code: "EQ-0006",
                equipment_name: "Cảm biến nhiệt độ",
                image_path: null,
                quantity_available: 10,
                quantity_total: 10,
                asset_value: "85000.00",
                in_inventory: true,
              },
              {
                code: "EQ-0026",
                role: "actuator",
                label: "Màn hình LCD",
                short_name: "LCD 16x2",
                bus: "I2C",
                default_pin: "SDA/SCL",
                equipment_id: "eq-lcd",
                equipment_code: "EQ-0026",
                equipment_name: "Màn hình LCD",
                image_path: null,
                quantity_available: 5,
                quantity_total: 5,
                asset_value: "95000.00",
                in_inventory: true,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/iot-lab/simulate")) {
        return new Response(
          JSON.stringify({
            template_key: "smart_server_env",
            template_title: "Bài 1: Giám sát nhiệt độ phòng Server",
            signal_label: "Nhiệt độ phòng Server",
            unit: "°C",
            min_value: 20,
            max_value: 50,
            trigger_mode: "above",
            threshold: 35,
            hysteresis: 2,
            algorithm: "MOVING_AVERAGE",
            compare_algorithm: "KALMAN_1D",
            controller_code: "EQ-0011",
            equipment_codes: ["EQ-0011", "EQ-0006", "EQ-0026"],
            wiring: [
              {
                from_code: "EQ-0006",
                from_label: "Cảm biến nhiệt độ",
                to_code: "EQ-0011",
                to_label: "ESP32-WROOM",
                pin: "GPIO4",
                bus: "1-Wire",
                direction: "input",
              },
            ],
            metrics: {
              raw_rmse: 2.85,
              filtered_rmse: 1.12,
              filtered_mae: 0.9,
              max_error: 2.1,
              noise_reduction_pct: 60.7,
              snr_raw_db: 9.2,
              snr_filtered_db: 17.3,
              snr_gain_db: 8.1,
              trigger_count: 2,
              actuator_duty_pct: 37.5,
              false_triggers_raw: 7,
              false_triggers_filtered: 1,
              compare_rmse: 1.05,
              compare_snr_gain_db: 8.6,
            },
            series: [
              {
                t: 0,
                true_value: 30,
                raw_value: 31.5,
                filtered_value: 30.2,
                compare_value: 30.1,
                actuator_on: false,
                pwm_percent: 0,
                motor_angle: 60,
                lcd_line1: "VAL: 30.2 °C",
                lcd_line2: "ON DINH OK   0%",
              },
              {
                t: 1,
                true_value: 37,
                raw_value: 39.0,
                filtered_value: 36.8,
                compare_value: 36.6,
                actuator_on: true,
                pwm_percent: 65,
                motor_angle: 110,
                lcd_line1: "VAL: 36.8 °C",
                lcd_line2: "CANH BAO ON 65%",
              },
            ],
            generated_language: "arduino_cpp",
            generated_code: "// EPU IoT Lab\nvoid setup() {}\nvoid loop() {}",
            resolved_kit: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/iot-lab/experiments")) {
        return new Response(
          JSON.stringify({ items: [], total: 0, page: 1, page_size: 10 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AntdApp>
          <MemoryRouter initialEntries={["/iot-lab"]}>
            <Routes>
              <Route path="/iot-lab" element={<IotLabPage />} />
              <Route path="/loans/new" element={<LocationProbe />} />
            </Routes>
          </MemoryRouter>
        </AntdApp>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Phòng Lab IoT/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Giảm nhiễu 60.7%/i)).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalled();

    // Click 1-click borrow kit button -> navigates with multi-item equipment_ids
    fireEvent.click(screen.getByRole("button", { name: /Mượn bộ linh kiện này/i }));
    await waitFor(() =>
      expect(screen.getByTestId("loan-route").textContent).toBe(
        "/loans/new?equipment_ids=eq-esp32%2Ceq-temp%2Ceq-lcd",
      ),
    );
  });
});
