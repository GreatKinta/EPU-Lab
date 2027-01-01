"""Verify the web export independently with stock Python, no Blender required."""

import json
import math
import struct
from pathlib import Path

root = Path(__file__).resolve().parents[2]
asset = root / "frontend/public/models/esp32-devkitc-v4.glb"
payload = asset.read_bytes()
magic, version, size, length, kind = struct.unpack_from("<4sIII4s", payload)
assert (magic, version, size, kind) == (b"glTF", 2, len(payload), b"JSON")
data = json.loads(payload[20 : 20 + length])
pins = json.loads((root / "frontend/src/features/esp32Pins.json").read_text())
nodes = {node["name"]: node for node in data["nodes"]}
assert len(pins) == sum(name.startswith("PIN_") for name in nodes) == 38
assert not any(key in nodes for key in ("Studio", "Studio • floor", "Camera"))
assert not any("uri" in item for item in data["buffers"])
expected = {
    "J2": [
        None,
        None,
        36,
        39,
        34,
        35,
        32,
        33,
        25,
        26,
        27,
        14,
        12,
        None,
        13,
        9,
        10,
        11,
        None,
    ],
    "J3": [None, 23, 22, 1, 3, 21, None, 19, 18, 5, 17, 16, 4, 0, 2, 15, 8, 7, 6],
}
for header, values in expected.items():
    row = [pin for pin in pins if pin["id"].startswith(header)]
    assert [pin["gpio"] for pin in row] == values
    for index, pin in enumerate(row):
        assert pin["id"] == f"{header}_{index + 1:02}"
        node = nodes["PIN_" + pin["id"]]
        assert node["extras"]["label"] == pin["label"]
        xyz = [v * 1000 for v in node["translation"]]
        ref = [-12.7 if header == "J2" else 12.7, 1.52, (index - 9) * 2.54]
        assert math.dist(xyz, ref) < 0.001, pin
        if pin["gpio"] in range(6, 12):
            assert pin["role"] == "flash"
assert [p["id"] for p in pins if p["label"] == "GND"] == ["J2_14", "J3_01", "J3_07"]
board = data["meshes"][nodes["PCB"]["mesh"]]["primitives"][0]
accessor = data["accessors"][board["attributes"]["POSITION"]]
dimensions = [(hi - lo) * 1000 for hi, lo in zip(accessor["max"], accessor["min"])]
assert math.dist(dimensions, [27.94, 1.6, 48.26]) < 0.001, dimensions
count = sum(
    data["accessors"][p["indices"]]["count"] // 3
    for mesh in data["meshes"]
    for p in mesh["primitives"]
)
print(
    f"Verified 38 pin anchors, PCB geometry, {count} triangles, {len(payload):,} bytes."
)
