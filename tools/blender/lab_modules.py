"""Original low-poly assemblies for the rest of the EPU Lab catalogue."""

import sys
from math import cos, pi, sin
from pathlib import Path

import bpy

root = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).parent.resolve()))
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
    round_part,
    steel,
    tin,
)

kit = bpy.data.collections.new("EPU modules")
scene = bpy.context.scene
scene.collection.children.link(kit)
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "MILLIMETERS"
blue = mat("Blue FR4", "075ca4", 0.16)
green = mat("Emerald FR4", "08654a", 0.2)
red = mat("Red FR4", "b72435", 0.1)
orange = mat("Amber", "f89021")
sky = mat("Blue lens", "1e9ad2", 0.21, 0.22)
pale = mat("Frosted dome", "dde9ef", 0.02, 0.58)
carbon = mat("Display glass", "12313c", 0.16, 0.15)
ice = mat("LCD", "4cc5df")
rubber = mat("Housing", "303843", 0.08)
brass = mat("Tracks", "de9a43", 0.65)


def pcb(kind, w, h, n=3, m=blue):
    g.group = kind
    box(0, 0, 0.16, w, h, 1.45, m, 0.82, 0.12)
    for x in [-w / 2 + 2, w / 2 - 2]:
        disc(x, h / 2 - 2, 1.61, 1.28, 0.07, gold)
        disc(x, h / 2 - 2, 1.68, 0.88, 0.07, black)
    if n:
        box(0, -h / 2 + 1.7, 1.62, n * 2.54, 2.45, 2.14, black, 0.23)
        for i in range(n):
            x = (i - (n - 1) / 2) * 2.54
            box(x, -h / 2 + 1.7, -1, 0.57, 0.57, 5.6, gold)


def ic(x, y, w, h, n, z=1.6):
    box(x, y, z, w, h, 1.7, chip, 0.43, 0.14)
    for side in [-1, 1]:
        for i in range(n):
            box(
                x + side * (w / 2 + 0.5),
                y + (i - (n - 1) / 2) * min(2.54, h / n),
                z,
                1.52,
                0.57,
                0.69,
                tin,
            )
    disc(x - w / 2 + 1, y + h / 2 - 1, z + 1.71, 0.46, 0.04, rubber)


pcb("temp", 16, 29, 4, green)
box(0, 3, 1.65, 14.1, 19, 6.5, ink, 1, 0.2)
for y in range(7):
    for x in [-4.4, 0, 4.4]:
        box(x, 3 + y * 1.9 - 5.7, 8.16, 3.4, 1.02, 0.04, rubber, 0.17)
label("DHT22", 0, -8.27, 1.64, 2)
pcb("pir", 32, 24, 3, green)
for x in (-12, 12):
    box(x, -6, 1.62, 6, 6, 4, orange, 0.32)
round_part(
    0,
    1,
    [(1.65, 11), (3.1, 11)]
    + [(3.1 + 9 * sin(i * pi / 14), max(0.1, 10 * cos(i * pi / 14))) for i in range(8)],
    pale,
    20,
)
for i in range(1, 5):
    disc(0, 1, 3.12 + 9 * sin(i * pi / 14), 10 * cos(i * pi / 14) + 0.09, 0.17, ink, 24)
pcb("gas", 23, 33, 4)
disc(0, 4, 1.62, 9.55, 3, black, 32)
round_part(
    0,
    4,
    [(4.6, 9.25), (5, 9.55), (6, 9.55), (6, 8.5), (15, 8.5), (15.32, 8.12)],
    steel,
    40,
)
disc(0, 4, 15.34, 7.8, 0.08, chip, 40)
for i in range(-10, 11):
    d = 2 * (7.77**2 - (i * 0.7) ** 2) ** 0.5
    box(i * 0.7, 4, 15.43, 0.13, d, 0.08, tin)
    box(0, 4 + i * 0.7, 15.5, d, 0.13, 0.08, tin)
label("MQ-2", 0, -9, 1.64, 2.8)
pcb("water", 20, 48, 3, red)
for i in range(11):
    box((i - 5) * 1.55, 3 + i % 2 * 2, 1.65, 0.83, 30, 0.05, brass)
box(0, 19.65, 1.64, 16, 1, 0.05, gold)
box(0, -11.64, 1.64, 16, 1, 0.05, gold)
label("WATER", 0, -17, 1.66, 2.4)
pcb("reed", 16, 32, 3, green)
box(0, 3, 1.63, 3.3, 18, 3.1, sky, 1.44, 0.35)
box(0, 3, 4.74, 0.51, 18, 0.04, steel)
for s in (-1, 1):
    box(0, 3 + s * 9, 1.65, 1.4, 2, 2, tin)
label("REED", 0, -9, 1.63, 2)
g.group = "ds"
for i in (-1, 0, 1):
    box(i * 1.5, 0, -1, 0.43, 0.43, 7, tin)
disc(0, 0, 5, 2.54, 5, black, 24)
box(0, -1.8, 5, 4.53, 1.3, 5, chip, 0.26)
label("DS", 0, 0, 10.01, 1.7)
pcb("gyro", 21, 17, 8)
ic(0, 1.1, 5.8, 5.8, 6)
for s in (-1, 1):
    for i in range(4):
        box(6.2 * s, -2 + i * 1.61, 1.66, 2.1, 0.74, 0.68, tin)
label("MPU6050", 0, 6.23, 1.63, 1.95)
pcb("keypad", 33, 38, 8, black)
for i, char in enumerate("123A456B789C*0#D"):
    x, y = (i % 4 - 1.5) * 7.64, 13 - (i // 4) * 7.64
    box(
        x,
        y,
        1.65,
        6.8,
        6.8,
        2.95,
        red if i % 4 == 3 or i in (12, 14) else blue,
        0.97,
        0.36,
    )
    label(char, x, y, 4.63, 3.5)
g.group = "dip"
box(0, 0, 0, 21, 9.8, 4, red, 0.42, 0.16)
for i in range(8):
    x = (i - 3.5) * 2.54
    box(x, 0, 4, 1.71, 5, 0.08, black)
    box(x, (1 if i % 3 else -1), 4.08, 1.53, 2.62, 1.24, ink, 0.17)
    label(str(i + 1), x, -3.52, 4.03, 1.61)
    for s in (-1, 1):
        box(x, 3.81 * s, -1.7, 0.52, 0.46, 1.72, tin)
pcb("lcd", 80, 36, 16, green)
box(0, 1, 1.61, 72, 25, 4, black, 1.24, 0.48)
box(0, 1, 5.62, 65, 18, 0.52, carbon, 0.55)
for i in range(16):
    for j in (-1, 1):
        box((i - 7.5) * 3.86, 1 + j * 3.86, 6.15, 3.54, 6.6, 0.02, blue)
label("EPU LAB", 0, 4.75, 6.19, 5.8, ice)
g.group = "fan"
box(0, 0, 0.1, 35, 35, 4.2, rubber, 2, 0.48)
disc(0, 0, 4.32, 16.52, 0.48, black, 48)
for i in range(7):
    a = i * 2 * pi / 7
    box(
        cos(a) * 9.8,
        sin(a) * 9.8,
        4.86,
        11.55,
        5.84,
        1.65,
        sky,
        2.56,
        0.49,
        5,
        angle=a + 0.48,
    )
disc(0, 0, 5, 5.38, 2.1, chip, 32)
disc(0, 0, 7.1, 2.56, 0.24, tin, 24)
for x in [-14.62, 14.62]:
    for y in [-14.62, 14.62]:
        disc(x, y, 4.36, 1.72, 0.14, tin)
        disc(x, y, 4.51, 1.06, 0.04, black)
g.group = "pump"
round_part(0, 0, [(0, 9), (1, 10), (21, 10), (22, 9)], sky, 36)
disc(0, 0, 22, 10.25, 4, ink, 36)
disc(0, 0, 26, 3.65, 7, pale, 24)
disc(0, 0, 33, 2.28, 0.06, chip)
box(10, 0, 21, 16, 6, 5, ink, 2, 0.92)
label("PUMP", 0, 6.51, 26.1, 2.2, blue)
pcb("power", 26, 22, 2, black)
for i in (-1, 1):
    x = i * 5.7
    disc(x, 1.2, 1.65, 4.6, 6, red if i < 0 else rubber, 28)
    disc(x, 1.2, 7.65, 2.55, 0.35, steel)
    disc(x, 1.2, 8, 1.64, 0.09, black)
    label("+" if i < 0 else "-", x, -5.82, 1.65, 2.63)
for gate in ("and_gate", "or_gate", "not_gate", "xor_gate", "clock"):
    g.group = gate
    ic(0, 0, 7.66, 18, 7, 0)
    label(gate.split("_")[0].upper(), 0, -0.25, 1.73, 2.35, ink, pi / 2)
    label(
        {
            "and_gate": "08",
            "or_gate": "32",
            "not_gate": "04",
            "xor_gate": "86",
            "clock": "555",
        }[gate],
        0,
        -6.34,
        1.74,
        1.7,
    )
pcb("uno", 54, 69, 0, blue)
for s in [-1, 1]:
    for i in range(18):
        y = 22 - i * 2.54
        box(s * 24, y, 1.64, 2.57, 2.52, 7, black)
        box(s * 24, y, 8.65, 1.22, 1.22, 0.05, tin)
        box(s * 24, y, 8.71, 0.96, 0.96, 0.04, black)
box(-13, -28, 1.65, 12, 16, 11, steel, 1, 0.43)
box(15, -28, 1.65, 9, 14, 10, black, 1, 0.63)
ic(11, 3, 8.2, 36, 14)
ic(-13, -10, 6, 6, 6)
for i in range(2):
    disc(-15 + i * 7, 15, 1.65, 2.8, 5, tin, 24)
label("UNO", -9, 4, 1.68, 6)
label("DIGITAL", -19, 14, 1.68, 2.3, ink, pi / 2)
pcb("pico", 21, 51, 0, green)
for s in (-1, 1):
    for i in range(20):
        y = (i - 9.5) * 2.54
        disc(s * 8.89, y, 1.65, 0.94, 0.13, gold)
        disc(s * 8.89, y, 1.79, 0.52, 0.02, black)
ic(0, 0, 7.15, 7.15, 8)
box(0, -23, 1.65, 7.52, 6.43, 3.24, steel, 0.83, 0.22)
ic(0, 12, 4, 4, 4)
box(-3, -14, 1.65, 4, 4, 2.4, ink, 0.48)
label("PICO", 0, 19, 1.66, 3.56)
label("RP2040", 0, 0, 3.32, 1.72)
g.group="tone"
for side in (-1,1):disc(3.81*side,0,-2,.37,2.25,tin)
disc(0,0,0,6.3,7.75,black,36)
disc(0,0,7.76,6.1,.4,rubber,36)
disc(0,0,8.18,4.6,.05,brass,36)
disc(0,0,8.24,3.2,.06,pale,36)
disc(0,0,8.31,1.1,.04,black)
g.build(kit)
bpy.ops.export_scene.gltf(
    filepath=str(root / "frontend/public/models/epu-modules.glb"),
    export_format="GLB",
    use_selection=True,
    export_animations=False,
)
for i, obj in enumerate(kit.objects):
    obj.location = ((i % 5 - 2) * 0.09, (i // 5 - 1.5) * 0.08, 0)
    obj.select_set(False)
for screen in bpy.data.screens:
    for a in screen.areas:
        if a.type == "VIEW_3D":
            v = a.spaces.active
            v.clip_start = 0.0001
            v.region_3d.view_distance = 0.63
            v.shading.color_type = "MATERIAL"
            v.overlay.show_overlays = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(
    filepath=str(root / "hardware/iot-kit/epu-modules.blend"), compress=True
)
