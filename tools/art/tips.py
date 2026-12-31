"""Мандарин и ящик в 3D для страницы донатов, без фона: полный и пустой, задняя и передняя стенки порознь. Пара с разрезанным мандарином для пульта. Цвета и свет как у открытки (gift.py).
blender -b --factory-startup -P tools/art/tips.py -- ПАПКА [пробы [картинка]], потом magick в app/web/tips/*.webp"""

import math
import random
import sys

import bmesh
import bpy
from mathutils import Vector

out, samples, only = [*(args := sys.argv[sys.argv.index("--") + 1 :]), *["192", ""][len(args) - 1 :]]
COLOR = dict(mandarin="ff7d0f", leaf="0f8a4f", wood="d9985a", dark="a8683a", nail="6b4226", pith="fff1d2", pulp="ff9a1f")


def rgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1)


def start():
    global S, M
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(7)
    S = bpy.context.scene
    M = {}
    for name, h in COLOR.items():
        M[name] = bpy.data.materials.new(name)
        M[name].use_nodes = True
        look = {"Base Color": rgb(h), "Roughness": 0.42, "Coat Weight": 0.25, "Coat Roughness": 0.25}
        for k, v in look.items():
            M[name].node_tree.nodes["Principled BSDF"].inputs[k].default_value = v


def fin(o, m):
    o.data.materials.clear()
    o.data.materials.append(M[m])
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def ball(p, r, m, s=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=p, segments=64, ring_count=32, rotation=rot)
    bpy.context.object.scale = s
    return fin(bpy.context.object, m)


def box(p, s, m, bev=0.05, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=p, rotation=rot)
    o = bpy.context.object
    o.scale = s
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new("b", "BEVEL")
    b.width, b.segments = min(bev, min(s) * 0.48), 6
    o.modifiers.new("n", "WEIGHTED_NORMAL")
    return fin(o, m)


def mandarin(p, r, rot=(0, 0, 0), leaf=True):
    was = set(S.objects)
    ball((0, 0, 0), 1, "mandarin", (1, 1, 0.9))
    if leaf:
        ball((0.03, 0, 0.96), 0.09, "leaf", (1, 1, 1.6))
        ball((0.42, -0.08, 1.02), 0.42, "leaf", (1, 0.5, 0.14), (0.3, -0.35, 0.2))
    else:
        ball((0, 0, 0.89), 0.1, "leaf", (1, 1, 0.25))
    bpy.context.view_layer.update()
    e = bpy.data.objects.new("e", None)
    S.collection.objects.link(e)
    for o in set(S.objects) - was - {e}:
        o.parent = e
    e.location, e.rotation_euler, e.scale = p, rot, (r, r, r)


def one():
    mandarin((0, 0, 0.9), 1, (0.12, 0.1, 0.3))


def half(p, r, rot):
    """Половинка срезом вверх: корка, белая кайма и десять долек"""
    was = set(S.objects)
    peel = ball((0, 0, 0), 1, "mandarin")
    me = bmesh.new()
    me.from_mesh(peel.data)
    bmesh.ops.delete(me, geom=[v for v in me.verts if v.co.z > 0.01], context="VERTS")
    me.to_mesh(peel.data)
    me.free()
    bpy.ops.mesh.primitive_cylinder_add(radius=0.95, depth=0.06, vertices=96)
    fin(bpy.context.object, "pith").modifiers.new("b", "BEVEL").width = 0.02
    bpy.ops.mesh.primitive_torus_add(major_radius=0.955, minor_radius=0.05, major_segments=96, minor_segments=24)
    fin(bpy.context.object, "mandarin")
    n = 10
    for k in range(n):
        mid, side = 2 * math.pi * k / n, math.pi / n
        rim = [(0.88, mid + side * t) for t in (-0.92, -0.5, 0, 0.5, 0.92)]
        flat = [(q * math.cos(a), q * math.sin(a)) for q, a in [(0.09, mid), *rim]]
        size = len(flat)
        mesh = bpy.data.meshes.new("s")
        sides = [(i, (i + 1) % size, size + (i + 1) % size, size + i) for i in range(size)]
        faces = [tuple(range(size))[::-1], tuple(range(size, 2 * size)), *sides]
        mesh.from_pydata([(x, y, z) for z in (0, 0.1) for x, y in flat], [], faces)
        o = bpy.data.objects.new("s", mesh)
        S.collection.objects.link(o)
        b = o.modifiers.new("b", "BEVEL")
        b.width, b.segments = 0.05, 5
        fin(o, "pulp")
    e = bpy.data.objects.new("e", None)
    S.collection.objects.link(e)
    for o in set(S.objects) - was - {e}:
        o.parent = e
    e.location, e.rotation_euler, e.scale = p, rot, (r, r, r)


def pair():
    mandarin((-0.62, 0.5, 0.95), 1, (0.12, -0.12, 0.3))
    half((0.72, -0.75, 0.72), 0.8, (1.12, 0.12, 0.25))


WIDE, DEEP, HIGH = 5.4, 2.6, 1.75


def back():
    """Пустой ящик без передней стенки: в него страница сыплет мандарины"""
    for k in range(3):
        z = 0.3 + k * 0.58
        box((0, DEEP / 2, z), (WIDE, 0.13, 0.48), "wood")
        for s in (-1, 1):
            box((s * WIDE / 2, 0, z), (0.13, DEEP, 0.48), "wood")
    box((0, 0, 0.05), (WIDE, DEEP, 0.08), "dark")


def front():
    wide, deep, high = WIDE, DEEP, HIGH
    for k in range(3):
        z = 0.3 + k * 0.58
        box((0, -deep / 2, z), (wide, 0.13, 0.48), "wood", rot=(0, random.uniform(-0.008, 0.008), 0))
    for s in (-1, 1):
        box((s * (wide / 2 - 0.22), -deep / 2 - 0.12, high / 2), (0.42, 0.13, high + 0.1), "dark")
        for k in range(3):
            ball((s * (wide / 2 - 0.22), -deep / 2 - 0.19, 0.3 + k * 0.58), 0.055, "nail", (1, 0.5, 1))


def crate():
    back()
    front()
    r = 0.6
    for row, (y, z) in enumerate(((-0.72, 1.5), (0.1, 1.85), (0.8, 2.1))):
        n = 5 - row % 2
        for i in range(n):
            x = (i - (n - 1) / 2) * 1.0 + random.uniform(-0.04, 0.04)
            turn = (random.uniform(-0.1, 0.7), random.uniform(-0.6, 0.6), random.uniform(-2, 2))
            mandarin((x, y, z + random.uniform(-0.06, 0.06)), r, turn, random.random() < 0.55)


def area(loc, size, e, tgt):
    light = bpy.data.lights.new("a", "AREA")
    light.size, light.energy = size, e
    o = bpy.data.objects.new("a", light)
    S.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


def render(name, draw, wide, middle, size, tilt=14):
    """wide: ширина кадра в единицах, middle: высота его середины"""
    start()
    draw()
    at = (0, 0, middle)
    area((-7, -9, 10), 5, 1050, at)
    area((9, -8, 5), 7, 380, at)
    area((0, -2, 12), 8, 380, at)
    S.world = bpy.data.worlds.new("w")
    S.world.use_nodes = True
    sky = S.world.node_tree.nodes["Background"].inputs
    sky[0].default_value, sky[1].default_value = (1, 1, 1, 1), 0.5
    lens = bpy.data.cameras.new("c")
    S.camera = bpy.data.objects.new("c", lens)
    S.collection.objects.link(S.camera)
    lens.sensor_fit, lens.sensor_width, lens.lens = "HORIZONTAL", 36, 85
    far, a = wide * 85 / 36, math.radians(tilt)
    S.camera.location = (0, -far * math.cos(a), middle + far * math.sin(a))
    S.camera.rotation_euler = (math.pi / 2 - a, 0, 0)
    r = S.render
    r.engine, r.film_transparent, r.filepath = "CYCLES", True, f"{out}/{name}.png"
    r.resolution_x, r.resolution_y = size
    r.image_settings.color_mode = "RGBA"
    S.view_settings.view_transform = "Standard"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    S.cycles.device, S.cycles.samples = "GPU", int(samples)
    S.cycles.use_denoising, S.cycles.denoiser, S.cycles.max_bounces = True, "OPENIMAGEDENOISE", 6
    bpy.ops.render.render(write_still=True)


SHOTS = {
    "one": (one, 3.0, 1.05, (600, 600)),
    "pair": (pair, 3.9, 0.95, (900, 700)),
    # Один кадр на троих: на странице слои ложатся точно друг на друга
    "crate": (crate, 6.1, 1.35, (1200, 720), 12),
    "back": (back, 6.1, 1.35, (1200, 720), 12),
    "front": (front, 6.1, 1.35, (1200, 720), 12),
}
for name, shot in SHOTS.items():
    if only in ("", name):
        render(name, *shot)
