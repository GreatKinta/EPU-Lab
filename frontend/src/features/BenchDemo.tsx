import { useState, useCallback } from "react";
import { samplePins } from "./esp32";
import Bench from "./Bench";
import "./bench.css";

const lessons = [
  { title: "01 · Nút nhấn", input: "button", label: "Nút nhấn", initial: 0 },
  { title: "03 · Vật cản", input: "distance", label: "HC-SR04", initial: 25 },
  { title: "04 · Ánh sáng", input: "light", label: "Quang trở", initial: 45 },
];
function Example({ lesson }: { lesson: (typeof lessons)[number] }) {
  const [value, set] = useState(lesson.initial);
  const { input, label } = lesson;
  const outputs = input === "distance" ? ["led", "buzzer"] : ["led"];
  const [pins, update] = useState(() => samplePins([input], outputs));
  const active =
    pins[input] != null &&
    (input === "button" ? !!value : value < (input === "distance" ? 10 : 30));
  const [lost, warn] = useState(false);
  const fallback = useCallback(() => warn(true), []);
  if (lost)
    return (
      <p>
        Trình duyệt không tải được 3D.{" "}
        <a href="/models/esp32">Tra cứu sơ đồ chân ESP32</a>
      </p>
    );
  return (
    <Bench
      pins={pins}
      signals={[
        { kind: input, id: input, label, value, input: true },
        ...outputs.map((id) => ({
          kind: id,
          id,
          label: id === "led" ? "LED" : "Còi",
          input: false,
          value: Number(active && pins[id] != null),
        })),
      ]}
      running
      input={(_, v) => set(v)}
      connect={(id, pin) =>
        update((old) => {
          const next = { ...old };
          if (pin < 0) delete next[id];
          else next[id] = pin;
          return next;
        })
      }
      fallback={fallback}
    />
  );
}
export default function BenchDemo() {
  const [n, change] = useState(0);
  return (
    <main className="kit-demo">
      <header>
        <strong>EPU Lab · Bàn thực hành 3D</strong>
        <nav>
          {lessons.map((l, i) => (
            <button
              key={l.input}
              aria-pressed={n === i}
              onClick={() => change(i)}
            >
              {l.title}
            </button>
          ))}
        </nav>
      </header>
      <Example key={n} lesson={lessons[n]} />
      <footer>
        <span>Chạy thử trên trình duyệt · Không lưu</span>
        <a href="/models/catalog">Thư viện 3D</a>
        <a href="/models/esp32">Tra cứu 38 chân</a>
        <a href="/lab">Mở phòng Lab Python →</a>
      </footer>
    </main>
  );
}
