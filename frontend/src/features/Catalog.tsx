import { useState, useEffect, useCallback, Suspense } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { StudioLight } from "./Esp32Scene";
import { SceneBoundary } from "./Esp32Viewer";
import ModuleMesh from "./ModuleMesh";
import {
  catalog,
  controllerNames,
  asset,
  kitParts,
  vendor,
  isInput,
} from "./modules";
import { label } from "./parts";
import { modelFor } from "./benchLayout";

import "./catalog.css";

function Orbit({ top }: { top: boolean }) {
  const { camera, gl, invalidate, size } = useThree();
  useEffect(() => {
    const orbit = new OrbitControls(camera, gl.domElement);
    camera.position.set(
      ...((top ? [0, 135, 0.02] : [56, 111, 100]) as [number, number, number]),
    );
    const fit = Math.min(size.width, size.height) / 93;
    orbit.minZoom = fit * 0.55;
    orbit.maxZoom = fit * 5;
    camera.zoom = fit;
    camera.updateProjectionMatrix();
    orbit.update();
    const draw = () => invalidate();
    orbit.addEventListener("change", draw);
    draw();
    return () => {
      orbit.removeEventListener("change", draw);
      orbit.dispose();
    };
  }, [camera, gl, invalidate, size, top]);
  return null;
}
function Loaded({ done }: { done: () => void }) {
  useEffect(() => {
    done();
  }, [done]);
  return null;
}
function canonical(id: string) {
  if (id === "humidity") return "temp";
  const type = modelFor(id);
  return type && type !== "module" ? type : id;
}
const typeOf = (id: string) =>
  controllerNames.includes(id)
    ? "Bo mạch"
    : id === "resistor" || id === "bread" || id === "power"
      ? "Phụ kiện"
      : isInput(id)
        ? "Đầu vào"
        : "Đầu ra";
export default function Catalog() {
  const raw = new URLSearchParams(location.search).get("part") ?? "board";
  const [item, set] = useState(() =>
    catalog.includes(canonical(raw)) ? canonical(raw) : "board",
  );
  const [search, filter] = useState("");
  const [variant, alt] = useState(false);
  const [top, rotate] = useState(false);
  const [busy, loading] = useState(true);
  const [lost, fail] = useState(false);
  const error = useCallback(() => fail(true), []);
  const done = useCallback(() => loading(false), []);
  const file = asset(item, variant);
  const ada = file.includes("/adafruit/");
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  const visible = catalog.filter((id) =>
    clean(
      [id, label(id), typeOf(id), vendor.includes(id) ? "Adafruit" : ""].join(
        " ",
      ),
    ).includes(clean(search.trim())),
  );
  useEffect(() => {
    if (visible.length && !visible.includes(item)) choose(visible[0]);
  }, [search]);
  function choose(id: string, other = false) {
    if (item === id && variant === other && !lost) return;
    loading(true);
    fail(false);
    set(id);
    alt(other);
    rotate(false);
    history.replaceState(null, "", "?part=" + id);
  }
  return (
    <main className="catalog">
      <header>
        <a href="/lab">EPU Lab</a>
        <span> /　Thư viện 3D</span>
        <a href="/models/lab">Bàn thực hành ↗</a>
      </header>
      <div className="catalog-grid">
        <aside>
          <h2>
            Linh kiện{" "}
            <small>
              {visible.length} / {catalog.length}
            </small>
          </h2>
          <input
            aria-label="Tìm linh kiện"
            placeholder="Tìm theo tên hoặc loại…"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <nav>
            {visible.map((k) => (
              <button
                key={k}
                data-kind={k}
                aria-pressed={item === k}
                onClick={() => choose(k)}
              >
                <img
                  src={"/models/thumbs/" + k + ".png"}
                  width="54"
                  height="54"
                  alt=""
                  loading="lazy"
                />
                <span>
                  {label(k)}
                  <small>{typeOf(k)}</small>
                </span>
              </button>
            ))}
            {!visible.length && <p>Không tìm thấy linh kiện</p>}
          </nav>
        </aside>
        <section>
          <h1>{label(item)}</h1>
          <div className="catalog-stage">
            {!lost ? (
              <SceneBoundary key={file} onLost={error}>
                <Canvas
                  orthographic
                  frameloop="demand"
                  dpr={[1, 1.6]}
                  camera={{ near: 0.01, far: 550, position: [56, 111, 100] }}
                >
                  <Orbit top={top} />
                  <StudioLight onLost={error} />
                  <Suspense fallback={null}>
                    <ModuleMesh
                      key={file + item}
                      kind={item}
                      limit={56}
                      center
                      variant={variant}
                    />
                    <Loaded key={item + file} done={done} />
                  </Suspense>
                </Canvas>
              </SceneBoundary>
            ) : (
              <div role="alert">
                Không tải được 3D.{" "}
                <button onClick={() => choose(item, variant)}>Thử lại</button>
              </div>
            )}
            {busy && !lost && <span role="status">Đang tải mô hình…</span>}
            <div className="catalog-tools">
              <button aria-pressed={!top} onClick={() => rotate(false)}>
                Phối cảnh
              </button>
              <button aria-pressed={top} onClick={() => rotate(true)}>
                Từ trên
              </button>
            </div>
          </div>
          <footer>
            <div>
              <b>{typeOf(item)}</b> ·{" "}
              {ada ? (
                <a
                  href="/models/adafruit/LICENSE.txt"
                  target="_blank"
                  rel="noreferrer"
                >
                  Adafruit · MIT
                </a>
              ) : (
                "EPU Lab · Blender"
              )}
            </div>
            {vendor.includes(item) && kitParts.includes(item) && (
              <button onClick={() => choose(item, !variant)}>
                {variant ? "Xem bản EPU" : "Xem bản Adafruit"}
              </button>
            )}
            <a href={file} download>
              {file.includes("epu-") ? "Tải bộ GLB" : "Tải GLB"} ↓
            </a>
          </footer>
          <p>
            Kéo để xoay, cuộn để phóng to. Kích thước hiển thị được điều chỉnh
            theo khung xem.
          </p>
        </section>
      </div>
    </main>
  );
}
