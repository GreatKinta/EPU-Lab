import { useState } from "react";
import type { Model } from "./benchLayout";
const models = [
  {
    id: "led",
    name: "LED 5 mm",
    author: "PwLDev",
    url: "https://sketchfab.com/3d-models/5mm-led-a043871283c948a48e7ad2b6a70096f3",
    links: [
      {
        title: "LED 5 màu",
        url: "https://www.innerscene.com/tools/library/3d-parts/5-mm-through-hole-leds-red-green-blue-yellow-and-white-ee768a6e",
      },
    ],
  },
  {
    id: "button",
    name: "Nút nhấn Omron",
    author: "Jamie Hamel-Smith",
    url: "https://sketchfab.com/3d-models/omron-b3f-tactile-switch-with-circular-cap-8b17f8f7a61948d8918661869da61e0a",
    links: [
      {
        title: "Nút nhấn 6 mm",
        url: "https://www.innerscene.com/tools/library/3d-parts/tactile-switches-6-x-6-heights-4-3-5-7-and-9-5-mm-d1485d2c",
      },
    ],
  },
  {
    id: "distance",
    name: "HC-SR04",
    author: "peddintiudaykiran176",
    url: "https://sketchfab.com/3d-models/hc-sr04-e8a6adcef8fd4f45bf27b8d7718ed489",
    links: [
      {
        title: "Siêu âm 4 chân",
        url: "https://www.innerscene.com/tools/library/3d-parts/ultrasonic-distance-sensor-module-6fb62cc4",
      },
      {
        title: "HC-SR04 (STEP)",
        url: "https://www.innerscene.com/tools/library/3d-parts/hc-sr04-ultrasonic-module-6c2aeced",
      },
    ],
  },
  {
    id: "buzzer",
    name: "Mô-đun còi",
    author: "Cristian.Cunha",
    url: "https://sketchfab.com/3d-models/arduino-module-buzzer-e5890a29eaec43ba93de8a5100275632",
    links: [
      {
        title: "Còi 12 mm",
        url: "https://www.innerscene.com/tools/library/3d-parts/buzzer-magnetic-transducer-12-mm-tht-47dd96c3",
      },
    ],
  },
  {
    id: "light",
    name: "Bộ linh kiện có quang trở",
    author: "acumuhammed281",
    url: "https://sketchfab.com/3d-models/circiut-kit-d22af1f4b2f448eaba7a1e687f691ad9",
    links: [
      {
        title: "Mô-đun LDR",
        url: "https://www.innerscene.com/tools/library/3d-parts/light-sensor-module-with-5-mm-light-dependent-resistor-cfcfab69",
      },
    ],
  },
  {
    id: "bread",
    name: "Breadboard",
    author: "VirtualUniversity",
    url: "https://sketchfab.com/3d-models/breadboard-49f5ff2407f14b8da36e00d25cffa26d",
    links: [
      {
        title: "Breadboard trống",
        url: "https://www.innerscene.com/tools/library/3d-parts/830-point-breadboard-3c211feb",
      },
      {
        title: "Bàn có dây",
        url: "https://www.innerscene.com/tools/library/3d-parts/830-point-breadboard-with-jumper-wires-9016eb5c",
      },
    ],
  },
  {
    id: "board",
    name: "ESP32 WROOM",
    author: "TER1Z",
    url: "https://sketchfab.com/3d-models/esp32-wroom-fd714190aacc4e3f9c26b8d7e27807fc",
    links: [
      {
        title: "ESP32 38 chân",
        url: "https://www.innerscene.com/tools/library/3d-parts/esp32-dev-board-38-pins-f5d579c0",
      },
      {
        title: "DevKitC (STEP)",
        url: "https://www.innerscene.com/tools/library/3d-parts/esp32-devkitc-v4-layout-1ab70892",
      },
    ],
  },
  {
    id: "resistor",
    name: "Bộ linh kiện có điện trở",
    author: "literallylara",
    url: "https://sketchfab.com/3d-models/cc0-set-of-electronic-components-f4cb777b4ea3490587008e24b61bcf75",
    links: [
      {
        title: "Điện trở 220 Ω",
        url: "https://www.innerscene.com/tools/library/3d-parts/through-hole-resistor-220-ohm-1-4-w-carbon-film-4-band-ea743ce4",
      },
    ],
  },
  {
    id: "sonar",
    name: "HC-SR04 bản nhẹ",
    author: "muhaiminalthaf",
    url: "https://sketchfab.com/3d-models/ultrasonic-hcsr04-ea54745f054146db845603cce2bb165b",
    links: [
      {
        title: "HC-SR04 (STEP)",
        url: "https://www.innerscene.com/tools/library/3d-parts/hc-sr04-ultrasonic-module-6c2aeced",
      },
    ],
  },
];
export default function PartReferences({ initial }: { initial?: Model }) {
  const [open, toggle] = useState(false);
  const [chosen, select] = useState("");
  const part = models.find((s) => s.id === (chosen || initial)) ?? models[5];
  const uid = part.url.slice(-32);
  return (
    <details
      className="kit-sources"
      onToggle={(e) => {
        toggle(e.currentTarget.open);
        if (!e.currentTarget.open) select("");
      }}
    >
      <summary>Mẫu 3D tham khảo · Sketchfab và Innerscene</summary>
      {open && (
        <>
          <select
            aria-label="Mẫu tham khảo"
            value={part.id}
            onChange={(e) => select(e.target.value)}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <iframe
            key={uid}
            title={"Sketchfab · " + part.name}
            src={"https://sketchfab.com/models/" + uid + "/embed"}
            allowFullScreen
            referrerPolicy="no-referrer"
          />
          <div>
            <a href={part.url} target="_blank" rel="noreferrer">
              {part.name} ↗
            </a>{" "}
            · {part.author} ·{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY
            </a>
          </div>
          <div>
            Innerscene ·{" "}
            {part.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
                {l.title} ↗{" "}
              </a>
            ))}
          </div>
          <div className="kit-hint">
            Mẫu gốc trực tuyến dùng để đối chiếu. Mạch đang chạy dùng linh kiện
            Blender của EPU Lab.
          </div>
        </>
      )}
    </details>
  );
}
