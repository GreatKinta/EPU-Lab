import * as B from "blockly";
import * as vi from "blockly/msg/vi";
import { useEffect, useRef } from "react";
B.setLocale(vi as any);
if (!B.Blocks.lab_set)
  B.defineBlocksWithJsonArray([
    {
      type: "lab_set",
      message0: "Đặt %1 bằng %2",
      args0: [
        { type: "field_input", name: "OUT", text: "led" },
        { type: "field_input", name: "EXPR", text: "distance < 10" },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: "#227760",
    },
    {
      type: "lab_if",
      message0: "Nếu %1 %2 %3 bật %4",
      args0: [
        { type: "field_input", name: "IN", text: "distance" },
        {
          type: "field_dropdown",
          name: "OP",
          options: ["<", ">", "==", "<=", ">="].map((x) => [x, x]),
        },
        { type: "field_number", name: "N", value: 10 },
        { type: "field_input", name: "OUT", text: "led" },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: "#395995",
    },
  ]);
export default function Blocks({
  initial,
  source,
  change,
}: {
  initial: any;
  source: string;
  change: (state: any, code: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const cb = useRef(change);
  cb.current = change;
  useEffect(() => {
    const w = B.inject(host.current!, {
      toolbox: {
        kind: "flyoutToolbox",
        contents: ["lab_set", "lab_if"].map((type) => ({
          kind: "block",
          type,
        })),
      },
      horizontalLayout: true,
      trashcan: false,
      scrollbars: true,
      zoom: {
        startScale: 0.75,
        controls: false,
        wheel: true,
        minScale: 0.35,
        maxScale: 1.5,
      },
      sounds: false,
      media: "/blockly/",
    });
    try {
      if (initial) B.serialization.workspaces.load(initial, w);
      else
        source
          .split("\n")
          .filter((line) => line.includes("="))
          .forEach((line, i) => {
            const b = w.newBlock("lab_set");
            let p = line.indexOf("=");
            b.setFieldValue(line.slice(0, p), "OUT");
            b.setFieldValue(line.slice(p + 1), "EXPR");
            b.initSvg();
            b.render();
            b.moveBy(15, 120 + 85 * i);
          });
    } catch {
      w.clear();
    }
    const sync = () => {
      let lines: string[] = [];
      for (let b of w.getTopBlocks(true)) {
        let cur: B.Block | null = b;
        while (cur) {
          const v = (key: string) => cur!.getFieldValue(key);
          lines.push(
            v("OUT") +
              " = " +
              (cur.type === "lab_if"
                ? v("IN") + " " + v("OP") + " " + v("N")
                : v("EXPR")),
          );
          cur = cur.getNextBlock();
        }
      }
      cb.current(B.serialization.workspaces.save(w), lines.join("\n"));
    };
    w.addChangeListener((e) => {
      if (!e.isUiEvent) sync();
    });
    const resize = new ResizeObserver(() => B.svgResize(w));
    resize.observe(host.current!);
    return () => {
      resize.disconnect();
      w.dispose();
    };
  }, []);
  return <div ref={host} style={{ height: 330 }} />;
}
