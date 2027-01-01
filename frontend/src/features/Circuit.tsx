import PartIcon from "./PartIcon";
import { samplePins, supportsSignal } from "./esp32";
import { isInput, controllerNames } from "./modules";
import { modelFor } from "./benchLayout";
import {
  ReactFlow,
  Handle,
  Position,
  Background,
  Controls,
  applyNodeChanges,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Button, Select } from "antd";
import { lazy, Suspense, useState, useCallback, useRef } from "react";
const Esp32Viewer = lazy(() => import("./Esp32Viewer"));
const Bench = lazy(() => import("./Bench"));
import { label, parts } from "./parts";
export { label, parts };
export type Lesson = {
  title: string;
  inputs: string[];
  outputs: string[];
  code: string;
};
export type Project = {
  title: string;
  lesson: number;
  code: string;
  python: string;
  generated: string;
  blocks?: any;
  nodes: Node[];
  pins: Record<string, number>;
  inputs: Record<string, number>;
  mode: string;
  trace: Record<string, number>[];
};
export const makeNode = (
  id: string,
  x: number,
  y: number,
  kind = id,
): Node => ({ id, type: "component", position: { x, y }, data: { kind } });
export function template(l: Lesson, index: number): Project {
  const ids = l.inputs.concat(l.outputs);
  return {
    title: l.title,
    lesson: index,
    mode: "Python",
    code: l.code,
    python: l.code,
    generated: l.code,
    trace: [],
    inputs: Object.fromEntries(
      l.inputs.map((k) => [k, k === "distance" ? 25 : 0]),
    ),
    pins: samplePins(l.inputs, l.outputs),
    nodes: [
      makeNode("board", 225, 55),
      ...ids.map((k, i) =>
        makeNode(
          k,
          i < l.inputs.length ? 10 : 445,
          25 + (i < l.inputs.length ? i : i - l.inputs.length) * 150,
        ),
      ),
    ],
  };
}
function Component({
  id,
  data,
  selected,
}: {
  id: string;
  data: any;
  selected: boolean;
}) {
  const board = id === "board";
  return (
    <div
      className={
        "chip " +
        (board ? "controller " : "") +
        (selected ? "selected " : "") +
        (data.value ? "lit" : "")
      }
    >
      {board ? (
        Array.from({ length: 32 }, (_, n) => (
          <Handle
            key={n}
            type="source"
            position={n < 16 ? Position.Left : Position.Right}
            id={String(n)}
            isConnectableStart={data.kind !== "board" || supportsSignal(n)}
            style={{
              top: 12 + (n % 16) * 14,
              opacity: data.kind === "board" && !supportsSignal(n) ? 0.18 : 1,
            }}
            title={"GPIO " + n}
          />
        ))
      ) : (
        <Handle
          type="target"
          position={data.input ? Position.Right : Position.Left}
        />
      )}
      {board ? (
        <>
          <b>{label(data.kind)}</b>
          <div className="processor">
            EPU
            <br />
            IoT
          </div>
          <small>{data.kind === "board" ? "ESP32" : "GPIO 0–31"}</small>
        </>
      ) : (
        <>
          <PartIcon kind={data.kind} value={Number(data.value || 0)} />
          <b>{label(data.kind)}</b>
          <small>
            {id} · {data.pin == null ? "Chưa nối" : "D" + data.pin}
          </small>
          <strong>{Number(Number(data.value || 0).toFixed(2))}</strong>
        </>
      )}
    </div>
  );
}
const nodeTypes = { component: Component };
export default function Circuit({
  p,
  change,
  values,
  dark,
  review,
  running,
  setInput,
}: {
  running: boolean;
  setInput: (id: string, value: number) => void;
  p: Project;
  change: (v: Partial<Project>) => void;
  values: Record<string, number>;
  dark: boolean;
  review: boolean;
}) {
  const diagram = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [selected, select] = useState("");
  const hasEsp32 = p.nodes.some(
    (n) => n.id === "board" && n.data.kind === "board",
  );
  const boardKind = String(
    p.nodes.find((n) => n.id === "board")?.data.kind ?? "",
  );
  const canRender = controllerNames.includes(boardKind);
  const input = (id: string) => Object.hasOwn(p.inputs, id);
  const [mode, display] = useState<"bench" | "pins" | "diagram">(() =>
    canRender &&
    p.nodes.every((n) => n.id === "board" || modelFor(String(n.data.kind)))
      ? "bench"
      : "diagram",
  );
  const [lost, warn] = useState(false);
  const fallback = useCallback(() => {
    display("diagram");
    warn(true);
  }, []);
  const inspect = mode === "pins" && hasEsp32;
  const bench = mode === "bench" && canRender;
  const signals = p.nodes
    .filter((n) => n.id !== "board")
    .map((n) => ({
      id: n.id,
      kind: String(n.data.kind),
      label: label(String(n.data.kind)),
      input: input(n.id),
      value:
        !input(n.id) && p.pins[n.id] == null
          ? 0
          : Number(
              (input(n.id) && n.id !== "clock"
                ? p.inputs[n.id]
                : values[n.id]) ?? 0,
            ),
    }));
  function remove(id: string) {
    if (
      review ||
      running ||
      id === "board" ||
      !signals.some((s) => s.id === id)
    )
      return;
    const inputs = { ...p.inputs },
      pins = { ...p.pins };
    delete inputs[id];
    delete pins[id];
    change({ inputs, pins, nodes: p.nodes.filter((n) => n.id !== id) });
    select("");
    diagram.current?.focus({ preventScroll: true });
  }
  function add(k: string) {
    if (["board", "uno", "pico"].includes(k)) {
      if (mode === "pins") display("bench");
      change({
        nodes: [
          ...p.nodes.filter((n) => n.id !== "board"),
          makeNode("board", 225, 55, k),
        ],
      });
      return;
    }
    let id = k,
      i = 1;
    while (p.nodes.some((n) => n.id === id)) id = k + ++i;
    const ins = isInput(k);
    select(id);
    change({
      nodes: [
        ...p.nodes,
        makeNode(
          id,
          ins ? 10 : 445,
          30 +
            150 *
              p.nodes.filter((n) => n.id !== "board" && input(n.id) === ins)
                .length,
          k,
        ),
      ],
      inputs: ins ? { ...p.inputs, [id]: k === "power" ? 1 : 0 } : p.inputs,
    });
  }
  function connect(id: string, pin: number) {
    if (review || (hasEsp32 && pin >= 0 && !supportsSignal(pin))) return;
    const pins = { ...p.pins };
    delete pins[id];
    if (pin >= 0 && Object.values(pins).includes(pin)) return;
    if (pin >= 0) pins[id] = pin;
    change({ pins });
  }
  return (
    <>
      <div className="labrow" ref={toolbar} tabIndex={-1}>
        {canRender && (
          <>
            <Button
              aria-pressed={bench}
              type={bench ? "primary" : "default"}
              onClick={() => {
                display("bench");
                warn(false);
              }}
            >
              Bàn 3D
            </Button>
            <Button
              aria-pressed={mode === "diagram"}
              type={mode === "diagram" ? "primary" : "default"}
              onClick={() => display("diagram")}
            >
              Mạch 2D
            </Button>
            {hasEsp32 && (
              <Button
                aria-pressed={inspect}
                type={inspect ? "primary" : "default"}
                onClick={() => display("pins")}
              >
                ESP32 3D
              </Button>
            )}
          </>
        )}
        {!inspect && !review && (
          <Select
            placeholder="Thêm linh kiện"
            showSearch={{ optionFilterProp: "label" }}
            style={{ width: 180 }}
            value={null}
            options={Object.entries(parts).map(([value, label]) => ({
              value,
              label,
            }))}
            onChange={(k: string | null) => {
              if (!k) return;
              add(k);
              // Leave the search field so that undo applies to the circuit.
              requestAnimationFrame(() => {
                const bar = toolbar.current;
                if (!bar || !bar.contains(document.activeElement)) return;
                const surface =
                  diagram.current ??
                  bar.parentElement?.querySelector<HTMLElement>(".kit-stage");
                (surface ?? bar).focus({ preventScroll: true });
              });
            }}
          />
        )}
        {mode === "diagram" &&
          !review &&
          selected &&
          selected !== "board" &&
          p.nodes.some((n) => n.id === selected) && (
            <>
              <span>{selected}</span>
              <Select
                style={{ width: 115 }}
                value={p.pins[selected] ?? -1}
                options={Array.from({ length: 33 }, (_, n) => ({
                  value: n - 1,
                  label: n ? "GPIO " + (n - 1) : "Ngắt dây",
                  disabled:
                    Object.values(p.pins).includes(n - 1) ||
                    (hasEsp32 && n > 0 && !supportsSignal(n - 1)),
                }))}
                onChange={(v) => connect(selected, v)}
              />
              <Button
                danger
                disabled={running}
                onClick={() => remove(selected)}
              >
                Xóa
              </Button>
            </>
          )}
      </div>
      {hasEsp32 &&
        Object.values(p.pins).some((pin) => !supportsSignal(pin)) && (
          <small role="status">
            Mạch cũ dùng GPIO không khả dụng trên ESP32. Hãy gán lại các chân{" "}
            {Array.from(
              new Set(
                Object.values(p.pins).filter((pin) => !supportsSignal(pin)),
              ),
            ).join(", ")}{" "}
            để khớp với mô hình.
          </small>
        )}
      {lost && mode === "diagram" && (
        <small role="status">
          Không tải được bàn 3D. Đã chuyển sang mạch 2D, dữ liệu vẫn được giữ.
        </small>
      )}
      {bench ? (
        <Suspense fallback="Đang tải bàn thực hành…">
          <Bench
            boardKind={boardKind}
            selected={selected}
            select={select}
            remove={review ? undefined : remove}
            signals={signals}
            pins={p.pins}
            running={running}
            input={review ? undefined : setInput}
            connect={review ? undefined : connect}
            fallback={fallback}
          />
        </Suspense>
      ) : inspect ? (
        <Suspense fallback="Đang tải mô hình…">
          <Esp32Viewer
            circuit={{
              signals,
              pins: p.pins,
              connect: review ? undefined : connect,
            }}
          />
        </Suspense>
      ) : (
        <>
          <div
            ref={diagram}
            style={{ height: 410 }}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (
                e.key === "Delete" &&
                !e.repeat &&
                !e.defaultPrevented &&
                !e.altKey &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.shiftKey &&
                selected &&
                !review &&
                !running
              ) {
                e.preventDefault();
                remove(selected);
              }
            }}
          >
            <ReactFlow
              fitView
              minZoom={0.08}
              colorMode={dark ? "dark" : "light"}
              nodeTypes={nodeTypes}
              deleteKeyCode={null}
              nodesDraggable={!review}
              nodesConnectable={!review}
              nodes={p.nodes.map((n) => ({
                ...n,
                selected: n.id === selected,
                data: {
                  ...n.data,
                  input: input(n.id),
                  value: values[n.id],
                  pin: p.pins[n.id],
                },
              }))}
              edges={Object.entries(p.pins).map(([id, n]) => ({
                id,
                source: "board",
                target: id,
                sourceHandle: String(n),
                animated: !!values[id],
                style: {
                  stroke: input(id) ? "#23a887" : "#df953a",
                  strokeWidth: 2,
                },
              }))}
              onNodesChange={(c) => {
                const moves = c.filter((x) => x.type === "position");
                if (moves.length)
                  change({ nodes: applyNodeChanges(moves, p.nodes) });
              }}
              onConnect={(c) => {
                if (c.target && c.source === "board")
                  connect(c.target, Number(c.sourceHandle));
              }}
              onNodeClick={(event, n) => {
                select(n.id);
                if (event.currentTarget instanceof HTMLElement)
                  event.currentTarget.focus({ preventScroll: true });
              }}
              onNodeDoubleClick={(_, n) => select(n.id)}
              onPaneClick={() => select("")}
              onEdgeDoubleClick={(_, e) => connect(e.id, -1)}
            >
              <Background gap={19} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          <small>
            Chọn linh kiện để gán GPIO hoặc kéo từ chân bo mạch. Nhấp đúp dây để
            ngắt.
          </small>
        </>
      )}
    </>
  );
}
