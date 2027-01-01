import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution";
import Worker from "monaco-editor/esm/vs/editor/editor.worker?worker";
(self as any).MonacoEnvironment = { getWorker: () => new Worker() };
loader.config({ monaco: monaco as any });
export default function LabEditor({
  code,
  change,
}: {
  code: string;
  change: (s: string) => void;
}) {
  return (
    <Editor
      language="python"
      theme="vs-dark"
      height="245px"
      value={code}
      onChange={(v) => change(v || "")}
      options={{
        minimap: { enabled: false },
        fontSize: 14,
        automaticLayout: true,
        wordWrap: "on",
        scrollBeyondLastLine: false,
      }}
    />
  );
}
