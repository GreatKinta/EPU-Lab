"""Millimetre geometry shared by the EPU Lab Blender builders."""

import itertools
import math
from math import cos, pi, sin

import bpy


def mat(name, color, metal=0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    rgb = [int(color[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    m.diffuse_color = [
        v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb
    ] + [1]
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = m.diffuse_color
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return m


pcb = mat("Solder mask • graphite", "16242b", 0.18, 0.34)
mask = mat("Raised traces", "2a3d42", 0.31, 0.32)
green = mat("Module substrate", "123c39", 0.19)
ink = mat("Silkscreen", "f5f7e9", 0, 0.6)
black = mat("Header polymer", "101419", 0.04)
chip = mat("Moulded epoxy", "25282b", 0.04, 0.62)
tin = mat("Reflow solder", "bcc6cd", 0.81, 0.28)
shell = mat("Brushed nickel", "bfc7cb", 0.72, 0.41)
steel = mat("Port stainless", "ced3d2", 0.87, 0.23)
gold = mat("Plated contact", "e7b455", 0.78, 0.28)
laser = mat("Laser etching", "464e55", 0.28, 0.59)
tan = mat("MLCC ceramic", "ad764d")
red = mat("Power indicator", "f43c28", 0.08, 0.21)
rubber = mat("Button", "383b3e", 0, 0.6)
groups = {}
group = "PCB"


def mesh(vertices, faces, material):
    """Batch per subassembly to keep draw calls low, while retaining editable islands."""
    v, f, indices, mats = groups.setdefault(group, ([], [], [], []))
    if material not in mats:
        mats.append(material)
    offset = len(v)
    v.extend(vertices)
    f.extend(tuple(offset + i for i in face) for face in faces)
    indices.extend([mats.index(material)] * len(faces))


def profile(x, y, loops, material):
    n = len(loops[0][1])
    verts = [(x + dx, y + dy, z) for z, ring in loops for dx, dy in ring]
    faces = [tuple(reversed(range(n)))]
    for k in range(len(loops) - 1):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(range(len(verts) - n, len(verts))))
    mesh(verts, faces, material)


def box(x, y, bottom, w, h, depth, material, radius=0, bevel=0, steps=2, angle=0):
    def loop(inset):
        a, b = w / 2 - inset, h / 2 - inset
        r = max(0.001, min(radius - inset, a, b)) if radius else 0
        pts = []
        for k, (u, v) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for j in range(steps + 1 if r else 1):
                t = (k + j / steps) * pi / 2
                xx, yy = u * (a - r) + r * cos(t), v * (b - r) + r * sin(t)
                pts.append(
                    (
                        xx * cos(angle) - yy * sin(angle),
                        xx * sin(angle) + yy * cos(angle),
                    )
                )
        return pts

    base = loop(0)
    top = bottom + depth
    loops = [(bottom, base), (top, base)]
    if bevel:
        cap = loop(bevel)
        loops = [(bottom, cap), (bottom + bevel, base), (top - bevel, base), (top, cap)]
    profile(x, y, loops, material)


def round_part(x, y, levels, material, n=16):
    profile(
        x,
        y,
        [
            (z, [(r * cos(i * 2 * pi / n), r * sin(i * 2 * pi / n)) for i in range(n)])
            for z, r in levels
        ],
        material,
    )


def disc(x, y, z, r, d, m, n=16):
    round_part(x, y, [(z, r), (z + d, r)], m, n)


def path(points, z, width, m):
    for (x, y), (a, b) in itertools.pairwise(points):
        box(
            (x + a) / 2,
            (y + b) / 2,
            z,
            math.hypot(a - x, b - y) + width,
            width,
            0.012,
            m,
            angle=math.atan2(b - y, a - x),
        )


def label(s, x, y, z, size, m=ink, angle=0, back=False):
    data = bpy.data.curves.new("print", "FONT")
    data.body, data.size, data.resolution_u = s, size, 3
    data.align_x, data.align_y = "CENTER", "CENTER"
    obj = bpy.data.objects.new("print", data)
    bpy.context.scene.collection.objects.link(obj)
    geo = obj.to_mesh()
    verts = []
    for vertex in geo.vertices:
        u, v, _ = vertex.co
        u *= -1 if back else 1
        verts.append(
            (
                x + u * cos(angle) - v * sin(angle),
                y + u * sin(angle) + v * cos(angle),
                z,
            )
        )
    faces = [
        tuple(reversed(f.vertices)) if back else tuple(f.vertices) for f in geo.polygons
    ]
    mesh(verts, faces, m)
    obj.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(data)


def passive(x, y, vertical=True, resistor=False, scale=1):
    for off, length, m in [
        (0, 1.08, chip if resistor else tan),
        (-0.71, 0.42, tin),
        (0.71, 0.42, tin),
    ]:
        a, b = length * scale, 0.84 * scale
        if vertical:
            box(x, y + off * scale, 0, b, a, 0.48 * scale, m, bevel=0.04)
        else:
            box(x + off * scale, y, 0, a, b, 0.48 * scale, m, bevel=0.04)


def build(parts):
    for name, (verts, faces, indices, mats) in groups.items():
        geo = bpy.data.meshes.new(name)
        geo.from_pydata(
            [(x * 0.001, y * 0.001, z * 0.001) for x, y, z in verts], [], faces
        )
        for m in mats:
            geo.materials.append(m)
        geo.polygons.foreach_set("material_index", indices)
        geo.update()
        obj = bpy.data.objects.new(name, geo)
        parts.objects.link(obj)
        obj.select_set(True)
    groups.clear()
