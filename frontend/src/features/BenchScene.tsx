import { Suspense, useEffect, useMemo } from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { StudioLight } from "./Esp32Scene";
import { boardPins, modelURL } from "./esp32";
import ModuleMesh from "./ModuleMesh";
import {
  pitch as p,
  controller,
  terminal,
  routable,
  ledColor,
  type Point,
  type Placement,
  type Signal,
} from "./benchLayout";

type Props = {
  boardKind: string;
  slots: Placement[];
  signals: Signal[];
  pins: Record<string, number>;
  selected: string;
  pose: { name: string; at?: Point };
  wires: boolean;
  select: (id: string) => void;
  context?: (id: string, x: number, y: number) => void;
  choose: (pin: number) => void;
  onLost: () => void;
  ready: () => void;
};
function View({ pose, rows }: Pick<Props, "pose"> & { rows: number }) {
  const { camera, gl, invalidate, size } = useThree();
  useEffect(() => {
    const ctrl = new OrbitControls(camera, gl.domElement);
    const focus = pose.at;
    const top = pose.name === "top";
    const fit = Math.min(
      size.width / (focus ? 64 : 187),
      size.height / (focus ? 55 : (top ? 80 : 102) + rows * 48),
    );
    ctrl.target.set(...(focus ?? ([0, 3, -rows * 22] as Point)));
    camera.position
      .set(
        ...((top
          ? [0, 210, 0.01]
          : focus
            ? [20, 125, 119]
            : [57, 155, 155]) as Point),
      )
      .add(ctrl.target);
    ctrl.minZoom = Math.min(size.width / 250, size.height / (160 + rows * 48));
    ctrl.maxZoom = Math.min(size.width / 22, size.height / 22);
    ctrl.maxPolarAngle = Math.PI * 0.49;
    camera.zoom = fit;
    camera.updateProjectionMatrix();
    ctrl.addEventListener("change", invalidateView);
    function invalidateView() {
      invalidate();
    }
    ctrl.update();
    invalidate();
    return () => {
      ctrl.removeEventListener("change", invalidateView);
      ctrl.dispose();
    };
  }, [pose, rows, camera, gl, invalidate, size.width, size.height]);
  return null;
}
function copy(scene: T.Object3D, name?: string) {
  const obj = (name ? scene.getObjectByName(name) : scene)?.clone();
  if (!obj) throw new Error("Thiếu chi tiết " + name);
  obj.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.castShadow = true;
      m.receiveShadow = name === "bread";
    }
  });
  return obj;
}
function Readout({ value }: { value: number }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 68;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#0e2733";
    ctx.fillRect(0, 0, 180, 68);
    ctx.textAlign = "center";
    ctx.fillStyle = "#6dfddd";
    ctx.font = "bold 49px monospace";
    ctx.fillText(String(+value.toFixed(1)), 90, 51, 168);
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }, [value]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, 15, 1]} rotation-x={-1.12}>
      <planeGeometry args={[16, 6]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
}
function Item({
  kit,
  part,
  slot,
  active,
  select,
  context,
}: {
  kit: T.Object3D;
  part: Signal;
  slot: Placement;
  active: boolean;
  select: Props["select"];
  context?: Props["context"];
}) {
  const { model, x, z } = slot;
  const body = useMemo(
    () => (model === "module" ? null : copy(kit, model)),
    [kit, model],
  );
  const addon = useMemo(
    () =>
      model === "led"
        ? copy(kit, "resistor")
        : model === "button"
          ? copy(kit, "cap")
          : null,
    [kit, model],
  );
  const lens = useMemo(
    () => (model === "led" ? copy(kit, "lens") : null),
    [kit, model],
  );
  const color = ledColor(part.kind);
  const on = !!part.value;
  const radius = {
    led: 5,
    button: 6,
    distance: 14,
    light: 10,
    buzzer: 7,
    module: 11.7,
  }[model];
  return (
    <group
      position={[x, 0, z]}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta < 5 && e.button === 0) select(part.id);
      }}
      onContextMenu={
        context &&
        ((e) => {
          e.stopPropagation();
          e.nativeEvent.preventDefault();
          context(part.id, e.clientX, e.clientY);
        })
      }
    >
      {slot.outside && (
        <mesh position={[0, -4, 0]} receiveShadow>
          <boxGeometry args={[49, 8, 39]} />
          <meshStandardMaterial color="#e2ecee" />
        </mesh>
      )}
      {body ? (
        <primitive
          object={body}
          scale={1000}
          position={model === "led" ? [1.5 * p, 0, 0] : [0, 0, 0]}
          rotation-x={model === "distance" ? 1.08 : 0}
        />
      ) : (
        <>
          <ModuleMesh
            kind={part.kind === "humidity" ? "temp" : part.kind}
            limit={21}
          />
          {["lcd", "oled", "digits", "clock", "matrix", "bar"].includes(
            part.kind,
          ) && <Readout value={part.value} />}
          <mesh position={[8, 0.45, -9]}>
            <sphereGeometry args={[1.16, 12, 8]} />
            <meshStandardMaterial
              color={on ? "#1ae88d" : "#46556b"}
              emissive={on ? "#16b46a" : "#000000"}
            />
          </mesh>
        </>
      )}
      {addon && (
        <primitive
          object={addon}
          scale={1000}
          position={model === "led" ? [-p, 0, -2 * p] : [0, on ? -1.45 : 0, 0]}
        />
      )}
      {lens && (
        <group position={[1.5 * p, 0, 0]}>
          <mesh geometry={(lens as T.Mesh).geometry} scale={1000} castShadow>
            <meshStandardMaterial
              color={on ? color : new T.Color(color).multiplyScalar(0.19)}
              roughness={0.21}
              transparent
              opacity={on ? 0.96 : 0.8}
              emissive={color}
              emissiveIntensity={on ? 3.5 : 0}
            />
          </mesh>
          {on && (
            <>
              <pointLight
                position={[0, 6, 0]}
                color={color}
                intensity={460}
                distance={24}
              />
              <mesh position={[0, 9.1, 0]}>
                <sphereGeometry args={[1.95, 24, 12]} />
                <meshBasicMaterial color="#ffefbb" toneMapped={false} />
              </mesh>
              <mesh position={[0, 8.4, 0]}>
                <sphereGeometry args={[4.55, 24, 12]} />
                <meshBasicMaterial
                  color={color}
                  transparent
                  opacity={0.22}
                  depthWrite={false}
                />
              </mesh>
            </>
          )}
        </group>
      )}
      {model === "buzzer" &&
        on &&
        [7.5, 9.3, 11.1].map((r, i) => (
          <mesh
            key={r}
            rotation-x={-Math.PI / 2}
            position={[0, 10 + i * 1.1, 0]}
          >
            <ringGeometry args={[r - 0.48, r, 48]} />
            <meshBasicMaterial color="#ff8000" side={T.DoubleSide} />
          </mesh>
        ))}
      {active && (
        <mesh
          position={[model === "led" ? 1.5 * p : 0, 0.18, 0]}
          rotation-x={-Math.PI / 2}
        >
          <ringGeometry args={[radius, radius + 0.63, 60]} />
          <meshBasicMaterial color="#009889" side={T.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}
function Wire({
  from,
  to,
  color,
  lift,
}: {
  from: Point;
  to: Point;
  color: string;
  lift: number;
}) {
  const path = useMemo(() => {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to);
    const mid = a.clone().lerp(b, 0.53);
    mid.y = lift;
    const long = Math.abs(a.x - b.x) > 25;
    if (long) mid.z = b.z > 5 ? 22 + (lift - 15) * 1.3 : b.z < -3 ? -17 : 16;
    else mid.z += a.z < 0 ? -4 : 4;
    return new T.CatmullRomCurve3([
      a,
      a.clone().add(new T.Vector3(0, 4, 0)),
      ...(long
        ? [
            new T.Vector3(a.x + 9, lift - 2, mid.z),
            mid,
            new T.Vector3(b.x - 6, lift * 0.65, mid.z),
          ]
        : [mid]),
      b.clone().add(new T.Vector3(0, 4, 0)),
      b,
    ]);
  }, [...from, ...to, lift]);
  return (
    <group>
      <mesh castShadow>
        <tubeGeometry args={[path, 36, 0.54, 8, false]} />
        <meshStandardMaterial color={color} roughness={0.58} />
      </mesh>
      {[from, to].map((pt, i) => (
        <mesh key={i} position={[pt[0], pt[1] + 1.45, pt[2]]} castShadow>
          <boxGeometry args={[1.63, 2.94, 1.63]} />
          <meshStandardMaterial color="#222e3a" />
        </mesh>
      ))}
    </group>
  );
}
function Contents({
  boardKind,
  slots,
  signals,
  pins,
  selected,
  wires,
  select,
  context,
  choose,
  ready,
}: Props) {
  const [esp, kit] = useLoader(GLTFLoader, [
    modelURL,
    "/models/epu-iot-kit.glb",
  ]);
  const board = useMemo(() => copy(esp.scene), [esp]);
  const bread = useMemo(() => copy(kit.scene, "bread"), [kit]);
  const anchors = useMemo(() => {
    const points = new Map<string, Point>();
    for (const pin of boardPins) {
      const pos = board.getObjectByName("PIN_" + pin.id)!.position;
      // Board USB faces left, its pins align with two 2.54 mm strips.
      points.set(pin.id, [
        controller[0] - pos.z * 1000,
        controller[1] + pos.y * 1000,
        controller[2] + pos.x * 1000,
      ]);
    }
    return points;
  }, [board]);
  useEffect(() => {
    ready();
  }, [ready]);
  return (
    <>
      <primitive object={bread} scale={1000} />
      {boardKind === "board" ? (
        <primitive
          object={board}
          position={controller}
          rotation-y={-Math.PI / 2}
          scale={1000}
        />
      ) : (
        <group position={[controller[0], 0.25, 0]} rotation-y={-Math.PI / 2}>
          <ModuleMesh kind={boardKind} limit={50} />
        </group>
      )}
      {boardKind === "board" &&
        routable.map((pin) => {
          const pos = anchors.get(pin.id)!;
          return (
            <group key={pin.id} position={pos}>
              <mesh
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.delta < 5) choose(pin.gpio!);
                }}
              >
                <cylinderGeometry args={[1.22, 1.22, 2, 12]} />
                <meshBasicMaterial visible={false} />
              </mesh>
              {pins[selected] === pin.gpio && (
                <mesh rotation-x={-Math.PI / 2} position={[0, 0.22, 0]}>
                  <torusGeometry args={[1.39, 0.32, 6, 24]} />
                  <meshBasicMaterial color="#0ce5bb" />
                </mesh>
              )}
            </group>
          );
        })}
      {slots.map((slot, i) => {
        const part = signals.find((s) => s.id === slot.id)!;
        const pin = routable.find((b) => b.gpio === pins[slot.id]);
        const end = terminal(slot);
        const num = pins[slot.id];
        const start =
          boardKind === "board"
            ? pin && anchors.get(pin.id)
            : num == null
              ? undefined
              : ([-65 + (num % 16) * p, 1, num < 16 ? -21 : 21] as Point);
        const { x, z, model } = slot;
        return (
          <group key={part.id}>
            <Item
              kit={kit.scene}
              part={part}
              slot={slot}
              active={selected === part.id}
              select={select}
              context={context}
            />
            {wires && start && (
              <>
                <Wire
                  from={start}
                  to={end}
                  lift={slot.outside ? 32 : 15 + i * 2.8}
                  color={
                    part.input
                      ? "#047dba"
                      : model === "buzzer"
                        ? "#733bc8"
                        : "#f07c0c"
                  }
                />
                {!slot.outside &&
                  boardKind === "board" &&
                  (model === "led" || model === "buzzer") && (
                    <Wire
                      from={[x + (model === "led" ? 2 : 1.5) * p, 0.1, z + p]}
                      to={rail(x + 2 * p)}
                      color="#263443"
                      lift={6}
                    />
                  )}
              </>
            )}
          </group>
        );
      })}
      {wires &&
        boardKind === "board" &&
        slots.some(
          (s) =>
            !s.outside &&
            pins[s.id] != null &&
            (s.model === "led" || s.model === "buzzer"),
        ) && (
          <Wire
            from={anchors.get("J3_07")!}
            to={rail(-42)}
            color="#263443"
            lift={12}
          />
        )}
    </>
  );
}
function rail(x: number): Point {
  const xs = Array.from(
    { length: 50 },
    (_, i) => (i + Math.floor(i / 5) - 29.5) * p,
  );
  return [
    xs.reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b)),
    0.08,
    8 * p,
  ];
}
export default function BenchScene(props: Props) {
  const supported = useMemo(() => {
    const probe = document.createElement("canvas").getContext("webgl2");
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!probe;
  }, []);
  useEffect(() => {
    if (!supported) props.onLost();
  }, [props.onLost, supported]);
  return supported ? (
    <Canvas
      orthographic
      shadows
      frameloop="demand"
      dpr={[1, 1.65]}
      camera={{ position: [57, 155, 155], near: 0.1, far: 600 }}
      gl={{ antialias: true, alpha: true }}
    >
      <StudioLight bench onLost={props.onLost} />
      <View
        pose={props.pose}
        rows={Math.ceil(props.slots.filter((s) => s.outside).length / 3)}
      />
      <Suspense fallback={null}>
        <Contents {...props} />
      </Suspense>
    </Canvas>
  ) : null;
}
