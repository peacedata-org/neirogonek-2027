"""Мандарины в 3D для страницы донатов: один, кило и ящик, без фона. Цвета и свет как у открытки (gift.py).
blender -b --factory-startup -P tools/art/tips.py -- ПАПКА [пробы], потом magick в app/web/tips/*.webp"""

import math
import random
import sys

import bpy
from mathutils import Vector

out, samples = (sys.argv[sys.argv.index("--") + 1 :] + ["192"])[:2]
COLOR = dict(mandarin="ff7d0f", leaf="0f8a4f", wood="d9985a", dark="a8683a", nail="6b4226")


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


def kilo():
    r = 0.62
    for x, y, leaf in ((-1.22, 0, 1), (0, -0.1, 0), (1.22, 0, 1), (-0.6, 1.0, 0), (0.6, 1.0, 0)):
        mandarin((x, y, r * 0.9), r, (random.uniform(-0.5, 0.3), random.uniform(-0.5, 0.5), random.uniform(-1, 1)), leaf)
    mandarin((-0.61, 0.35, r * 2.45), r, (0.25, -0.35, 2.6), False)
    mandarin((0.61, 0.35, r * 2.45), r, (0.2, 0.3, 0.2))
    mandarin((0, 0.45, r * 4.0), r, (0.1, -0.1, 0.4))


def crate():
    wide, deep, high = 5.4, 2.6, 1.75
    for k in range(3):
        z = 0.3 + k * 0.58
        box((0, -deep / 2, z), (wide, 0.13, 0.48), "wood", rot=(0, random.uniform(-0.008, 0.008), 0))
        box((0, deep / 2, z), (wide, 0.13, 0.48), "wood")
        for s in (-1, 1):
            box((s * wide / 2, 0, z), (0.13, deep, 0.48), "wood")
    for s in (-1, 1):
        box((s * (wide / 2 - 0.22), -deep / 2 - 0.12, high / 2), (0.42, 0.13, high + 0.1), "dark")
        for k in range(3):
            ball((s * (wide / 2 - 0.22), -deep / 2 - 0.19, 0.3 + k * 0.58), 0.055, "nail", (1, 0.5, 1))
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


render("one", one, 3.0, 1.05, (600, 600))
render("kilo", kilo, 4.2, 1.5, (600, 600))
render("crate", crate, 6.1, 1.35, (1200, 720), 12)
