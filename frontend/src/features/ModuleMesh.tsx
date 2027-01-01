import { useMemo } from "react";
import * as T from "three";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { asset, kitURL, modulesURL } from "./modules";

// Keep immutable GLTFLoader cache data separate from each mounted instance.
export default function ModuleMesh({
  kind,
  limit,
  variant = false,
  center = false,
}: {
  kind: string;
  limit: number;
  variant?: boolean;
  center?: boolean;
}) {
  const url = asset(kind, variant);
  const file = useLoader(GLTFLoader, url);
  const instance = useMemo(() => {
    const holder = new T.Group();
    if (url === kitURL || url === modulesURL) {
      const pieces =
        kind === "led"
          ? ["led", "lens"]
          : kind === "button"
            ? ["button", "cap"]
            : [kind];
      pieces.forEach((name) => {
        const mesh = file.scene.getObjectByName(name);
        if (!mesh) throw Error("Thiếu mô hình " + kind);
        holder.add(mesh.clone());
      });
    } else {
      const source = file.scene.clone();
      if (url.includes("/adafruit/") && kind !== "button")
        source.rotation.x =
          ((["matrix", "oled"].includes(kind) ? 1 : -1) * Math.PI) / 2;
      holder.add(source);
    }
    const bounds = new T.Box3().setFromObject(holder, true);
    const size = bounds.getSize(new T.Vector3());
    const length = Math.max(size.x, size.y, size.z);
    if (!length || !Number.isFinite(length))
      throw Error("Mô hình không hợp lệ");
    const scale = limit / length;
    const pivot = bounds.getCenter(new T.Vector3());
    if (!center) pivot.y = bounds.min.y;
    holder.position.copy(pivot).multiplyScalar(-scale);
    holder.scale.setScalar(scale);
    holder.traverse((o) => {
      if (o instanceof T.Mesh) o.castShadow = true;
    });
    return holder;
  }, [kind, url, file, limit, center]);
  return <primitive object={instance} />;
}
