"""Original EPU Lab parts. Blender -b --factory-startup -P tools/blender/iot_kit.py"""

import sys
from math import cos, pi, sin
from pathlib import Path

import bpy

root = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import kit_geometry as g
from kit_geometry import (
    black,
    box,
    chip,
    disc,
    gold,
    ink,
    label,
    mat,
    mesh,
    path,
    round_part,
    steel,
    tin,
)

kit = bpy.data.collections.new("EPU Lab")
scene = bpy.context.scene
scene.collection.children.link(kit)
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "MILLIMETERS"
plastic = mat("ABS", "fbf9f2", 0, 0.52)
wall = mat("Funnel", "a4afb6")
socket = mat("Contact", "28313b", 0.21)
navy = mat("Type", "324255")
red = mat("Positive", "d53140")
blue = mat("Ground", "1962cc")
pcb = mat("Soldermask", "1062b1", 0.18)
P = 2.54

# Recessed mouth, dark contact and light bevel. No individual objects per socket.
g.group = "bread"
holes = []


def hole(x, y):
    pts = [
        (x + a * r, y + b * r, z)
        for r, z in ((0.84, 0.024), (0.53, 0.015), (0.46, 0.012))
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    mesh(pts, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)], wall)
    mesh(pts[4:8], [(0, 1, 2, 3)], socket)
    holes.append((x, y))


box(0, 0, -8.6, 165.1, 54.6, 6.3, plastic, 1.1, 0.36, 4)
box(0, 0, -2.34, 164, 53.5, 0.26, wall)
for s in (-1, 1):
    box(0, s * 9.54, -2.2, 165.1, 14.65, 2.2, plastic, 0.31, 0.15)
    box(0, s * 22.07, -2.2, 165.1, 10.4, 2.2, plastic, 0.38, 0.14)
    for n in range(63):
        x = (n - 31) * P
        for k in range(5):
            hole(x, s * (1.5 + k) * P)
        if n == 0 or (n + 1) % 5 == 0 or n == 62:
            label(str(n + 1), x, s * 15.62, 0.02, 1.54, navy)
    for col in (-1, 1):
        for k, char in enumerate("FGHIJ" if s == 1 else "EDCBA"):
            label(char, col * 80.65, s * (1.5 + k) * P, 0.02, 1.68, navy)
    for k, (name, color) in enumerate((("-", blue), ("+", red))):
        y = s * (8 + k) * P
        for n in range(50):
            hole((n + n // 5 - 29.5) * P, y)
        box(0, y + s * (3 * k - 1.5), 0.016, 151.6, 0.32, 0.016, color)
        for col in (-1, 1):
            label(name, 78.7 * col, y, 0.02, 2.95, color)
assert len(set(holes)) == 830

# Axial metal leads, painted resistor with 4 bands, pitch of four holes.
g.group = "resistor"
body = mat("Ceramic", "e6bf8b")


def axial(a, b, r, m):
    ring = [
        (x, r * cos(i * pi / 10), 2.36 + r * sin(i * pi / 10))
        for x in (a, b)
        for i in range(20)
    ]
    mesh(
        ring,
        [(i, (i + 1) % 20, 20 + (i + 1) % 20, 20 + i) for i in range(20)]
        + [tuple(reversed(range(20))), tuple(range(20, 40))],
        m,
    )


axial(-5.08, 5.08, 0.27, steel)
axial(-2.87, 2.87, 1.09, body)
for s in (-1, 1):
    disc(s * 5.08, 0, -2, 0.27, 4.5, steel)
    axial(2.42 * s - 0.74, 2.42 * s + 0.74, 1.25, body)
for x, r, m in [
    (-2.26, 1.28, red),
    (-0.9, 1.12, red),
    (0.31, 1.12, mat("Brown", "773911")),
    (2.33, 1.28, gold),
]:
    axial(x - 0.23, x + 0.23, r, m)

g.group = "led"
for s in (-1, 1):
    box(s * 1.27, 0, -2, 0.51, 0.5, 8, steel)
    box(s * 0.9, 0, 5.8, 1.12, 0.56, 1.72, steel, 0.13)
disc(0, 0, 4.04, 0.48, 2.5, tin)
g.group = "lens"
lens = mat("Epoxy", "e11b2b", 0, 0.19)
round_part(
    0,
    0,
    [(3.52, 2.83), (3.8, 2.91), (4.4, 2.91), (4.6, 2.5), (9, 2.5)]
    + [
        (9 + 2.5 * sin(i * pi / 16), max(0.03, 2.5 * cos(i * pi / 16)))
        for i in range(1, 9)
    ],
    lens,
    32,
)

g.group = "button"
box(0, 0, 0.44, 6.08, 6.08, 3.2, black, 0.45, 0.19)
box(0, 0, 3.64, 6, 6, 0.35, steel, 0.58, 0.09)
for s in (-1, 1):
    for t in (-1, 1):
        box(2.54 * s, 3.81 * t, -2, 0.62, 0.49, 4, tin)
        box(2.54 * s, 3.08 * t, 1, 0.62, 1.71, 0.48, tin)
        disc(s * 2, t * 2, 3.97, 0.46, 0.28, black)
disc(0, 0, 3.96, 2, 0.22, chip, 28)
g.group = "cap"
round_part(
    0, 0, [(4, 1.7), (6.7, 1.7), (7, 1.48)], mat("Cap", "ff8310", 0.09, 0.26), 32
)
g.group = "buzzer"
for s in (-1, 1):
    disc(s * 3.81, 0, -2, 0.34, 3, tin)
round_part(
    0, 0, [(0.12, 6), (0.84, 6), (1, 5.78), (9.32, 5.78), (9.64, 5.49)], black, 48
)
disc(0, 0, 9.64, 1.53, 0.08, chip, 32)
disc(0, 0, 9.73, 1.22, 0.02, mat("Aperture", "030405"), 28)
label("+", -3.8, 0, 9.66, 2.5, ink)
label("EPU", 0, -3.73, 9.66, 1.34, ink)

g.group = "distance"
box(0, 10, 0, 45, 20, 1.47, pcb, 0.82, 0.11)
for s in (-1, 1):
    for y in (2, 18):
        disc(20.6 * s, y, 1.48, 1.02, 0.06, gold, 24)
        disc(20.6 * s, y, 1.54, 0.72, 0.04, black)
    x = s * 13
    round_part(
        x,
        10,
        [
            (1.47, 7.74),
            (1.94, 8),
            (12.76, 8),
            (13.23, 7.77),
            (13.23, 6.9),
            (12.9, 6.81),
        ],
        steel,
        48,
    )
    disc(x, 10, 12.92, 6.81, 0.08, socket, 48)
    disc(x, 10, 13, 5.72, 0.04, black, 48)
    for i in range(-9, 10):
        d = 2 * (6.72**2 - (i * 0.68) ** 2) ** 0.5
        box(x + i * 0.68, 10, 13.06, 0.094, d, 0.08, tin)
        box(x, 10 + i * 0.68, 13.11, d, 0.094, 0.08, tin)
box(0, 13.38, 1.5, 4.52, 7.98, 2.33, steel, 1.9, 0.34, 6)
label("HC-SR04", 0, 18.51, 1.51, 1.91)
box(0, 1.36, 1.49, 10.16, 2.52, 2.52, black)
for i, name in enumerate(["Vcc", "Trig", "Echo", "Gnd"]):
    x = (i - 1.5) * P
    box(x, -0.85, 2.27, 0.52, 7, 0.52, gold)
    label(name, x, 4.5, 1.54, 1.05, ink, pi / 2)
for s in (-1, 1):
    label("T" if s < 0 else "R", s * 5.5, 17.42, 1.54, 2.1)

g.group = "light"
box(0, 0, 0.95, 14, 30, 1.5, pcb, 0.87, 0.12)
box(0, -11.43, 2.47, 10.16, 2.54, 2.45, black)
for i, text in enumerate(["AO", "DO", "G", "V"]):
    x = (i - 1.5) * P
    box(x, -11.43, -2, 0.56, 0.56, 7, gold)
    label(text, x, -8.91, 2.48, 1.24)
box(-3, 1, 2.46, 3.76, 6.34, 1.42, chip, 0.18)
for s in (-1, 1):
    for i in range(4):
        box(-3 + 2.28 * s, -0.92 + 1.27 * i, 2.46, 1, 0.41, 0.57, tin)
box(3.14, 0, 2.46, 6, 6, 3.55, blue, 0.26, 0.12)
disc(3.14, 0, 6.01, 2.22, 0.86, ink, 24)
for a in [0, pi / 2]:
    box(3.14, 0, 6.89, 0.45, 3.41, 0.08, socket, angle=a + 0.32)
for x in [-4, 4]:
    box(x, -5, 2.47, 1.68, 2.73, 0.74, tin)
    box(x, -5, 3.21, 1.68, 1.64, 0.28, red if x < 0 else mat("Green", "3adc8a"))
    disc(x * 0.34, 9, 2.46, 0.29, 3.58, tin)
disc(0, 9, 5.42, 3.04, 1.78, mat("Sensor", "bb4c21"), 32)
disc(0, 9, 7.21, 2.81, 0.09, mat("LDR", "f7cb80"), 32)
path(
    [
        (-1.48, -1.84),
        (-1.48, 1.6),
        (-0.51, 1.6),
        (-0.51, -1.97),
        (0.51, -1.97),
        (0.51, 1.6),
        (1.48, 1.6),
        (1.48, -1.84),
    ],
    7.33,
    0.33,
    red,
)
label("LDR", 0, 13.22, 2.5, 1.92)
# The meander is relative to the photosensitive disc, not the PCB.
v = g.groups["light"][0]
for i, (x, y, z) in enumerate(v):
    if z >= 7.33:
        v[i] = (x, y + 9, z)
g.build(kit)
out = root / "frontend/public/models"
out.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(out / "epu-iot-kit.glb"),
    export_format="GLB",
    use_selection=True,
    export_animations=False,
    export_yup=True,
)
# Arrange the separate components for editing in Blender only.
for obj in kit.objects:
    x, y = {
        "bread": (0, 0),
        "distance": (-56, 37),
        "button": (-20, 46),
        "cap": (-20, 46),
        "light": (5, 47),
        "buzzer": (28, 46),
        "led": (46, 46),
        "lens": (46, 46),
        "resistor": (65, 46),
    }[obj.name]
    obj.location = (x * 0.001, y * 0.001, 0)
    obj.select_set(False)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            view = area.spaces.active
            view.clip_start = 0.0001
            view.region_3d.view_distance = 0.22
            view.region_3d.view_location = (0, 0.015, 0)
            view.overlay.show_overlays = False
            view.shading.color_type = "MATERIAL"
source = root / "hardware/iot-kit"
source.mkdir(parents=True, exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(source / "epu-iot-kit.blend"), compress=True)
