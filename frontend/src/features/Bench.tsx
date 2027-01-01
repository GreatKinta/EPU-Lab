import {
  lazy,
  Suspense,
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { SceneBoundary } from "./Esp32Viewer";
import {
  layout,
  routable,
  modelFor,
  type Point,
  type Signal,
} from "./benchLayout";
import "./bench.css";
import { isDigital, vendor } from "./modules";
import { label } from "./parts";
import PartReferences from "./PartReferences";

const Scene = lazy(() => import("./BenchScene"));
type Props = {
  boardKind?: string;
  selected?: string;
  select?: (id: string) => void;
  remove?: (id: string) => void;
  signals: Signal[];
  pins: Record<string, number>;
  running: boolean;
  connect?: (id: string, pin: number) => void;
  input?: (id: string, value: number) => void;
  fallback: () => void;
};
export default function Bench({
  boardKind = "board",
  selected,
  select,
  remove,
  signals,
  pins,
  running,
  connect,
  input,
  fallback,
}: Props) {
  const esp = boardKind === "board";
  const options = esp
    ? routable
    : Array.from({ length: 32 }, (_, gpio) => ({ id: String(gpio), gpio }));
  const [demoFocus, setDemoFocus] = useState("");
  const focus = selected ?? demoFocus;
  const setFocus = select ?? setDemoFocus;
  const stage = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [popup, setPopup] = useState<{
    id: string;
    left: number;
    top: number;
  }>();
  useEffect(() => {
    if (!popup) return;
    const dismiss = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) setPopup(undefined);
    };
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [popup]);
  useEffect(() => {
    if (running || popup?.id !== focus) setPopup(undefined);
  }, [running, focus, popup]);
  const [pose, view] = useState<{ name: string; at?: Point }>({
    name: "angle",
  });
  const [wires, show] = useState(true);
  const [busy, loading] = useState(true);
  const [error, fail] = useState("");
  const loaded = useCallback(() => loading(false), []);
  const { slots, extra } = useMemo(() => layout(signals), [signals]);
  const target =
    signals.find((s) => s.id === focus) ??
    signals.find((s) => modelFor(s.kind));
  const item = slots.find((s) => s.id === target?.id);
  const explicit = target && target.id === focus;
  const choosePart = (id: string) => {
    setFocus(id);
    fail("");
    if (pose.at && id !== focus) view({ name: "angle" });
  };
  const context = (id: string, x: number, y: number) => {
    const rect = stage.current?.getBoundingClientRect();
    if (!rect || running || !remove) return;
    choosePart(id);
    setPopup({
      id,
      left: Math.max(6, Math.min(x - rect.left, rect.width - 214)),
      top: Math.max(6, Math.min(y - rect.top, rect.height - 100)),
    });
  };
  const deletePart = () => {
    if (!explicit || !remove || running) return;
    setPopup(undefined);
    fail("");
    if (pose.at) view({ name: "angle" });
    remove(target.id);
    stage.current?.focus({ preventScroll: true });
  };
  const choose = (pin: number) => {
    if (!target || !connect) return;
    const other = signals.find((s) => s.id !== target.id && pins[s.id] === pin);
    if (other) {
      fail("GPIO " + pin + " đang dùng cho " + other.label);
      return;
    }
    fail("");
    if (pins[target.id] !== pin) connect(target.id, pin);
  };
  const pick = (id: string) => {
    const s = signals.find((v) => v.id === id);
    choosePart(id);
    stage.current?.focus({ preventScroll: true });
    if (s?.input && isDigital(s.kind)) input?.(id, +!s.value);
  };
  return (
    <section
      className="kit"
      onKeyDown={(e) => {
        if (e.key === "Escape" && popup) {
          setPopup(undefined);
          stage.current?.focus({ preventScroll: true });
          return;
        }
        if (
          e.key !== "Delete" ||
          e.repeat ||
          e.defaultPrevented ||
          e.ctrlKey ||
          e.altKey ||
          e.metaKey ||
          e.shiftKey
        )
          return;
        if (
          !(e.target instanceof Element) ||
          !e.target.closest(".kit-stage, .kit-signals") ||
          !explicit ||
          !remove ||
          running
        )
          return;
        e.preventDefault();
        deletePart();
      }}
    >
      <div className="kit-stage" ref={stage} tabIndex={-1}>
        <SceneBoundary onLost={fallback}>
          <Suspense fallback={null}>
            <Scene
              boardKind={boardKind}
              slots={slots}
              signals={signals}
              pins={pins}
              selected={target?.id ?? ""}
              pose={pose}
              wires={wires}
              select={pick}
              context={remove && !running ? context : undefined}
              choose={choose}
              ready={loaded}
              onLost={fallback}
            />
          </Suspense>
        </SceneBoundary>
        {busy && (
          <div className="kit-wait" role="status">
            Đang lắp bàn thực hành…
          </div>
        )}
        {popup && explicit && popup.id === target.id && remove && !running && (
          <div
            className="kit-popup"
            ref={menu}
            style={{ left: popup.left, top: popup.top }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <strong>
              {target.label} · {target.id}
            </strong>
            <button onClick={deletePart}>
              Xóa linh kiện <kbd>Del</kbd>
            </button>
          </div>
        )}
        <div className="kit-info">
          <span className={running ? "live" : ""}>
            {running ? "Đang chạy" : "Đã dừng"}
          </span>
          <span>{esp ? "ESP32" : label(boardKind)} · 830 lỗ</span>
        </div>
        <div className="kit-nav">
          <button
            aria-pressed={pose.name === "angle"}
            onClick={() => view({ name: "angle" })}
          >
            Phối cảnh
          </button>
          <button
            aria-pressed={pose.name === "top"}
            onClick={() => view({ name: "top" })}
          >
            Từ trên
          </button>
          {item && (
            <button
              aria-pressed={pose.name === "focus"}
              onClick={() => view({ name: "focus", at: [item.x, 4, item.z] })}
            >
              Cận cảnh
            </button>
          )}
          <button aria-pressed={wires} onClick={() => show(!wires)}>
            {wires ? "Ẩn dây" : "Hiện dây"}
          </button>
        </div>
      </div>
      <div className="kit-signals">
        {signals.map((s) => (
          <button
            key={s.id}
            aria-pressed={s.id === target?.id}
            title={s.id}
            onClick={() => choosePart(s.id)}
            onContextMenu={(e) => {
              if (!remove || running) return;
              e.preventDefault();
              context(s.id, e.clientX, e.clientY);
            }}
          >
            <i className={s.input ? "in" : "out"} />
            {s.label}
            {signals.some(
              (other) => other.id !== s.id && other.label === s.label,
            ) && <code>{s.id}</code>}{" "}
            <b>
              {+s.value.toFixed(2)}
              {s.kind === "distance" || s.kind === "rear"
                ? " cm"
                : s.kind === "light"
                  ? " %"
                  : ""}
            </b>
          </button>
        ))}
      </div>
      {target && (
        <div className="kit-control">
          <label>
            {target.id}
            <select
              aria-label="Gán GPIO"
              value={pins[target.id] ?? -1}
              disabled={!connect}
              onChange={(e) => choose(Number(e.target.value))}
            >
              <option value={-1}>Ngắt dây</option>
              {pins[target.id] != null &&
                !options.some((p) => p.gpio === pins[target.id]) && (
                  <option value={pins[target.id]} disabled>
                    GPIO {pins[target.id]} · cũ
                  </option>
                )}
              {options.map((pin) => (
                <option
                  value={pin.gpio!}
                  key={pin.id}
                  disabled={signals.some(
                    (s) => s.id !== target.id && pins[s.id] === pin.gpio,
                  )}
                >
                  GPIO {pin.gpio}
                </option>
              ))}
            </select>
          </label>
          {isDigital(target.kind) && target.input && (
            <button
              className="kit-action"
              aria-pressed={!!target.value}
              disabled={!input}
              onClick={() => pick(target.id)}
            >
              {target.value ? "Nhả nút" : "Nhấn nút"}
            </button>
          )}
          {target.input &&
            item &&
            !isDigital(target.kind) &&
            target.kind !== "clock" && (
              <label>
                {item.model === "light"
                  ? "Ánh sáng"
                  : item.model === "distance"
                    ? "Khoảng cách"
                    : target.label}
                <input
                  disabled={!input}
                  aria-label={target.label}
                  type="range"
                  min={0}
                  max={100}
                  value={target.value}
                  onChange={(e) => input?.(target.id, Number(e.target.value))}
                />
              </label>
            )}
          {remove && (
            <button
              className="kit-remove"
              disabled={running || !explicit}
              title={
                running
                  ? "Dừng mô phỏng trước khi xóa"
                  : explicit
                    ? "Xóa " + target.id + " (Delete)"
                    : "Chọn linh kiện trên bàn hoặc trong danh sách"
              }
              onClick={deletePart}
            >
              Xóa linh kiện
            </button>
          )}
          {item?.model === "led" && <span>LED · 220 Ω</span>}
          {item?.model === "buzzer" && (
            <span>{target.value ? "Còi bật" : "Còi tắt"}</span>
          )}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {extra.length > 0 && (
        <div className="kit-hint">
          Chỉ hiện trên mạch 2D · {extra.join(", ")}
        </div>
      )}
      <div className="kit-hint">
        {!signals.length ? "Thêm linh kiện để bắt đầu. " : null}
        {remove &&
          signals.length > 0 &&
          (running
            ? "Dừng mô phỏng để xóa linh kiện. "
            : "Chọn linh kiện rồi nhấn Delete hoặc nhấp chuột phải để xóa. ")}
        {esp
          ? connect
            ? "Chọn tín hiệu rồi bấm chân ESP32 để gán GPIO. "
            : ""
          : "Bo này dùng cổng logic 0–31, dây không thể hiện chân vật lý. "}
        Dây minh họa tín hiệu logic, chưa mô phỏng nguồn và điện áp.
      </div>
      <div className="kit-links">
        <a
          href={
            "/models/catalog?part=" +
            encodeURIComponent(target?.kind ?? boardKind)
          }
          target="_blank"
          rel="noreferrer"
        >
          Thư viện linh kiện 3D ↗
        </a>
        {target && vendor.includes(target.kind) && item?.model === "module" && (
          <a
            href="/models/adafruit/LICENSE.txt"
            target="_blank"
            rel="noreferrer"
          >
            Adafruit · MIT
          </a>
        )}
      </div>
      <PartReferences
        initial={item?.model === "module" ? undefined : item?.model}
      />
    </section>
  );
}
