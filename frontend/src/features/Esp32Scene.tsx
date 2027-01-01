import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { boardPins, modelURL } from "./esp32";

type SceneProps = {
  selected: string;
  select: (id: string) => void;
  pose: { name: string; zoom: number };
  onLost: () => void;
  loaded: () => void;
};

export function StudioLight({
  onLost,
  bench = false,
}: Pick<SceneProps, "onLost"> & { bench?: boolean }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const element = gl.domElement;
    element.addEventListener("webglcontextlost", onLost);
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(room, 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = bench ? 0.59 : 0.85;
    room.dispose();
    pmrem.dispose();
    invalidate();
    return () => {
      element.removeEventListener("webglcontextlost", onLost);
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene, invalidate, onLost, bench]);
  return (
    <>
      <hemisphereLight args={["#f7fcff", "#b0c0cc", 0.65]} />
      <directionalLight
        position={bench ? [-65, 156, 74] : [-28, 95, 36]}
        intensity={bench ? 1.16 : 1.65}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={bench ? -102 : -42}
        shadow-camera-right={bench ? 102 : 42}
        shadow-camera-top={bench ? 102 : 42}
        shadow-camera-bottom={bench ? -102 : -42}
        shadow-camera-near={2}
        shadow-camera-far={bench ? 320 : 170}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[50, 30, -60]} intensity={1.05} />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, bench ? -8.68 : -10.04, 0]}
        receiveShadow
      >
        <planeGeometry args={bench ? [240, 160] : [96, 96]} />
        <shadowMaterial
          color="#153442"
          transparent
          opacity={0.16}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

function Camera({ pose }: Pick<SceneProps, "pose">) {
  const { camera, gl, invalidate, size } = useThree();
  const orbit = useRef<OrbitControls | null>(null);
  useEffect(() => {
    const control = new OrbitControls(camera, gl.domElement);
    control.enableDamping = false;
    control.target.set(0, 0, -2.7);
    control.addEventListener("change", invalidateScene);
    function invalidateScene() {
      invalidate();
    }
    orbit.current = control;
    return () => {
      control.removeEventListener("change", invalidateScene);
      control.dispose();
      orbit.current = null;
    };
  }, [camera, gl, invalidate]);
  useEffect(() => {
    const control = orbit.current!;
    if (pose.name === "top") camera.position.set(0, 110, -2.69);
    else if (pose.name === "bottom") camera.position.set(0, -110, -2.71);
    else camera.position.set(66, 99, 66);
    control.target.set(0, 0, -2.7);
    const fit = Math.min(size.width / 68, size.height / 73);
    control.minZoom = fit * 0.55;
    control.maxZoom = fit * 6;
    camera.zoom = fit * pose.zoom * (pose.name === "angle" ? 1.15 : 1);
    camera.updateProjectionMatrix();
    control.update();
    invalidate();
  }, [pose, camera, invalidate, size.width, size.height]);
  return null;
}

function Board({
  selected,
  select,
  loaded,
}: Pick<SceneProps, "selected" | "select" | "loaded">) {
  const gltf = useLoader(GLTFLoader, modelURL);
  const board = useMemo(() => {
    const clone = gltf.scene.clone();
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.castShadow = true;
    });
    return clone;
  }, [gltf]);
  const pins = useMemo(
    () =>
      boardPins.map((pin) => {
        const anchor = board.getObjectByName("PIN_" + pin.id);
        if (!anchor) throw new Error("Thiếu chân " + pin.id);
        return {
          id: pin.id,
          pos: anchor.position.clone().multiplyScalar(1000),
        };
      }),
    [board],
  );
  const chosen = pins.find((p) => p.id === selected)!.pos;
  useEffect(() => {
    loaded();
  }, [loaded]);
  return (
    <>
      <primitive object={board} scale={1000} />
      {pins.map((pin) => (
        <mesh
          key={pin.id}
          position={[pin.pos.x, -4.2, pin.pos.z]}
          onClick={(e) => {
            e.stopPropagation();
            if (e.delta < 5) select(pin.id);
          }}
        >
          <cylinderGeometry args={[1.22, 1.22, 12.4, 8]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
      {[chosen.y + 0.4, -10.2].map((y) => (
        <mesh
          key={y}
          position={[chosen.x, y, chosen.z]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[1.16, 0.25, 8, 32]} />
          <meshBasicMaterial color="#00f2bf" />
        </mesh>
      ))}
    </>
  );
}

export default function Esp32Scene(props: SceneProps) {
  const supported = useMemo(() => {
    const probe = document.createElement("canvas").getContext("webgl2");
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(probe);
  }, []);
  if (!supported) return <Lost onLost={props.onLost} />;
  return (
    <Canvas
      orthographic
      shadows
      frameloop="demand"
      dpr={[1, 1.75]}
      camera={{ position: [66, 99, 66], near: 0.1, far: 500 }}
      gl={{ antialias: true, alpha: true }}
    >
      <Camera pose={props.pose} />
      <StudioLight onLost={props.onLost} />
      <Suspense fallback={null}>
        <Board {...props} />
      </Suspense>
    </Canvas>
  );
}

function Lost({ onLost }: Pick<SceneProps, "onLost">) {
  useEffect(() => onLost(), [onLost]);
  return null;
}
