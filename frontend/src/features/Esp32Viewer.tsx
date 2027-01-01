import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import {
  boardPins,
  description,
  legacyIssue,
  modelURL,
  pinInfo,
  topPosition,
} from "./esp32";
import "./esp32.css";

const Scene = lazy(() => import("./Esp32Scene"));
export class SceneBoundary extends Component<{
  onLost: () => void;
  children: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onLost();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type Legacy = {
  signals: { id: string; label: string; input: boolean; value: number }[];
  pins: Record<string, number>;
  connect?: (id: string, pin: number) => void;
};

export default function Esp32Viewer({ circuit }: { circuit?: Legacy }) {
  const [selected, select] = useState("J3_09");
  const [flat, setFlat] = useState(false);
  const [failure, setFailure] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pose, setPose] = useState({ name: "angle", zoom: 1 });
  const [signal, setSignal] = useState("");
  const onLost = useCallback(() => {
    setFailure(true);
    setFlat(true);
    setLoading(false);
  }, []);
  const loaded = useCallback(() => setLoading(false), []);
  const pin = boardPins.find((p) => p.id === selected)!;
  const target =
    circuit?.signals.find((s) => s.id === signal) || circuit?.signals[0];
  const claimed = circuit?.signals.find((s) => circuit.pins[s.id] === pin.gpio);
  const issue = target
    ? legacyIssue(
        pin,
        target.input,
        Boolean(claimed && claimed.id !== target.id),
      )
    : "";
  function chooseView(isFlat: boolean) {
    if (flat === isFlat) return;
    setFlat(isFlat);
    setFailure(false);
    setLoading(!isFlat);
  }
  return (
    <div className={"esp-view" + (circuit ? " embedded" : "")}>
      {!circuit && (
        <div className="esp-brand">
          <strong>
            <span aria-hidden>▣</span> EPU Lab
          </strong>
          <span> / </span> <a href="/models/lab">Bàn thực hành 3D</a>
          <a href={modelURL} download>
            Tải GLB ↓
          </a>
        </div>
      )}
      <div className="esp-name">
        <div>
          <span>ESPRESSIF　 /　WROOM-32E</span>
          <h2>ESP32-DevKitC V4</h2>
        </div>
        <div className="esp-actions">
          <button aria-pressed={!flat} onClick={() => chooseView(false)}>
            3D
          </button>
          <button aria-pressed={flat} onClick={() => chooseView(true)}>
            Sơ đồ chân
          </button>
        </div>
      </div>
      <div className="esp-panel">
        <div className="esp-left">
          <div className="esp-stage">
            {flat ? (
              <div className="esp-map">
                <img
                  src="/models/esp32-devkitc-v4-top.png"
                  alt="Bố trí 38 chân ESP32, cổng USB ở dưới"
                />
                {boardPins.map((p) => (
                  <button
                    key={p.id}
                    className="esp-hot"
                    style={topPosition(p.id)}
                    aria-pressed={p.id === selected}
                    aria-label={p.id + " " + p.label}
                    title={p.label}
                    onClick={() => select(p.id)}
                  />
                ))}
              </div>
            ) : (
              <SceneBoundary onLost={onLost}>
                <Suspense fallback={null}>
                  <Scene
                    selected={selected}
                    select={select}
                    pose={pose}
                    onLost={onLost}
                    loaded={loaded}
                  />
                </Suspense>
              </SceneBoundary>
            )}
            {loading && !flat && (
              <div className="esp-busy" role="status">
                Đang tải mô hình…
              </div>
            )}
            {!flat && (
              <div className="esp-badge">
                ●　{pin.label} · {pin.id.replace("_", " / ")}
              </div>
            )}
          </div>
          <div className="esp-controls">
            {!flat ? (
              <>
                <button onClick={() => setPose({ name: "angle", zoom: 1 })}>
                  Phối cảnh
                </button>
                <button onClick={() => setPose({ name: "top", zoom: 1.1 })}>
                  Mặt trên
                </button>
                <button onClick={() => setPose({ name: "bottom", zoom: 1.1 })}>
                  Mặt dưới
                </button>
              </>
            ) : (
              <span>
                {failure
                  ? "Không tải được 3D. Đã chuyển sang sơ đồ chân."
                  : "Chọn một chân để xem chức năng."}
              </span>
            )}
          </div>
        </div>
        <div className="esp-details">
          <div className="esp-meta">27,94 × 48,26 mm　·　38 chân</div>
          <label>
            Tra cứu chân
            <select value={selected} onChange={(e) => select(e.target.value)}>
              {boardPins.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id.replace("_", " · ")}　{p.label}
                  {p.gpio !== null ? " / GPIO " + p.gpio : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="esp-reading" aria-live="polite">
            <strong>{pin.gpio == null ? pin.label : "GPIO " + pin.gpio}</strong>
            <span>{pinInfo[pin.role]}</span>
            <p>{description(pin)}</p>
          </div>
          {circuit && target ? (
            <>
              <label>
                Tín hiệu của mạch hiện tại
                <select
                  value={target.id}
                  onChange={(e) => setSignal(e.target.value)}
                >
                  {circuit.signals.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.id}) ·{" "}
                      {circuit.pins[s.id] == null
                        ? "Chưa nối"
                        : "GPIO " + circuit.pins[s.id]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="esp-link">
                {target.id} = {target.value}
              </div>
              {circuit.connect && (
                <div className="esp-controls">
                  <button
                    className="esp-main"
                    disabled={!!issue || claimed?.id === target.id}
                    onClick={() => circuit.connect?.(target.id, pin.gpio!)}
                  >
                    Gán chân
                  </button>
                  <button
                    disabled={circuit.pins[target.id] == null}
                    onClick={() => circuit.connect?.(target.id, -1)}
                  >
                    Ngắt dây
                  </button>
                </div>
              )}
              <div className="esp-note">
                {issue ||
                  (claimed
                    ? "Đã nối " + claimed.label
                    : "Mỗi thiết bị hiện dùng một chân tín hiệu logic.")}
              </div>
            </>
          ) : (
            <>
              <div className="esp-note">Chọn nhanh theo hàng chân</div>
              {["J2", "J3"].map((id) => (
                <div className="esp-bank" key={id}>
                  <b>{id}</b>
                  <div>
                    {boardPins
                      .filter((p) => p.id.startsWith(id))
                      .map((p) => (
                        <button
                          key={p.id}
                          onClick={() => select(p.id)}
                          aria-pressed={selected === p.id}
                          aria-label={p.id + " " + p.label}
                          title={pinInfo[p.role]}
                        >
                          {p.label.replace(/^IO/, "")}
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <div className="esp-foot">
        <span>
          {flat
            ? "Hướng nhìn từ trên · USB ở phía dưới"
            : "Kéo để xoay · Cuộn để thu phóng · Chọn chân trên bo"}
        </span>
        <a
          href="https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html"
          target="_blank"
          rel="noreferrer"
        >
          Tài liệu Espressif ↗
        </a>
      </div>
    </div>
  );
}
