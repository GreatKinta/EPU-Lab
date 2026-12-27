import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Input,
  InputNumber,
  Modal,
  Row,
  Segmented,
  Select,
  Slider,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  ApiOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  HistoryOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PrinterOutlined,
  ReloadOutlined,
  SaveOutlined,
  SwapOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, date, json, money } from "../lib/api";
import type {
  IoTComponentItem,
  IoTExperimentItem,
  IoTFilterAlgorithm,
  IoTFirmwareLanguage,
  IoTLabTemplate,
  IoTSimulationResponse,
  Page,
} from "../lib/types";
import { useAuth } from "./auth";

const ALGO_OPTIONS: { value: IoTFilterAlgorithm; label: string; hint: string }[] = [
  {
    value: "NONE",
    label: "Không lọc (Raw)",
    hint: "Tín hiệu cảm biến thô có nhiễu để làm mốc đối chứng",
  },
  {
    value: "MOVING_AVERAGE",
    label: "Trung bình trượt (Moving Average)",
    hint: "Làm mượt nhiễu Gaussian ổn định, dễ cài đặt trên MCU",
  },
  {
    value: "MEDIAN",
    label: "Lọc trung vị (Median Filter)",
    hint: "Triệt hiệu quả xung gai đột biến (rất mạnh với siêu âm HC-SR04)",
  },
  {
    value: "KALMAN_1D",
    label: "Bộ lọc Kalman 1 chiều (Kalman 1D)",
    hint: "Ước lượng trạng thái tối ưu theo tham số nhiễu quá trình Q & đo R",
  },
];

const ALGO_LABEL: Record<IoTFilterAlgorithm, string> = {
  NONE: "Raw (Không lọc)",
  MOVING_AVERAGE: "Moving Average",
  MEDIAN: "Median Filter",
  KALMAN_1D: "Kalman 1D",
};

interface TemplatesPayload {
  templates: IoTLabTemplate[];
  components: IoTComponentItem[];
}

function OscilloscopeChart({
  sim,
  cursorIndex,
  onSelectIndex,
}: {
  sim: IoTSimulationResponse;
  cursorIndex: number;
  onSelectIndex: (idx: number) => void;
}) {
  const width = 760;
  const height = 270;
  const padL = 52;
  const padR = 18;
  const padT = 20;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const n = Math.max(2, sim.series.length);
  const minV = sim.min_value;
  const maxV = sim.max_value;
  const span = Math.max(1e-6, maxV - minV);

  const xOf = (i: number) => padL + (i / (n - 1)) * innerW;
  const yOf = (v: number) =>
    padT + innerH - ((Math.max(minV, Math.min(maxV, v)) - minV) / span) * innerH;

  const pathFor = (getter: (p: IoTSimulationResponse["series"][number]) => number | undefined) => {
    const pts: string[] = [];
    sim.series.forEach((pt, idx) => {
      const val = getter(pt);
      if (val === undefined) return;
      pts.push(`${pts.length === 0 ? "M" : "L"}${xOf(idx).toFixed(1)},${yOf(val).toFixed(1)}`);
    });
    return pts.join(" ");
  };

  const threshY = yOf(sim.threshold);
  const hystVal =
    sim.trigger_mode === "above"
      ? sim.threshold - sim.hysteresis
      : sim.threshold + sim.hysteresis;
  const hystY = yOf(hystVal);
  const bandTop = Math.min(threshY, hystY);
  const bandHeight = Math.max(1, Math.abs(threshY - hystY));
  const safeIdx = Math.min(sim.series.length - 1, Math.max(0, cursorIndex));
  const activePt = sim.series[safeIdx];
  const cursorX = xOf(safeIdx);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
    val: minV + r * span,
    y: padT + innerH * (1 - r),
  }));

  return (
    <div className="iot-scope-wrap">
      <div className="iot-scope-legend">
        <span>
          <i style={{ background: "#38bdf8" }} /> Tín hiệu chuẩn (Ground Truth)
        </span>
        <span>
          <i style={{ background: "#f59e0b" }} /> Cảm biến nhiễu (Raw)
        </span>
        <span>
          <i style={{ background: "#4ade80" }} /> Sau lọc: {ALGO_LABEL[sim.algorithm]}
        </span>
        {sim.compare_algorithm && (
          <span>
            <i style={{ background: "#f472b6" }} /> So sánh: {ALGO_LABEL[sim.compare_algorithm]}
          </span>
        )}
        <span>
          <i style={{ background: "#ef4444" }} /> Ngưỡng {sim.threshold} {sim.unit}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="iot-scope-svg"
        role="img"
        aria-label="Biểu đồ Oscilloscope mô phỏng tín hiệu cảm biến IoT"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((relX - padL) / innerW) * (n - 1));
          onSelectIndex(Math.min(n - 1, Math.max(0, idx)));
        }}
      >
        {yTicks.map((tk, i) => (
          <g key={i}>
            <line
              x1={padL}
              x2={width - padR}
              y1={tk.y}
              y2={tk.y}
              stroke="rgba(148, 212, 185, 0.14)"
              strokeDasharray="3 4"
            />
            <text x={padL - 8} y={tk.y + 4} textAnchor="end" className="iot-scope-axis">
              {tk.val.toFixed(span < 10 ? 1 : 0)}
            </text>
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
          const x = padL + r * innerW;
          const step = Math.round(r * (n - 1));
          return (
            <g key={i}>
              <line
                x1={x}
                x2={x}
                y1={padT}
                y2={height - padB}
                stroke="rgba(148, 212, 185, 0.1)"
              />
              <text x={x} y={height - 10} textAnchor="middle" className="iot-scope-axis">
                t={step}
              </text>
            </g>
          );
        })}
        {/* Hysteresis deadband */}
        <rect
          x={padL}
          y={bandTop}
          width={innerW}
          height={bandHeight}
          fill="rgba(239, 68, 68, 0.1)"
        />
        <line
          x1={padL}
          x2={width - padR}
          y1={threshY}
          y2={threshY}
          stroke="#ef4444"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        {/* Ground truth */}
        <path
          d={pathFor((p) => p.true_value)}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={1.6}
          strokeDasharray="4 3"
        />
        {/* Raw noisy */}
        <path
          d={pathFor((p) => p.raw_value)}
          fill="none"
          stroke="rgba(245, 158, 11, 0.65)"
          strokeWidth={1.5}
        />
        {/* Compare algorithm */}
        {sim.compare_algorithm && (
          <path
            d={pathFor((p) => p.compare_value)}
            fill="none"
            stroke="#f472b6"
            strokeWidth={2}
          />
        )}
        {/* Primary filtered */}
        <path
          d={pathFor((p) => p.filtered_value)}
          fill="none"
          stroke="#4ade80"
          strokeWidth={2.6}
        />
        {/* Active cursor */}
        {activePt && (
          <g>
            <line
              x1={cursorX}
              x2={cursorX}
              y1={padT}
              y2={height - padB}
              stroke="#d9e9bb"
              strokeWidth={1.3}
              strokeDasharray="3 3"
            />
            <circle cx={cursorX} cy={yOf(activePt.raw_value)} r={3.5} fill="#f59e0b" />
            <circle cx={cursorX} cy={yOf(activePt.filtered_value)} r={5} fill="#4ade80" stroke="#0d1f1a" strokeWidth={1.5} />
          </g>
        )}
      </svg>
      {activePt && (
        <div className="iot-scope-readout">
          <span>
            Mẫu <b>t = {activePt.t}</b>
          </span>
          <span>
            Chuẩn: <b style={{ color: "#38bdf8" }}>{activePt.true_value} {sim.unit}</b>
          </span>
          <span>
            Raw: <b style={{ color: "#f59e0b" }}>{activePt.raw_value} {sim.unit}</b>
          </span>
          <span>
            Sau lọc: <b style={{ color: "#4ade80" }}>{activePt.filtered_value} {sim.unit}</b>
          </span>
          <span>
            Chấp hành:{" "}
            <Tag color={activePt.actuator_on ? "red" : "green"} style={{ margin: 0 }}>
              {activePt.actuator_on ? `KÍCH HOẠT (${activePt.pwm_percent}%)` : "ỔN ĐỊNH"}
            </Tag>
          </span>
        </div>
      )}
    </div>
  );
}

function InteractiveCircuitSvg({
  controller,
  sensors,
  actuators,
  liveValue,
  unit,
  actuatorOn,
  pwmPercent,
  motorAngle,
  lcdLine1,
  lcdLine2,
}: {
  controller?: IoTComponentItem;
  sensors: IoTComponentItem[];
  actuators: IoTComponentItem[];
  liveValue: number;
  unit: string;
  actuatorOn: boolean;
  pwmPercent: number;
  motorAngle: number;
  lcdLine1: string;
  lcdLine2: string;
}) {
  const sensorList = sensors.slice(0, 3);
  const actuatorList = actuators.slice(0, 3);

  return (
    <div className="iot-circuit-board">
      <svg
        viewBox="0 0 760 250"
        className="iot-circuit-svg"
        role="img"
        aria-label="Sơ đồ đấu nối mạch IoT ảo"
      >
        <defs>
          <pattern id="pcbGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" fill="rgba(217, 233, 187, 0.16)" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="760" height="250" rx="14" fill="#102921" />
        <rect x="0" y="0" width="760" height="250" rx="14" fill="url(#pcbGrid)" />

        {/* Wires: Sensors -> MCU */}
        {sensorList.map((s, idx) => {
          const sy = 55 + idx * 70;
          const my = 90 + idx * 32;
          return (
            <g key={s.code}>
              <path
                d={`M 205 ${sy} C 245 ${sy}, 250 ${my}, 290 ${my}`}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={2.4}
              />
              <text x="247" y={(sy + my) / 2 - 5} textAnchor="middle" className="iot-pin-label">
                {s.default_pin}
              </text>
            </g>
          );
        })}

        {/* Wires: MCU -> Actuators */}
        {actuatorList.map((a, idx) => {
          const ay = 55 + idx * 70;
          const my = 90 + idx * 32;
          return (
            <g key={a.code}>
              <path
                d={`M 470 ${my} C 510 ${my}, 515 ${ay}, 555 ${ay}`}
                fill="none"
                stroke={actuatorOn ? "#f87171" : "#4ade80"}
                strokeWidth={actuatorOn ? 2.8 : 2.2}
                strokeDasharray={actuatorOn ? "6 3" : undefined}
              />
              <text x="513" y={(ay + my) / 2 - 5} textAnchor="middle" className="iot-pin-label">
                {a.default_pin}
              </text>
            </g>
          );
        })}

        {/* Left: Sensor Nodes */}
        {sensorList.map((s, idx) => {
          const y = 28 + idx * 70;
          return (
            <g key={s.code} transform={`translate(18, ${y})`}>
              <rect
                width="187"
                height="54"
                rx="10"
                fill="#173a2f"
                stroke="#38bdf8"
                strokeWidth="1.4"
              />
              <text x="12" y="21" className="iot-node-title">
                {s.label}
              </text>
              <text x="12" y="39" className="iot-node-sub">
                {s.short_name} · {idx === 0 ? `${liveValue.toFixed(1)} ${unit}` : s.bus}
              </text>
            </g>
          );
        })}

        {/* Center: MCU Board */}
        <g transform="translate(290, 48)">
          <rect
            width="180"
            height="154"
            rx="14"
            fill="#194538"
            stroke="#d9e9bb"
            strokeWidth="2"
          />
          <rect x="14" y="14" width="152" height="24" rx="6" fill="#0d231c" />
          <text x="90" y="30" textAnchor="middle" className="iot-mcu-badge">
            {controller?.short_name || "MCU"} · {controller?.voltage || "3.3V"}
          </text>
          <text x="90" y="60" textAnchor="middle" className="iot-node-title">
            {controller?.label || "Vi điều khiển"}
          </text>
          <text x="90" y="78" textAnchor="middle" className="iot-node-sub">
            Mã kho: {controller?.equipment_code || "—"}
          </text>

          {/* Status LED */}
          <circle
            cx="42"
            cy="118"
            r="11"
            fill={actuatorOn ? "#ef4444" : "#22c55e"}
            stroke="#e2f1d8"
            strokeWidth="2"
          />
          <text x="62" y="114" className="iot-node-title" fontSize="11">
            {actuatorOn ? "LED: CẢNH BÁO" : "LED: ỔN ĐỊNH"}
          </text>
          <text x="62" y="130" className="iot-node-sub">
            PWM Out: {pwmPercent}%
          </text>
        </g>

        {/* Right: Actuator Nodes + Live LCD & Stepper Gauge */}
        {actuatorList.map((a, idx) => {
          const y = 28 + idx * 70;
          const isLcd = a.code === "EQ-0026";
          const isMotor = a.code === "EQ-0023" || a.code === "EQ-0020";
          return (
            <g key={a.code} transform={`translate(555, ${y})`}>
              <rect
                width="187"
                height="54"
                rx="10"
                fill="#173a2f"
                stroke={actuatorOn ? "#f87171" : "#4ade80"}
                strokeWidth="1.4"
              />
              {isLcd ? (
                <>
                  <rect x="8" y="7" width="171" height="40" rx="5" fill="#1e4620" stroke="#78c257" />
                  <text x="16" y="23" className="iot-lcd-text">
                    {lcdLine1}
                  </text>
                  <text x="16" y="39" className="iot-lcd-text">
                    {lcdLine2}
                  </text>
                </>
              ) : isMotor ? (
                <>
                  <text x="12" y="21" className="iot-node-title">
                    {a.label}
                  </text>
                  <text x="12" y="39" className="iot-node-sub">
                    Góc: {motorAngle}° · PWM {pwmPercent}%
                  </text>
                  <g transform="translate(158, 27)">
                    <circle r="15" fill="#0d231c" stroke="#9ec5b5" strokeWidth="1.4" />
                    <line
                      x1="0"
                      y1="0"
                      x2={Math.cos(((motorAngle - 90) * Math.PI) / 180) * 12}
                      y2={Math.sin(((motorAngle - 90) * Math.PI) / 180) * 12}
                      stroke={actuatorOn ? "#f87171" : "#4ade80"}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    <circle r="2.5" fill="#d9e9bb" />
                  </g>
                </>
              ) : (
                <>
                  <text x="12" y="21" className="iot-node-title">
                    {a.label}
                  </text>
                  <text x="12" y="39" className="iot-node-sub">
                    {actuatorOn ? `Đang phát tín hiệu · ${a.bus}` : `Chế độ chờ · ${a.short_name}`}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function IotLabPage() {
  const { user } = useAuth();
  const isStaff = user?.role !== "student";
  const { message, modal } = App.useApp();
  const client = useQueryClient();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("workbench");
  const [templateKey, setTemplateKey] = useState("smart_server_env");
  const [controllerCode, setControllerCode] = useState("EQ-0011");
  const [sensorCodes, setSensorCodes] = useState<string[]>(["EQ-0006", "EQ-0030"]);
  const [actuatorCodes, setActuatorCodes] = useState<string[]>(["EQ-0026", "EQ-0023", "EQ-0022"]);
  const [instrumentCodes, setInstrumentCodes] = useState<string[]>(["EQ-0012"]);

  const [algorithm, setAlgorithm] = useState<IoTFilterAlgorithm>("MOVING_AVERAGE");
  const [compareAlgorithm, setCompareAlgorithm] = useState<IoTFilterAlgorithm | "NONE_COMPARE">(
    "KALMAN_1D",
  );
  const [samples, setSamples] = useState(80);
  const [windowSize, setWindowSize] = useState(5);
  const [kalmanQ, setKalmanQ] = useState(0.08);
  const [kalmanR, setKalmanR] = useState(2.5);
  const [threshold, setThreshold] = useState(35.0);
  const [hysteresis, setHysteresis] = useState(2.0);
  const [noiseStd, setNoiseStd] = useState(2.2);
  const [spikeProb, setSpikeProb] = useState(0.06);
  const [seed, setSeed] = useState(2026);
  const [language, setLanguage] = useState<IoTFirmwareLanguage>("arduino_cpp");

  const [simResult, setSimResult] = useState<IoTSimulationResponse | null>(null);
  const [cursorIndex, setCursorIndex] = useState(40);
  const [playing, setPlaying] = useState(false);
  const [probeOverride, setProbeOverride] = useState<number | null>(null);

  const [saveOpen, setSaveOpen] = useState(false);
  const [expTitle, setExpTitle] = useState("");
  const [expNotes, setExpNotes] = useState("");
  const [expPage, setExpPage] = useState(1);
  const [printExp, setPrintExp] = useState<IoTExperimentItem | null>(null);

  const catalog = useQuery({
    queryKey: ["iot-templates"],
    queryFn: () => api<TemplatesPayload>("/iot-lab/templates"),
  });

  const experiments = useQuery({
    queryKey: ["iot-experiments", expPage],
    queryFn: () =>
      api<Page<IoTExperimentItem>>(`/iot-lab/experiments?page=${expPage}&page_size=10`),
  });

  const currentTemplate = useMemo(
    () => catalog.data?.templates.find((t) => t.key === templateKey),
    [catalog.data, templateKey],
  );

  const compMap = useMemo(() => {
    const map = new Map<string, IoTComponentItem>();
    for (const c of catalog.data?.components || []) map.set(c.code, c);
    return map;
  }, [catalog.data]);

  const simulateMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api<IoTSimulationResponse>("/iot-lab/simulate", json("POST", payload)),
    onSuccess: (res) => {
      setSimResult(res);
      setProbeOverride(null);
      setCursorIndex(Math.floor(res.series.length * 0.55));
    },
    onError: (e) => message.error(e.message),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api<IoTExperimentItem>("/iot-lab/experiments", json("POST", payload)),
    onSuccess: (created) => {
      setSaveOpen(false);
      setExpNotes("");
      client.invalidateQueries({ queryKey: ["iot-experiments"] });
      client.invalidateQueries({ queryKey: ["summary"] });
      message.success(`Đã lưu nhật ký thí nghiệm ${created.code}`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/iot-lab/experiments/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["iot-experiments"] });
      client.invalidateQueries({ queryKey: ["summary"] });
      message.success("Đã xóa nhật ký thí nghiệm");
    },
    onError: (e) => message.error(e.message),
  });

  function buildPayload(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      template_key: templateKey,
      controller_code: controllerCode,
      sensor_codes: sensorCodes.length ? sensorCodes : currentTemplate?.sensor_codes || ["EQ-0006"],
      actuator_codes: actuatorCodes.length
        ? actuatorCodes
        : currentTemplate?.actuator_codes || ["EQ-0026"],
      instrument_codes: instrumentCodes,
      algorithm,
      compare_algorithm: compareAlgorithm === "NONE_COMPARE" ? null : compareAlgorithm,
      samples,
      window_size: windowSize,
      kalman_q: kalmanQ,
      kalman_r: kalmanR,
      threshold,
      hysteresis,
      noise_std: noiseStd,
      spike_prob: spikeProb,
      seed,
      language,
      ...overrides,
    };
  }

  function applyTemplate(tpl: IoTLabTemplate) {
    setPlaying(false);
    setTemplateKey(tpl.key);
    setControllerCode(tpl.controller_code);
    setSensorCodes(tpl.sensor_codes);
    setActuatorCodes(tpl.actuator_codes);
    setInstrumentCodes(tpl.instrument_codes);
    setAlgorithm(tpl.default_config.algorithm);
    setCompareAlgorithm(tpl.default_config.compare_algorithm || "NONE_COMPARE");
    setSamples(tpl.default_config.samples);
    setWindowSize(tpl.default_config.window_size);
    setKalmanQ(tpl.default_config.kalman_q);
    setKalmanR(tpl.default_config.kalman_r);
    setThreshold(tpl.default_config.threshold);
    setHysteresis(tpl.default_config.hysteresis);
    setNoiseStd(tpl.default_config.noise_std);
    setSpikeProb(tpl.default_config.spike_prob);
    setSeed(tpl.default_config.seed);
    setLanguage(tpl.default_config.language);
    setExpTitle(tpl.title);
    simulateMutation.mutate({
      template_key: tpl.key,
      controller_code: tpl.controller_code,
      sensor_codes: tpl.sensor_codes,
      actuator_codes: tpl.actuator_codes,
      instrument_codes: tpl.instrument_codes,
      ...tpl.default_config,
    });
  }

  // Initial load simulation once templates arrive
  useEffect(() => {
    if (catalog.data?.templates.length && !simResult && !simulateMutation.isPending) {
      applyTemplate(catalog.data.templates[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog.data]);

  // Playback animation along Oscilloscope timeline
  useEffect(() => {
    if (!playing || !simResult?.series.length) return;
    const timer = window.setInterval(() => {
      setProbeOverride(null);
      setCursorIndex((prev) => (prev + 1) % simResult.series.length);
    }, 180);
    return () => window.clearInterval(timer);
  }, [playing, simResult]);

  const selectedCodes = useMemo(() => {
    const unique: string[] = [];
    for (const c of [controllerCode, ...sensorCodes, ...actuatorCodes, ...instrumentCodes]) {
      if (c && !unique.includes(c)) unique.push(c);
    }
    return unique;
  }, [controllerCode, sensorCodes, actuatorCodes, instrumentCodes]);

  const selectedInventoryItems = useMemo(
    () => selectedCodes.map((c) => compMap.get(c)).filter((x): x is IoTComponentItem => !!x),
    [selectedCodes, compMap],
  );

  const borrowableEquipmentIds = useMemo(
    () =>
      selectedInventoryItems
        .map((x) => x.equipment_id)
        .filter((x): x is string => Boolean(x)),
    [selectedInventoryItems],
  );

  const totalKitAssetValue = useMemo(
    () =>
      selectedInventoryItems.reduce(
        (sum, x) => sum + (x.asset_value ? Number(x.asset_value) : 0),
        0,
      ),
    [selectedInventoryItems],
  );

  function goBorrowKit(ids: string[]) {
    if (!ids.length) {
      message.warning("Chưa tìm thấy thiết bị tương ứng trong kho để tạo phiếu mượn");
      return;
    }
    navigate(`/loans/new?equipment_ids=${encodeURIComponent(ids.join(","))}`);
  }

  function downloadFirmware() {
    if (!simResult) return;
    const ext = simResult.generated_language === "micropython" ? "py" : "ino";
    const blob = new Blob([simResult.generated_code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `epu_iot_${simResult.template_key}_${simResult.algorithm.toLowerCase()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function loadExperiment(exp: IoTExperimentItem) {
    const cfg = exp.config;
    setTemplateKey(exp.template_key);
    setControllerCode(cfg.controller_code || exp.controller_code);
    if (cfg.sensor_codes?.length) setSensorCodes(cfg.sensor_codes);
    if (cfg.actuator_codes?.length) setActuatorCodes(cfg.actuator_codes);
    if (cfg.instrument_codes) setInstrumentCodes(cfg.instrument_codes);
    setAlgorithm(cfg.algorithm);
    setCompareAlgorithm(cfg.compare_algorithm || "NONE_COMPARE");
    setSamples(cfg.samples);
    setWindowSize(cfg.window_size);
    setKalmanQ(cfg.kalman_q);
    setKalmanR(cfg.kalman_r);
    setThreshold(cfg.threshold);
    setHysteresis(cfg.hysteresis);
    setNoiseStd(cfg.noise_std);
    setSpikeProb(cfg.spike_prob);
    setSeed(cfg.seed);
    setLanguage(cfg.language || exp.generated_language);
    setExpTitle(exp.title);
    setActiveTab("workbench");
    simulateMutation.mutate({
      template_key: exp.template_key,
      controller_code: cfg.controller_code || exp.controller_code,
      sensor_codes: cfg.sensor_codes || sensorCodes,
      actuator_codes: cfg.actuator_codes || actuatorCodes,
      instrument_codes: cfg.instrument_codes || instrumentCodes,
      algorithm: cfg.algorithm,
      compare_algorithm: cfg.compare_algorithm,
      samples: cfg.samples,
      window_size: cfg.window_size,
      kalman_q: cfg.kalman_q,
      kalman_r: cfg.kalman_r,
      threshold: cfg.threshold,
      hysteresis: cfg.hysteresis,
      noise_std: cfg.noise_std,
      spike_prob: cfg.spike_prob,
      seed: cfg.seed,
      language: cfg.language || exp.generated_language,
    });
    message.info(`Đã nạp lại cấu hình thí nghiệm ${exp.code}`);
  }

  // Live circuit state derived from active sample or manual live probe slider
  const activePoint = simResult?.series[Math.min(cursorIndex, (simResult?.series.length || 1) - 1)];
  const minVal = simResult?.min_value ?? currentTemplate?.min_value ?? 0;
  const maxVal = simResult?.max_value ?? currentTemplate?.max_value ?? 100;
  const unit = simResult?.unit ?? currentTemplate?.unit ?? "";
  const triggerMode = simResult?.trigger_mode ?? currentTemplate?.trigger_mode ?? "above";

  const liveValue = probeOverride !== null ? probeOverride : (activePoint?.filtered_value ?? threshold);
  const liveActuatorOn =
    probeOverride !== null
      ? triggerMode === "above"
        ? probeOverride >= threshold
        : probeOverride <= threshold
      : (activePoint?.actuator_on ?? false);
  const livePwm =
    probeOverride !== null
      ? liveActuatorOn
        ? Math.min(
            100,
            Math.max(
              20,
              Math.round(
                (Math.abs(probeOverride - threshold) / Math.max(1, (maxVal - minVal) * 0.35)) * 100,
              ),
            ),
          )
        : 0
      : (activePoint?.pwm_percent ?? 0);
  const liveAngle =
    probeOverride !== null
      ? Math.max(0, Math.min(180, Math.round(((probeOverride - minVal) / Math.max(1e-6, maxVal - minVal)) * 180)))
      : (activePoint?.motor_angle ?? 90);
  const liveLcd1 =
    probeOverride !== null
      ? `VAL:${probeOverride.toFixed(1).padStart(5, " ")} ${unit}`.slice(0, 16)
      : (activePoint?.lcd_line1 ?? "EPU IOT LAB");
  const liveLcd2 =
    probeOverride !== null
      ? `${liveActuatorOn ? "CANH BAO ON" : "ON DINH OK "} ${String(livePwm).padStart(3, " ")}%`.slice(0, 16)
      : (activePoint?.lcd_line2 ?? "READY");

  const controllers = (catalog.data?.components || []).filter((c) => c.role === "controller");
  const sensors = (catalog.data?.components || []).filter((c) => c.role === "sensor");
  const actuators = (catalog.data?.components || []).filter((c) => c.role === "actuator");
  const instruments = (catalog.data?.components || []).filter((c) => c.role === "instrument");

  return (
    <>
      <div className="page-heading no-print">
        <div>
          <span className="eyebrow">PHÒNG THÍ NGHIỆM IOT · MÔ PHỎNG &amp; THUẬT TOÁN</span>
          <h1>Phòng Lab IoT (EPU IoT Lab)</h1>
          <p className="muted">
            Lắp ghép mạch khối gắn kho thiết bị thật · Kiểm nghiệm thuật toán lọc số trên Oscilloscope · Tự sinh mã Arduino/MicroPython · Mượn đúng bộ kit về lắp mạch thật.
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<SaveOutlined />}
            disabled={!simResult}
            onClick={() => {
              setExpTitle(
                `${currentTemplate?.title || "Thí nghiệm IoT"} (${ALGO_LABEL[algorithm]})`,
              );
              setSaveOpen(true);
            }}
          >
            Lưu thí nghiệm
          </Button>
          <Button
            type="primary"
            icon={<SwapOutlined />}
            onClick={() => goBorrowKit(borrowableEquipmentIds)}
          >
            Mượn bộ linh kiện này ({borrowableEquipmentIds.length})
          </Button>
        </Space>
      </div>

      {catalog.error && <Alert type="error" showIcon title={catalog.error.message} />}

      {/* 4 Scenario Template Cards */}
      <Row gutter={[14, 14]} className="no-print" style={{ marginBottom: 20 }}>
        {(catalog.data?.templates || []).map((tpl) => {
          const selected = tpl.key === templateKey;
          return (
            <Col xs={24} md={12} xl={6} key={tpl.key}>
              <Card
                hoverable
                size="small"
                className={`iot-tpl-card ${selected ? "selected" : ""}`}
                onClick={() => applyTemplate(tpl)}
              >
                <div className="iot-tpl-top">
                  <Tag color={selected ? "green" : "default"}>{tpl.category}</Tag>
                  <span className="iot-tpl-diff">{tpl.difficulty}</span>
                </div>
                <strong className="iot-tpl-title">{tpl.title}</strong>
                <p className="iot-tpl-summary">{tpl.summary}</p>
                <small className="iot-tpl-ref">{tpl.paper_reference}</small>
              </Card>
            </Col>
          );
        })}
      </Row>

      <Tabs
        className="no-print"
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: "workbench",
            label: (
              <span>
                <ApiOutlined /> Bàn thí nghiệm &amp; Mô phỏng
              </span>
            ),
            children: (
              <Row gutter={[20, 20]}>
                {/* Left Column: Hardware Builder + Algorithm Controls */}
                <Col xs={24} xl={9}>
                  <Card
                    title="1. Lắp ghép linh kiện từ kho thật"
                    size="small"
                    style={{ marginBottom: 16 }}
                    extra={
                      <Tag color="green">
                        {selectedInventoryItems.length} thiết bị
                      </Tag>
                    }
                  >
                    <div className="iot-field">
                      <label>Bo mạch xử lý trung tâm (MCU / SBC)</label>
                      <Select
                        style={{ width: "100%" }}
                        value={controllerCode}
                        onChange={setControllerCode}
                        options={controllers.map((c) => ({
                          value: c.code,
                          label: `${c.equipment_name} (${c.code}) · Còn ${c.quantity_available}`,
                        }))}
                      />
                    </div>

                    <div className="iot-field">
                      <label>Cảm biến / Nguồn tín hiệu đầu vào</label>
                      <Checkbox.Group
                        className="iot-check-grid"
                        value={sensorCodes}
                        onChange={(vals) => setSensorCodes(vals as string[])}
                        options={sensors.map((c) => ({
                          value: c.code,
                          label: `${c.equipment_name} (Còn ${c.quantity_available})`,
                        }))}
                      />
                    </div>

                    <div className="iot-field">
                      <label>Cơ cấu chấp hành &amp; Hiển thị</label>
                      <Checkbox.Group
                        className="iot-check-grid"
                        value={actuatorCodes}
                        onChange={(vals) => setActuatorCodes(vals as string[])}
                        options={actuators.map((c) => ({
                          value: c.code,
                          label: `${c.equipment_name} (Còn ${c.quantity_available})`,
                        }))}
                      />
                    </div>

                    <div className="iot-field">
                      <label>Thiết bị đo kiểm &amp; Phụ trợ</label>
                      <Checkbox.Group
                        className="iot-check-grid"
                        value={instrumentCodes}
                        onChange={(vals) => setInstrumentCodes(vals as string[])}
                        options={instruments.map((c) => ({
                          value: c.code,
                          label: `${c.equipment_name} (Còn ${c.quantity_available})`,
                        }))}
                      />
                    </div>

                    <div className="iot-kit-footer">
                      <div>
                        <small className="muted">Tổng giá trị tài sản bộ kit</small>
                        <strong>{money(totalKitAssetValue)}</strong>
                      </div>
                      <Button
                        type="primary"
                        size="small"
                        icon={<SwapOutlined />}
                        onClick={() => goBorrowKit(borrowableEquipmentIds)}
                      >
                        Mượn bộ kit này
                      </Button>
                    </div>
                  </Card>

                  <Card
                    title="2. Cấu hình Thuật toán & Kịch bản Nhiễu"
                    size="small"
                    extra={
                      <Button
                        type="primary"
                        size="small"
                        icon={<ThunderboltOutlined />}
                        loading={simulateMutation.isPending}
                        onClick={() => simulateMutation.mutate(buildPayload())}
                      >
                        Chạy mô phỏng
                      </Button>
                    }
                  >
                    <div className="iot-field">
                      <label>Thuật toán xử lý tín hiệu chính</label>
                      <Select
                        style={{ width: "100%" }}
                        value={algorithm}
                        onChange={(v) => {
                          setAlgorithm(v);
                          simulateMutation.mutate(buildPayload({ algorithm: v }));
                        }}
                        options={ALGO_OPTIONS.map((a) => ({
                          value: a.value,
                          label: a.label,
                        }))}
                      />
                      <small className="muted">
                        {ALGO_OPTIONS.find((a) => a.value === algorithm)?.hint}
                      </small>
                    </div>

                    <div className="iot-field">
                      <label>So sánh song song với thuật toán thứ 2</label>
                      <Select
                        style={{ width: "100%" }}
                        value={compareAlgorithm}
                        onChange={(v) => {
                          setCompareAlgorithm(v);
                          simulateMutation.mutate(
                            buildPayload({
                              compare_algorithm: v === "NONE_COMPARE" ? null : v,
                            }),
                          );
                        }}
                        options={[
                          { value: "NONE_COMPARE", label: "Không so sánh" },
                          ...ALGO_OPTIONS.map((a) => ({ value: a.value, label: a.label })),
                        ]}
                      />
                    </div>

                    {(algorithm === "MOVING_AVERAGE" ||
                      algorithm === "MEDIAN" ||
                      compareAlgorithm === "MOVING_AVERAGE" ||
                      compareAlgorithm === "MEDIAN") && (
                      <div className="iot-field">
                        <div className="iot-slider-head">
                          <label>Kích thước cửa sổ lọc (Window Size)</label>
                          <b>{windowSize} mẫu</b>
                        </div>
                        <Slider
                          min={3}
                          max={15}
                          step={2}
                          value={windowSize}
                          onChange={setWindowSize}
                        />
                      </div>
                    )}

                    {(algorithm === "KALMAN_1D" || compareAlgorithm === "KALMAN_1D") && (
                      <Row gutter={12}>
                        <Col span={12}>
                          <div className="iot-field">
                            <label>Kalman Q (Quá trình)</label>
                            <InputNumber
                              style={{ width: "100%" }}
                              min={0.001}
                              max={20}
                              step={0.02}
                              value={kalmanQ}
                              onChange={(v) => setKalmanQ(Number(v ?? 0.08))}
                            />
                          </div>
                        </Col>
                        <Col span={12}>
                          <div className="iot-field">
                            <label>Kalman R (Nhiễu đo)</label>
                            <InputNumber
                              style={{ width: "100%" }}
                              min={0.01}
                              max={200}
                              step={0.5}
                              value={kalmanR}
                              onChange={(v) => setKalmanR(Number(v ?? 2.5))}
                            />
                          </div>
                        </Col>
                      </Row>
                    )}

                    <Row gutter={12}>
                      <Col span={12}>
                        <div className="iot-field">
                          <label>
                            Ngưỡng ({triggerMode === "above" ? "≥" : "≤"} {unit})
                          </label>
                          <InputNumber
                            style={{ width: "100%" }}
                            value={threshold}
                            min={minVal}
                            max={maxVal}
                            step={maxVal - minVal < 15 ? 0.2 : 1}
                            onChange={(v) => setThreshold(Number(v ?? threshold))}
                          />
                        </div>
                      </Col>
                      <Col span={12}>
                        <div className="iot-field">
                          <label>Độ trễ Hysteresis ({unit})</label>
                          <InputNumber
                            style={{ width: "100%" }}
                            value={hysteresis}
                            min={0}
                            max={(maxVal - minVal) * 0.4}
                            step={maxVal - minVal < 15 ? 0.1 : 1}
                            onChange={(v) => setHysteresis(Number(v ?? 0))}
                          />
                        </div>
                      </Col>
                    </Row>

                    <div className="iot-field">
                      <div className="iot-slider-head">
                        <label>Cường độ nhiễu Gaussian (σ)</label>
                        <b>
                          {noiseStd} {unit}
                        </b>
                      </div>
                      <Slider
                        min={0}
                        max={Number(((maxVal - minVal) * 0.2).toFixed(1))}
                        step={maxVal - minVal < 15 ? 0.05 : 0.5}
                        value={noiseStd}
                        onChange={setNoiseStd}
                      />
                    </div>

                    <div className="iot-field">
                      <div className="iot-slider-head">
                        <label>Tỷ lệ xung nhiễu gai (Spike Outlier)</label>
                        <b>{Math.round(spikeProb * 100)}%</b>
                      </div>
                      <Slider
                        min={0}
                        max={0.3}
                        step={0.02}
                        value={spikeProb}
                        onChange={setSpikeProb}
                      />
                    </div>

                    <Row gutter={12}>
                      <Col span={12}>
                        <div className="iot-field">
                          <label>Số mẫu (Samples)</label>
                          <InputNumber
                            style={{ width: "100%" }}
                            min={30}
                            max={160}
                            step={10}
                            value={samples}
                            onChange={(v) => setSamples(Number(v ?? 80))}
                          />
                        </div>
                      </Col>
                      <Col span={12}>
                        <div className="iot-field">
                          <label>Seed tái lập</label>
                          <InputNumber
                            style={{ width: "100%" }}
                            min={1}
                            max={999999}
                            value={seed}
                            onChange={(v) => setSeed(Number(v ?? 2026))}
                          />
                        </div>
                      </Col>
                    </Row>

                    <Button
                      block
                      type="primary"
                      icon={<ReloadOutlined />}
                      loading={simulateMutation.isPending}
                      onClick={() => simulateMutation.mutate(buildPayload())}
                    >
                      Cập nhật kết quả mô phỏng &amp; Sinh mã
                    </Button>
                  </Card>
                </Col>

                {/* Right Column: Live Circuit + Oscilloscope + Metrics */}
                <Col xs={24} xl={15}>
                  <Card
                    size="small"
                    title="3. Sơ đồ đấu nối mạch & Kiểm thử trực tiếp (Live Circuit)"
                    style={{ marginBottom: 16 }}
                    extra={
                      <Space size="small">
                        <Button
                          size="small"
                          icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                          onClick={() => setPlaying((p) => !p)}
                        >
                          {playing ? "Tạm dừng" : "Chạy hoạt ảnh"}
                        </Button>
                        {probeOverride !== null && (
                          <Button size="small" onClick={() => setProbeOverride(null)}>
                            Về sóng mô phỏng
                          </Button>
                        )}
                      </Space>
                    }
                  >
                    <InteractiveCircuitSvg
                      controller={compMap.get(controllerCode)}
                      sensors={sensorCodes
                        .map((c) => compMap.get(c))
                        .filter((x): x is IoTComponentItem => !!x)}
                      actuators={actuatorCodes
                        .map((c) => compMap.get(c))
                        .filter((x): x is IoTComponentItem => !!x)}
                      liveValue={liveValue}
                      unit={unit}
                      actuatorOn={liveActuatorOn}
                      pwmPercent={livePwm}
                      motorAngle={liveAngle}
                      lcdLine1={liveLcd1}
                      lcdLine2={liveLcd2}
                    />
                    <div className="iot-probe-bar">
                      <div className="iot-slider-head">
                        <span>
                          <b>Thử kéo giá trị cảm biến trực tiếp (Live Probe):</b>{" "}
                          {currentTemplate?.signal_label || "Cảm biến"}
                        </span>
                        <Tag color={liveActuatorOn ? "red" : "green"}>
                          {liveValue.toFixed(1)} {unit} ·{" "}
                          {liveActuatorOn ? "Đang kích hoạt chấp hành" : "Trong vùng an toàn"}
                        </Tag>
                      </div>
                      <Slider
                        min={minVal}
                        max={maxVal}
                        step={maxVal - minVal < 15 ? 0.1 : 0.5}
                        value={liveValue}
                        onChange={(v) => {
                          setPlaying(false);
                          setProbeOverride(v);
                        }}
                      />
                    </div>
                  </Card>

                  <Card
                    size="small"
                    title="4. Màn hình Oscilloscope & Chỉ số định lượng khoa học"
                    loading={simulateMutation.isPending && !simResult}
                    extra={
                      simResult && (
                        <Tag color="blue">
                          {ALGO_LABEL[simResult.algorithm]}
                          {simResult.compare_algorithm
                            ? ` vs ${ALGO_LABEL[simResult.compare_algorithm]}`
                            : ""}
                        </Tag>
                      )
                    }
                  >
                    {simResult && (
                      <>
                        <OscilloscopeChart
                          sim={simResult}
                          cursorIndex={cursorIndex}
                          onSelectIndex={(idx) => {
                            setPlaying(false);
                            setProbeOverride(null);
                            setCursorIndex(idx);
                          }}
                        />

                        <Row gutter={[12, 12]} style={{ marginTop: 16 }}>
                          <Col xs={12} md={6}>
                            <div className="iot-metric-box">
                              <small>Sai số RMSE (Trước → Sau)</small>
                              <div className="iot-metric-val">
                                {simResult.metrics.raw_rmse.toFixed(2)} →{" "}
                                <b>{simResult.metrics.filtered_rmse.toFixed(2)}</b>
                              </div>
                              <Tag
                                color={
                                  simResult.metrics.noise_reduction_pct >= 0 ? "green" : "orange"
                                }
                              >
                                Giảm nhiễu {simResult.metrics.noise_reduction_pct}%
                              </Tag>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div className="iot-metric-box">
                              <small>Cải thiện SNR (dB)</small>
                              <div className="iot-metric-val">
                                <b>
                                  {simResult.metrics.snr_gain_db >= 0 ? "+" : ""}
                                  {simResult.metrics.snr_gain_db.toFixed(2)} dB
                                </b>
                              </div>
                              <small className="muted">
                                {simResult.metrics.snr_raw_db.toFixed(1)} →{" "}
                                {simResult.metrics.snr_filtered_db.toFixed(1)} dB
                              </small>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div className="iot-metric-box">
                              <small>Cảnh báo giả (Raw → Lọc)</small>
                              <div className="iot-metric-val">
                                {simResult.metrics.false_triggers_raw} →{" "}
                                <b>{simResult.metrics.false_triggers_filtered}</b>
                              </div>
                              <small className="muted">
                                Chu kỳ bật: {simResult.metrics.actuator_duty_pct}% (
                                {simResult.metrics.trigger_count} lần)
                              </small>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div className="iot-metric-box">
                              <small>
                                {simResult.compare_algorithm
                                  ? `So sánh ${ALGO_LABEL[simResult.compare_algorithm]}`
                                  : "Sai số trung bình (MAE)"}
                              </small>
                              <div className="iot-metric-val">
                                <b>
                                  {simResult.metrics.compare_rmse !== null
                                    ? `RMSE ${simResult.metrics.compare_rmse.toFixed(2)}`
                                    : `${simResult.metrics.filtered_mae.toFixed(2)} ${simResult.unit}`}
                                </b>
                              </div>
                              <small className="muted">
                                {simResult.metrics.compare_snr_gain_db !== null
                                  ? `SNR ${simResult.metrics.compare_snr_gain_db >= 0 ? "+" : ""}${simResult.metrics.compare_snr_gain_db.toFixed(2)} dB`
                                  : `Max Err: ${simResult.metrics.max_error.toFixed(2)} ${simResult.unit}`}
                              </small>
                            </div>
                          </Col>
                        </Row>
                      </>
                    )}
                  </Card>
                </Col>
              </Row>
            ),
          },
          {
            key: "firmware",
            label: (
              <span>
                <CodeOutlined /> Mã nguồn nạp mạch &amp; Sơ đồ chân
              </span>
            ),
            children: (
              <Row gutter={[20, 20]}>
                <Col xs={24} xl={15}>
                  <Card
                    title="Mã nguồn nạp mạch"
                    extra={
                      <Space wrap>
                        <Segmented
                          value={language}
                          onChange={(val) => {
                            const nextLang = val as IoTFirmwareLanguage;
                            setLanguage(nextLang);
                            simulateMutation.mutate(buildPayload({ language: nextLang }));
                          }}
                          options={[
                            { label: "Arduino C++ (.ino)", value: "arduino_cpp" },
                            { label: "MicroPython (.py)", value: "micropython" },
                          ]}
                        />
                        <Button
                          icon={<CopyOutlined />}
                          onClick={() => {
                            if (!simResult) return;
                            navigator.clipboard
                              .writeText(simResult.generated_code)
                              .then(() => message.success("Đã sao chép mã nguồn"))
                              .catch(() => message.error("Không thể sao chép"));
                          }}
                        >
                          Sao chép
                        </Button>
                        <Button
                          type="primary"
                          icon={<DownloadOutlined />}
                          onClick={downloadFirmware}
                        >
                          Tải tệp
                        </Button>
                      </Space>
                    }
                  >
                    <pre className="iot-code-block">
                      <code>{simResult?.generated_code || "// Chọn bài thí nghiệm để sinh mã..."}</code>
                    </pre>
                  </Card>
                </Col>
                <Col xs={24} xl={9}>
                  <Card title="Bảng đấu nối chân (Wiring Pinout)" style={{ marginBottom: 16 }}>
                    <Table
                      rowKey={(r) => `${r.from_code}-${r.to_code}-${r.pin}`}
                      size="small"
                      pagination={false}
                      dataSource={simResult?.wiring || []}
                      columns={[
                        { title: "Nguồn", dataIndex: "from_label" },
                        { title: "Đích", dataIndex: "to_label" },
                        {
                          title: "Chân / Bus",
                          render: (_, r) => (
                            <span>
                              <Tag color="green">{r.pin}</Tag>
                              <small className="muted">{r.bus}</small>
                            </span>
                          ),
                        },
                      ]}
                    />
                  </Card>
                  <Card title="Linh kiện thật trong kho EPU IoT Lab">
                    <Table
                      rowKey="catalog_code"
                      size="small"
                      pagination={false}
                      dataSource={simResult?.resolved_kit || []}
                      columns={[
                        { title: "Mã", dataIndex: "code" },
                        { title: "Thiết bị", dataIndex: "name" },
                        {
                          title: "Khả dụng",
                          dataIndex: "quantity_available",
                          render: (v: number) => (
                            <Tag color={v > 0 ? "green" : "red"}>{v}</Tag>
                          ),
                        },
                      ]}
                    />
                    <Button
                      block
                      type="primary"
                      icon={<SwapOutlined />}
                      style={{ marginTop: 14 }}
                      onClick={() => goBorrowKit(borrowableEquipmentIds)}
                    >
                      Chuyển toàn bộ kit sang phiếu mượn
                    </Button>
                  </Card>
                </Col>
              </Row>
            ),
          },
          {
            key: "history",
            label: (
              <span>
                <HistoryOutlined /> Nhật ký thí nghiệm ({experiments.data?.total ?? 0})
              </span>
            ),
            children: (
              <Card>
                <Table
                  rowKey="id"
                  loading={experiments.isLoading}
                  dataSource={experiments.data?.items || []}
                  pagination={{
                    current: expPage,
                    pageSize: 10,
                    total: experiments.data?.total,
                    onChange: setExpPage,
                  }}
                  columns={[
                    {
                      title: "MÃ PHIÊN",
                      dataIndex: "code",
                      render: (v: string) => <span className="mono">{v}</span>,
                    },
                    {
                      title: "TÊN BÀI THÍ NGHIỆM",
                      dataIndex: "title",
                      render: (v: string, r: IoTExperimentItem) => (
                        <div>
                          <b>{v}</b>
                          {r.notes && (
                            <div className="muted" style={{ fontSize: 12 }}>
                              {r.notes}
                            </div>
                          )}
                        </div>
                      ),
                    },
                    ...(isStaff
                      ? [
                          {
                            title: "SINH VIÊN",
                            key: "owner",
                            render: (_: unknown, r: IoTExperimentItem) => (
                              <span>
                                <b>{r.owner_name}</b>
                                {r.owner_student_code && (
                                  <small className="muted"> ({r.owner_student_code})</small>
                                )}
                              </span>
                            ),
                          },
                        ]
                      : []),
                    {
                      title: "THUẬT TOÁN",
                      dataIndex: "algorithm",
                      render: (v: IoTFilterAlgorithm, r: IoTExperimentItem) => (
                        <Space size={4} wrap>
                          <Tag color="green">{ALGO_LABEL[v]}</Tag>
                          {r.compare_algorithm && (
                            <Tag color="purple">vs {ALGO_LABEL[r.compare_algorithm]}</Tag>
                          )}
                        </Space>
                      ),
                    },
                    {
                      title: "HIỆU QUẢ LỌC",
                      key: "metrics",
                      render: (_: unknown, r: IoTExperimentItem) => (
                        <span>
                          RMSE <b>{r.metrics.filtered_rmse.toFixed(2)}</b>{" "}
                          <Tag color="cyan">-{r.metrics.noise_reduction_pct}%</Tag>
                        </span>
                      ),
                    },
                    {
                      title: "THỜI GIAN",
                      dataIndex: "created_at",
                      render: date,
                    },
                    {
                      title: "THAO TÁC",
                      key: "actions",
                      render: (_: unknown, r: IoTExperimentItem) => (
                        <Space size="small">
                          <Tooltip title="Mở lại trên bàn Lab">
                            <Button
                              size="small"
                              icon={<ExperimentOutlined />}
                              onClick={() => loadExperiment(r)}
                            />
                          </Tooltip>
                          <Tooltip title="Mượn đúng bộ kit này">
                            <Button
                              size="small"
                              icon={<SwapOutlined />}
                              onClick={() => goBorrowKit(r.resolved_equipment_ids)}
                            />
                          </Tooltip>
                          <Tooltip title="In báo cáo thí nghiệm A4">
                            <Button
                              size="small"
                              icon={<PrinterOutlined />}
                              onClick={() => {
                                setPrintExp(r);
                                setTimeout(() => window.print(), 150);
                              }}
                            />
                          </Tooltip>
                          <Tooltip title="Xóa nhật ký">
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={() =>
                                modal.confirm({
                                  title: `Xóa nhật ký ${r.code}?`,
                                  okText: "Xóa",
                                  okButtonProps: { danger: true },
                                  cancelText: "Hủy",
                                  onOk: () => deleteMutation.mutateAsync(r.id),
                                })
                              }
                            />
                          </Tooltip>
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>
            ),
          },
        ]}
      />

      {/* Save Experiment Modal */}
      <Modal
        title="Lưu Nhật ký Thí nghiệm IoT"
        open={saveOpen}
        onCancel={() => setSaveOpen(false)}
        okText="Lưu vào PostgreSQL"
        confirmLoading={saveMutation.isPending}
        onOk={() => {
          if (expTitle.trim().length < 3) {
            message.error("Nhập tiêu đề thí nghiệm ít nhất 3 ký tự");
            return;
          }
          saveMutation.mutate({
            ...buildPayload(),
            title: expTitle.trim(),
            notes: expNotes.trim() || null,
          });
        }}
      >
        <div className="iot-field">
          <label>Tiêu đề phiên thí nghiệm</label>
          <Input
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
            maxLength={200}
          />
        </div>
        <div className="iot-field">
          <label>Nhận xét / Kết luận thí nghiệm (tùy chọn)</label>
          <Input.TextArea
            rows={3}
            value={expNotes}
            onChange={(e) => setExpNotes(e.target.value)}
            placeholder="VD: Bộ lọc Kalman 1D giúp giảm mạnh sai số RMSE và triệt tiêu cảnh báo giả so với tín hiệu thô..."
          />
        </div>
        {simResult && (
          <Row gutter={12} style={{ marginTop: 12 }}>
            <Col span={8}>
              <Statistic title="RMSE sau lọc" value={simResult.metrics.filtered_rmse} precision={2} />
            </Col>
            <Col span={8}>
              <Statistic
                title="Giảm nhiễu"
                value={simResult.metrics.noise_reduction_pct}
                suffix="%"
              />
            </Col>
            <Col span={8}>
              <Statistic
                title="Cải thiện SNR"
                value={simResult.metrics.snr_gain_db}
                suffix="dB"
              />
            </Col>
          </Row>
        )}
      </Modal>

      {/* Print-only Lab Experiment Report (A4) */}
      {printExp && (
        <div className="print-only iot-print-report">
          <div className="print-slip-header">
            <div className="print-slip-org">
              <strong>TRƯỜNG ĐẠI HỌC ĐIỆN LỰC (EPU)</strong>
              <span>PHÒNG THÍ NGHIỆM IOT &amp; HỆ THỐNG NHÚNG · EPU IOT LAB</span>
            </div>
            <div className="print-slip-meta">
              <span>
                Mã thí nghiệm: <b>{printExp.code}</b>
              </span>
              <span>Ngày lưu: {date(printExp.created_at)}</span>
            </div>
          </div>
          <div className="print-slip-title">
            <h2>BÁO CÁO KẾT QUẢ THÍ NGHIỆM MÔ PHỎNG IOT</h2>
            <p>{printExp.title}</p>
          </div>
          <Descriptions
            bordered
            size="small"
            column={2}
            items={[
              { key: "owner", label: "Sinh viên thực hiện", children: printExp.owner_name },
              {
                key: "msv",
                label: "Mã sinh viên (MSV)",
                children: printExp.owner_student_code || "—",
              },
              { key: "algo", label: "Thuật toán chính", children: ALGO_LABEL[printExp.algorithm] },
              {
                key: "cmp",
                label: "Thuật toán đối chứng",
                children: printExp.compare_algorithm
                  ? ALGO_LABEL[printExp.compare_algorithm]
                  : "Không",
              },
              {
                key: "rmse",
                label: "RMSE (Trước → Sau lọc)",
                children: `${printExp.metrics.raw_rmse} → ${printExp.metrics.filtered_rmse} (Giảm ${printExp.metrics.noise_reduction_pct}%)`,
              },
              {
                key: "snr",
                label: "Cải thiện SNR",
                children: `+${printExp.metrics.snr_gain_db} dB`,
              },
              {
                key: "kit",
                label: "Danh mục linh kiện sử dụng",
                children: printExp.equipment_codes.join(", "),
                span: 2,
              },
              {
                key: "notes",
                label: "Nhận xét thí nghiệm",
                children: printExp.notes || "—",
                span: 2,
              },
            ]}
          />
          <Typography.Title level={5} style={{ marginTop: 16 }}>
            Mã nguồn nạp mạch ({printExp.generated_language})
          </Typography.Title>
          <pre className="iot-print-code">{printExp.generated_code}</pre>
        </div>
      )}
    </>
  );
}
