"""Convert the downloaded Adafruit STEP models with cadquery-ocp-novtk 8.0.1.2."""

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.collections import (
    IndexedDataMap_TCollection_AsciiString_TCollection_AsciiString,
    Sequence_TDF_Label,
)
from OCP.Message import Message_ProgressRange
from OCP.RWGltf import RWGltf_CafWriter
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TCollection import TCollection_AsciiString, TCollection_ExtendedString
from OCP.TDocStd import TDocStd_Document
from OCP.XCAFDoc import XCAFDoc_DocumentTool

here = Path(__file__).resolve().parents[1]
dest = here / "frontend/public/models/adafruit"
src = here / "output/iot3d/ada"
src.mkdir(parents=True, exist_ok=True)
dest.mkdir(parents=True, exist_ok=True)


def convert(path, target):
    doc = TDocStd_Document(TCollection_ExtendedString("XmlXCAF"))
    reader = STEPCAFControl_Reader()
    reader.ReadFile(str(path))
    assert reader.Transfer(doc)
    tool = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    roots = Sequence_TDF_Label()
    tool.GetFreeShapes(roots)
    assert roots.Length()
    for i in range(1, roots.Length() + 1):
        shape = tool.GetShape_s(roots.Value(i))
        BRepMesh_IncrementalMesh(shape, 0.15, False, 0.43, True)
    writer = RWGltf_CafWriter(TCollection_AsciiString(str(target)), True)
    writer.SetMergeFaces(True)
    assert writer.Perform(
        doc,
        IndexedDataMap_TCollection_AsciiString_TCollection_AsciiString(),
        Message_ProgressRange(),
    )
    print(path.name, target.stat().st_size, flush=True)


for item in json.loads((dest / "sources.json").read_text()):
    key = item["kind"]
    path = src / ("LICENSE" if key == "LICENSE" else key + ".step")
    if path.exists():
        data = path.read_bytes()
    else:
        data = subprocess.check_output(
            [
                "curl",
                "--fail",
                "--location",
                "--max-time",
                "90",
                "--retry",
                "2",
                item["url"],
            ]
        )
    blob = b"blob " + str(len(data)).encode() + b"\0" + data
    if hashlib.sha1(blob).hexdigest() != item["sha"]:
        raise ValueError(f"Git blob ID mismatch for {path}")
    if not path.exists():
        path.write_bytes(data)
    if key == "LICENSE":
        shutil.copyfile(path, dest / "LICENSE.txt")
    else:
        convert(path, dest / (key + ".glb"))
