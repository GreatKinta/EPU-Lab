"""Build the EPU Lab ESP32-DevKitC V4 (WROOM-32E) with Blender 5.3.

Run: blender -b --factory-startup -P tools/blender/esp32_devkitc.py
Add -- --render for the studio preview. All design values below are in mm.
Dimensions: https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf
Pin assignments: Espressif ESP32-DevKitC V4 User Guide, J2/J3.
"""

import json
import sys
from math import pi
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/public/models"
SOURCE = ROOT / "hardware/esp32-devkitc-v4"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE.mkdir(parents=True, exist_ok=True)
NAME = "esp32-devkitc-v4"
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "MILLIMETERS"
scene.render.use_file_extension = True
prefs = bpy.context.preferences.filepaths
prefs.save_version = 0
parts = bpy.data.collections.new("ESP32 • DevKitC V4")
scene.collection.children.link(parts)


sys.path.insert(0, str(Path(__file__).resolve().parent))
import kit_geometry as kit
from kit_geometry import (
    black,
    box,
    chip,
    disc,
    gold,
    green,
    ink,
    label,
    laser,
    mask,
    mat,
    passive,
    path,
    pcb,
    red,
    round_part,
    rubber,
    shell,
    steel,
    tin,
)

kit.group = "PCB"
# Origin at top of PCB, USB at -Y. The antenna projects beyond the main PCB.
box(0, 0, -1.6, 27.94, 48.26, 1.6, pcb, 1.05, 0.055, 6)
pin_rows = {
    "J2": "3V3 EN VP VN IO34 IO35 IO32 IO33 IO25 IO26 IO27 IO14 IO12 GND IO13 D2 D3 CMD 5V",
    "J3": "GND IO23 IO22 TX RX IO21 GND IO19 IO18 IO5 IO17 IO16 IO4 IO0 IO2 IO15 D1 D0 CLK",
}
aliases = {
    "VP": 36,
    "VN": 39,
    "TX": 1,
    "RX": 3,
    "D2": 9,
    "D3": 10,
    "CMD": 11,
    "D1": 8,
    "D0": 7,
    "CLK": 6,
}
anchors = []
for side, (header, names) in zip((-1, 1), pin_rows.items()):
    for i, name in enumerate(names.split()):
        x, y = side * 12.7, (9 - i) * 2.54
        ident = f"{header}_{i + 1:02}"
        gpio = int(name[2:]) if name.startswith("IO") else aliases.get(name)
        role = (
            "power"
            if name in ["3V3", "GND", "5V"]
            else "enable"
            if name == "EN"
            else "flash"
            if 6 <= gpio <= 11
            else "input"
            if gpio >= 34
            else "io"
        )
        anchors.append({"id": ident, "label": name, "gpio": gpio, "role": role})
        anchor = bpy.data.objects.new("PIN_" + ident, None)
        anchor.location = (x * 0.001, y * 0.001, 0.00152)
        anchor.empty_display_size = 0.0004
        anchor["label"] = name
        parts.objects.link(anchor)
        kit.group = "Headers " + header
        # Insulator, square through-pin and tapered tip, pads on both sides.
        box(x, y, -4.1, 2.52, 2.52, 2.5, black, 0.38, 0.1, 1)
        box(x, y, -10.0, 0.64, 0.64, 11.5, gold, bevel=0.17)
        disc(x, y, 0.003, 0.89, 0.035, tin)
        disc(x, y, -1.65, 0.85, 0.05, gold, 12)
        round_part(
            x, y, [(0.037, 0.83), (0.19, 0.67), (0.45, 0.49), (0.78, 0.44)], tin, 12
        )
        kit.group = "Silkscreen"
        label(
            name.removeprefix("IO"), side * 10.88, y, 0.043, 1.16, angle=pi / 2 * side
        )
        kit.group = "Signal routing"
        end_y = y * 0.66 + 5 if i < 13 else -10.5 - (i - 13) * 1.08
        path(
            [
                (x, y),
                (x - side * 0.95, y),
                (side * 9.6, y + (end_y - y) * 0.58),
                (side * 8.45, end_y),
            ],
            0.004,
            0.16,
            mask,
        )
        disc(side * 8.45, end_y, 0.005, 0.2, 0.014, mask, 10)
        disc(side * 8.45, end_y, 0.019, 0.1, 0.01, black, 10)
        path(
            [(x, y), (side * 10.4, y), (side * 8.4, y * 0.83), (side * 5.3, y * 0.83)],
            -1.62,
            0.17,
            mask,
        )
        disc(side * 5.3, y * 0.83, -1.635, 0.23, 0.017, tin, 10)
        disc(side * 5.3, y * 0.83, -1.642, 0.12, 0.01, black, 10)

kit.group = "Reverse"
label("ESP32-DevKitC V4", 0, 5, -1.65, 2.0, back=True)
label("ESP32-WROOM-32E", 0, 2.5, -1.65, 1.06, back=True)
label("EPU LAB   /   IoT", 0, -6, -1.65, 1.35, back=True)
kit.group = "WROOM substrate"
box(0, 17.4, 0.12, 18, 25.5, 0.85, green, 0.24, 0.06)
for side in [-1, 1]:
    for i in range(14):
        y = 22.63 - i * 1.27
        box(side * 9.1, y, 0.012, 1.75, 0.86, 0.1, tin)
        box(side * 8.96, y, 0.08, 0.34, 0.82, 0.87, tin, bevel=0.07)
        box(side * 8.7, y, 0.974, 0.58, 0.79, 0.035, gold)
    for i in range(5):
        x = side * (i + 0.5) * 1.27
        box(x, 4.61, 0.02, 0.85, 1.8, 0.1, tin)
        box(x, 4.7, 0.1, 0.85, 0.34, 0.89, tin, bevel=0.06)
        box(x, 4.99, 0.976, 0.8, 0.66, 0.038, gold)
kit.group = "RF antenna"
path(
    [
        (-6, 23.6),
        (-6, 29),
        (-3.6, 29),
        (-3.6, 26.2),
        (-1.2, 26.2),
        (-1.2, 29),
        (1.2, 29),
        (1.2, 26.2),
        (3.6, 26.2),
        (3.6, 29),
        (6, 29),
        (6, 25),
        (8.4, 25),
    ],
    0.976,
    0.48,
    gold,
)
path([(-8.2, 24), (-8.2, 29), (-6, 29)], 0.976, 0.47, gold)
kit.group = "RF shield"
box(0, 14.42, 1, 15.96, 17.5, 2.25, shell, 0.77, 0.2, 5)
box(0, 14.42, 0.98, 16.26, 17.8, 0.15, steel, 0.78, 0.04)
for side in (-1, 1):
    for y in [7.7, 11.5, 17.4, 21.2]:
        box(side * 7.99, y, 1.38, 0.05, 1.15, 0.68, laser)
kit.group = "Etched markings"
label("ESP32-WROOM-32E", 0, 20.84, 3.266, 1.42, laser)
label("Wi-Fi  +  Bluetooth", 0, 19.17, 3.266, 0.89, laser)
label("ESP32", 0, 15.66, 3.266, 3.25, laser)
label("2.4 GHz   /   802.11 b/g/n", 0, 13.57, 3.266, 0.76, laser)
label("ESPRESSIF", -2.75, 10.69, 3.266, 1.34, laser)
label("RF MODULE", -2.75, 9.15, 3.266, 0.89, laser)
label("EPU LAB    •    DEVKIT C    /    V4", 0, 7.12, 3.266, 0.74, laser)
for i in range(13):
    for j in range(13):
        if (i * 3 + j * 5 + i * j) % 7 < 3:
            box(2.6 + i * 0.32, 8.42 + j * 0.32, 3.256, 0.286, 0.286, 0.012, laser)

kit.group = "Regulator"
box(-1.1, -5, 0.16, 4.7, 6.5, 1.55, chip, 0.18, 0.09)
box(2.02, -5, 0.04, 2, 4.05, 0.29, steel, bevel=0.08)
for y in [-2.7, -5, -7.3]:
    box(-4.19, y, 0.05, 1.82, 0.85, 0.35, tin, bevel=0.07)
label("1117", -1.68, -5, 1.72, 1.27, laser, pi / 2)
label("3.3", -0.29, -5, 1.72, 1.15, laser, pi / 2)
kit.group = "USB UART"
box(0, -11.85, 0.1, 4.85, 4.85, 0.93, chip, 0.19, 0.09)
for i in range(7):
    for s in [-1, 1]:
        box(
            (i - 3) * 0.57, -11.85 + s * 2.53, 0.015, 0.29, 0.92, 0.26, tin, bevel=0.048
        )
        box(
            s * 2.53, -11.85 + (i - 3) * 0.57, 0.015, 0.92, 0.29, 0.26, tin, bevel=0.048
        )
disc(-1.85, -13.68, 1.035, 0.22, 0.02, laser)
label("CP2102", 0, -11.32, 1.047, 0.98, shell)
label("SILABS", 0, -12.46, 1.047, 0.72, shell)
kit.group = "Passives"
for x, y in [(-7.75, -3.13), (-5.63, -3.13), (-5.63, -6.77)]:
    passive(x, y, scale=1.46)
for y in [-5.47, -6.53, -7.59]:
    passive(-7.72, y, False, True, 0.9)
for x in [-5.24, -4.07, 4.07, 5.24]:
    for y in [-9.8, -13.82]:
        passive(x, y, True, True, 0.92)
for x in [-1.48, 0, 1.48]:
    passive(x, -16.1, scale=0.87)
for x in [-5.29, 5.29]:
    passive(x, -17.17, True, True)
for y in [-5, -12.46]:
    box(7.66, y, 0.04, 2.95, 1.41, 1.05, chip, 0.09, 0.05)
    for x, s in [(6.77, -1), (8.55, -1), (7.66, 1)]:
        box(x, y + s, 0.015, 0.55, 1, 0.35, tin, bevel=0.07)
for y in [-10.34, -12.31, -14.4]:
    passive(-7.72, y, True, True, 0.85)
passive(-4.76, -11.8, False, False, 0.83)
kit.group = "Power LED"
box(-5, -15.58, 0.02, 2.4, 0.98, 0.22, tin)
box(-5, -15.58, 0.24, 1.65, 1.07, 0.59, ink, 0.13, 0.06)
box(-5, -15.58, 0.83, 1.05, 0.8, 0.15, red, 0.09, 0.04)
kit.group = "Controls"
for x, name in [(-8, "EN"), (8, "BOOT")]:
    label(name, x, -15.82, 0.04, 1.23)
    for s in [-1, 1]:
        box(x, -20 + s * 2.57, 0.04, 1.39, 1.83, 0.29, tin, bevel=0.11)
    box(x, -20, 0.16, 3.48, 4.66, 1.22, black, 0.3, 0.08)
    box(x, -20, 1.37, 3.4, 4.48, 0.25, steel, 0.29, 0.07)
    for u in [-1, 1]:
        for v in [-1, 1]:
            disc(x + u * 1.22, -20 + v * 1.75, 1.61, 0.215, 0.15, black, 10)
    round_part(x, -20, [(1.6, 1.22), (2.03, 1.22), (2.14, 1.08)], rubber, 28)
kit.group = "Micro USB"
for x in [-3.6, 3.6]:
    for y in [-18.96, -22.4]:
        box(x, y, 0.018, 1.18, 1.8, 0.37, tin, 0.4, 0.09)
for i in range(-2, 3):
    box(i * 0.68, -18.73, 0.015, 0.36, 1.86, 0.22, tin, bevel=0.04)
box(0, -21.32, 0.19, 7.31, 5.19, 2.36, black, 0.22, 0.04)
for z in [0.26, 2.55]:
    box(0, -21.97, z, 7.49, 5.91, 0.22, steel, 0.16, 0.06)
for s in [-1, 1]:
    box(s * 3.68, -21.94, 0.43, 0.19, 5.87, 2.18, steel, bevel=0.045)
    box(s * 1.86, -22.18, 2.779, 0.81, 2.38, 0.026, laser, 0.22)
    box(s * 1.86, -22.52, 2.8, 0.61, 1.45, 0.09, tin, bevel=0.028)
    box(s * 2.17, -19.81, 2.78, 1.12, 0.53, 0.016, black)
box(0, -23.98, 1.43, 5.12, 1.56, 0.48, chip, bevel=0.09)
for i in range(-2, 3):
    box(i * 0.75, -24.25, 1.31, 0.37, 1.12, 0.17, gold, bevel=0.04)

kit.build(parts)
for obj in parts.objects:
    obj.select_set(True)
assert len(anchors) == 38 and len({a["id"] for a in anchors}) == 38
(ROOT / "frontend/src/features/esp32Pins.json").write_text(
    json.dumps(anchors, indent=2) + "\n", encoding="utf-8"
)
bpy.ops.export_scene.gltf(
    filepath=str(OUT / (NAME + ".glb")),
    export_format="GLB",
    use_selection=True,
    export_extras=True,
    export_animations=False,
    export_yup=True,
)
bpy.ops.object.select_all(action="DESELECT")


# Studio objects are excluded from the web export.
def aim(ob, pos, target=(0, 0.002, 0)):
    ob.location = pos
    ob.rotation_euler = (
        (Vector(target) - ob.location).to_track_quat("-Z", "Y").to_euler()
    )


cam = bpy.data.cameras.new("Studio")
camera = bpy.data.objects.new("Studio", cam)
scene.collection.objects.link(camera)
scene.camera = camera
cam.type = "ORTHO"
cam.ortho_scale = 0.078
cam.clip_start = 0.001
aim(camera, (0.065, -0.055, 0.117))
for i, (pos, power, size) in enumerate(
    [
        ((-0.03, -0.05, 0.085), 0.16, 0.057),
        ((0.06, 0.04, 0.04), 0.12, 0.065),
        ((-0.07, 0.065, 0.065), 0.14, 0.075),
        ((0.03, -0.09, 0.012), 0.06, 0.046),
    ]
):
    light = bpy.data.lights.new("Softbox " + str(i), "AREA")
    light.energy = power
    light.shape = "DISK"
    light.size = size
    ob = bpy.data.objects.new(light.name, light)
    scene.collection.objects.link(ob)
    aim(ob, pos)
scene.world = bpy.data.worlds.new("Studio")
scene.world.color = (0.38, 0.42, 0.5)
bpy.ops.mesh.primitive_plane_add(size=0.8, location=(0, 0, -0.0101))
floor = bpy.context.object
floor.name = "Studio • floor"
floor.data.materials.append(mat("Warm porcelain", "dbe3e8", 0, 0.78))
floor.hide_set(True)
scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = 1600
scene.render.resolution_y = 1280
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = "//preview.png"
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.clip_start = 0.0001
            space.region_3d.view_distance = 0.09
            space.region_3d.view_location = (0, 0.002, 0)
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.region_3d.view_perspective = "ORTHO"
            space.overlay.show_overlays = False
            space.shading.color_type = "MATERIAL"
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / (NAME + ".blend")), compress=True)
if "--render" in sys.argv:
    bpy.ops.render.render(write_still=True)
    # Orthographic projection with a documented 32 x 56 mm viewport for the
    # WebGL-free pin map. Centre is 2.8 mm above the origin on the board.
    camera.location = (0, 0.0028, 0.1)
    camera.rotation_euler = (0, 0, 0)
    cam.ortho_scale = 0.056
    floor.hide_render = True
    scene.render.film_transparent = True
    scene.render.resolution_x = 768
    scene.render.resolution_y = 1344
    scene.render.filepath = str(OUT / (NAME + "-top.png"))
    bpy.ops.render.render(write_still=True)
