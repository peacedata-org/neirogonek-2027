"""Подарок в 3D для открытки «Поделиться». Аркадий плоский, картонной фигурой внутри, остальное объёмное.
Зовёт его tools/art/gift.ts: blender -b -P tools/art/gift.py -- АРКАДИЙ.png КУДА.png [доля размера] [пробы] [цвета]"""

import math
import random
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
host, out, px, samples, paint = args + ["2", "256", "night,pink,white,pink"][len(args) - 2 :]
BACK, BOX, BAND, DOT = paint.split(",")
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

# Цвета эфира из app/web/air/palette.ts, остальное из рисунка Аркадия
COLOR = dict(
    yellow="f8fa00", pink="f237f0", ink="17161f", white="ffffff", mandarin="ff7d0f", leaf="0f8a4f",
    night="100f15",
)  # fmt: skip


def rgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1)


def material(name, h, rough=0.42, coat=0.25):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in {"Base Color": rgb(h), "Roughness": rough, "Coat Weight": coat, "Coat Roughness": 0.25}.items():
        b.inputs[k].default_value = v
    return m


M = {k: material(k, h) for k, h in COLOR.items()}


def backdrop(h):
    """Фон: в кадре чистый цвет, а на вещи отсвечивает вполсилы, иначе белое желтеет или розовеет"""
    m = material("floor", h, 0.9, 0)
    n, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    b.inputs["Specular IOR Level"].default_value = 0
    path, mix = n.nodes.new("ShaderNodeLightPath"), n.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    c = rgb(h)
    # Тёмный фон светом не делится, и коробка тускнеет: на вещи он отсвечивает как серый
    grey = max(sum(c[:3]) / 3, 0.6)
    mix.inputs[6].default_value = (*[v * 0.3 + grey * 0.7 for v in c[:3]], 1)
    mix.inputs[7].default_value = c
    n.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
    n.links.new(mix.outputs[2], b.inputs["Base Color"])
    glow = n.nodes.new("ShaderNodeMath")
    glow.operation = "MULTIPLY"
    glow.inputs[1].default_value = 0.1
    n.links.new(path.outputs["Is Camera Ray"], glow.inputs[0])
    n.links.new(glow.outputs[0], b.inputs["Emission Strength"])
    b.inputs["Emission Color"].default_value = c
    return m


M["floor"] = backdrop(COLOR[BACK])


def fin(o, m):
    o.data.materials.clear()
    o.data.materials.append(M[m])
    for p in getattr(o.data, "polygons", ()):
        p.use_smooth = True
    return o


def mesh(v, f, m, sub=0):
    me = bpy.data.meshes.new("m")
    me.from_pydata(v, [], f)
    me.update()
    o = bpy.data.objects.new("m", me)
    S.collection.objects.link(o)
    if sub:
        s = o.modifiers.new("s", "SUBSURF")
        s.levels = s.render_levels = sub
    return fin(o, m)


def ball(p, r, m, s=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=p, segments=64, ring_count=32, rotation=rot)
    o = bpy.context.object
    o.scale = s
    return fin(o, m)


def box(p, s, m, bev=0.08, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=p, rotation=rot)
    o = bpy.context.object
    o.scale = s
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new("b", "BEVEL")
    b.width = min(bev, min(s) * 0.48)
    b.segments = 6
    o.modifiers.new("n", "WEIGHTED_NORMAL")
    return fin(o, m)


def wire(pts, m, flat=1):
    """Мягкая колбаска по точкам (x, y, z, толщина)"""
    c = bpy.data.curves.new("c", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = 1
    c.bevel_resolution = 10
    c.resolution_u = 20
    c.use_fill_caps = True
    s = c.splines.new("NURBS")
    s.points.add(len(pts) - 1)
    s.use_endpoint_u = True
    s.order_u = min(4, len(pts))
    for q, p in zip(s.points, pts):
        q.co = (p[0], p[1], p[2], 1)
        q.radius = p[3]
    o = bpy.data.objects.new("w", c)
    S.collection.objects.link(o)
    c.materials.append(M[m])
    return o


def group(f, loc=(0, 0, 0), rot=(0, 0, 0), k=1):
    was = set(S.objects)
    f()
    bpy.context.view_layer.update()
    e = bpy.data.objects.new("e", None)
    S.collection.objects.link(e)
    for o in set(S.objects) - was - {e}:
        if not o.parent:
            o.parent = e
    e.location, e.rotation_euler, e.scale = loc, rot, (k, k, k)
    return e


def bow(m):
    """Бант: две пухлые петли, два хвоста и узел"""
    for s in (-1, 1):
        loop = [(0.0, 0.02), (0.35, 0.42), (0.95, 0.72), (1.38, 0.5), (1.3, 0.1), (0.8, -0.02), (0.3, 0.02), (0.0, 0.04)]
        wire([(s * x, 0, z, 0.15 if 0.2 < x else 0.1) for x, z in loop], m).scale = (1, 1.9, 1)
        wire([(s * 0.05, -0.1, 0.1, 0.12), (s * 0.4, -0.55, 0.12, 0.16), (s * 0.62, -0.95, 0.0, 0.17), (s * 0.7, -1.08, -0.28, 0.17)], m)
    ball((0, -0.08, 0.14), 0.27, m, (1, 1.1, 0.95))


def cutout(x, y, rim):
    """Аркадий из рисунка лендинга: светится ровно своими цветами. Кадр рисунка 480×600, край коробки на строке 424"""
    k = 0.0097
    left, top = x - 178 * k, rim + 424 * k
    o = mesh([(left, y, top - 600 * k), (left + 480 * k, y, top - 600 * k), (left + 480 * k, y, top), (left, y, top)], [(0, 1, 2, 3)], "white")
    uv = o.data.uv_layers.new()
    for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = c
    m = bpy.data.materials.new("host")
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    new = n.nodes.new
    pic, lit, gone, mix, end = (new(f"ShaderNode{t}") for t in ("TexImage", "Emission", "BsdfTransparent", "MixShader", "OutputMaterial"))
    pic.image = bpy.data.images.load(host)
    pic.extension = "CLIP"
    n.links.new(pic.outputs["Color"], lit.inputs["Color"])
    n.links.new(pic.outputs["Alpha"], mix.inputs[0])
    n.links.new(gone.outputs[0], mix.inputs[1])
    n.links.new(lit.outputs[0], mix.inputs[2])
    n.links.new(mix.outputs[0], end.inputs[0])
    o.data.materials.clear()
    o.data.materials.append(m)
    o.visible_diffuse = o.visible_glossy = False
    return top - 78 * k


def mandarin(p, r, turn):
    def f():
        ball((0, 0, 0), 1, "mandarin", (1, 1, 0.9))
        wire([(0, 0, 0.84, 0.06), (0.02, 0, 0.98, 0.05), (0.08, 0, 1.1, 0.045)], "leaf")
        ball((0.42, -0.08, 1.02), 0.4, "leaf", (1, 0.5, 0.14), (0.3, -0.35, 0.2))

    group(f, (p[0], p[1], r * 0.88), (0, 0, turn), r)


X, RIM = 2.95, 1.66

# Коробка: пол-лица внутри, лента крестом
box((X, 0, RIM / 2), (4.5, 2.9, RIM), BOX, 0.09)
box((X, 0, RIM / 2), (0.95, 2.98, RIM + 0.02), BAND, 0.05)
for y, w in ((-1.42, 4.8), (1.42, 4.8)):
    box((X, y, RIM), (w, 0.26, 0.42), BOX, 0.1)
for x in (-2.27, 2.27):
    box((X + x, 0, RIM), (0.26, 3.0, 0.42), BOX, 0.1)
box((X, -1.45, RIM), (0.97, 0.26, 0.45), BAND, 0.09)
# Внутри снег
for i in range(120):
    x, y = random.uniform(-2.05, 2.05), random.uniform(-1.2, 1.2)
    ball((X + x, y, RIM + random.uniform(-0.08, 0.05)), random.uniform(0.16, 0.25), "white")

crown = cutout(X - 0.3, 0.1, RIM)


# Крышка вместо шапки
def lid():
    box((0, 0, 0), (2.0, 1.8, 0.5), BOX, 0.09)
    box((0, 0, 0), (0.46, 1.86, 0.53), BAND, 0.06)
    box((0, 0, 0), (2.06, 0.46, 0.53), BAND, 0.06)
    group(lambda: bow(BAND), (0, -0.1, 0.24), (0, 0, 0), 0.86)


group(lid, (X - 0.26, 0.1, crown + 0.08), (0.06, 0.1, 0.2))

mandarin((0.35, -1.5), 0.5, 0.4)
mandarin((5.55, -1.75), 0.42, 2.4)
mandarin((-0.45, -0.6), 0.36, -0.7)

# Снежки и конфетти над коробкой
for x, z, r, m in ((1.0, 3.3, 0.16, "white"), (0.5, 2.75, 0.12, DOT), (1.05, 2.45, 0.09, "white"), (1.3, 5.55, 0.12, DOT), (4.75, 5.5, 0.12, "white"),
                   (5.5, 4.85, 0.15, DOT), (5.75, 3.6, 0.12, "white"), (-0.3, 5.75, 0.1, "white"), (5.75, 5.75, 0.1, "white")):  # fmt: skip
    ball((x, -0.4, z), r, m)

# Пол и стена одним листом цвета фона
R = 3.0
pts = [(-30, 0)] + [(6 + R * math.sin(t * math.pi / 24), R - R * math.cos(t * math.pi / 24)) for t in range(13)] + [(6 + R, 60)]
mesh([(x, y, z) for y, z in pts for x in (-80, 80)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(pts) - 1)], "floor")


def area(loc, size, e, tgt=(2, 0, 2.4)):
    light = bpy.data.lights.new("a", "AREA")
    light.size, light.energy = size, e
    o = bpy.data.objects.new("a", light)
    S.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


area((-7, -9, 11), 5, 1150)
area((9, -8, 6), 7, 320)
area((0, -3, 14), 9, 420)
S.world = bpy.data.worlds.new("w")
S.world.use_nodes = True
sky = S.world.node_tree.nodes["Background"].inputs
sky[0].default_value, sky[1].default_value = (1, 1, 1, 1), 0.55

# Ширина кадра 12,2 единицы, 1200×630
wide, tall, tilt = 12.2, 3.0, math.radians(6)
lens = bpy.data.cameras.new("c")
cam = bpy.data.objects.new("c", lens)
S.collection.objects.link(cam)
S.camera = cam
lens.sensor_fit, lens.sensor_width, lens.lens = "HORIZONTAL", 36, 85
far = wide * 85 / 36
cam.location = (0, -far * math.cos(tilt), tall + far * math.sin(tilt))
cam.rotation_euler = (math.pi / 2 - tilt, 0, 0)

r = S.render
r.engine = "CYCLES"
r.resolution_x, r.resolution_y = int(1200 * float(px)), int(630 * float(px))
r.filepath = out
S.view_settings.view_transform = "Standard"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
S.cycles.device = "GPU"
S.cycles.samples = int(samples)
S.cycles.use_denoising = True
S.cycles.denoiser = "OPENIMAGEDENOISE"
S.cycles.max_bounces = 6
bpy.ops.render.render(write_still=True)
