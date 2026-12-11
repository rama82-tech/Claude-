"""Cars authored in Blender: body, cabin, lights and four wheel pivots (wheelN > wheelNspin).
Dimensions come from build/blender/vehicle-types.json (dumped from src/entities/vehicleTypes.js).
Origin is the chassis centre; +z is forward. Output: build/blender/<type>.glb"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from lib import reset, material, box, cylinder_x, export_glb, join, load_json, hex_rgb, OUT, g

types = load_json('build/blender/vehicle-types.json')
for name, s in types.items():
    reset()
    h = s['half']
    paint = material('paint', hex_rgb(s['color']), 0.35, 0.4)
    glass = material('glass', [0.11, 0.15, 0.2], 0.15, 0.6)
    head = material('headlight', [1, 0.95, 0.75], 0.3, 0, emissive=[0.9, 0.85, 0.55])
    tail = material('taillight', [0.67, 0.07, 0.07], 0.3, 0, emissive=[0.4, 0, 0])
    tire = material('tire', [0.08, 0.08, 0.1], 0.9)
    trim = material('trim', [0.05, 0.05, 0.06], 0.5, 0.3)

    body = box('body', (0, -h['y'] * 0.1, 0), (h['x'] * 2, h['y'] * 1.4, h['z'] * 2), paint, bevel=0.12)
    cab = box('cabin', (0, h['y'] * 0.6 + s['cabin']['h'] / 2 - 0.05, s['cabin']['back']), (h['x'] * 1.8, s['cabin']['h'], s['cabin']['len']), glass, bevel=0.1)
    parts = [body, cab]
    for x in (-0.6, 0.6):
        parts.append(box(f'head{x}', (x * h['x'], 0, h['z'] + 0.01), (0.28, 0.14, 0.05), head))
        parts.append(box(f'tail{x}', (x * h['x'], 0, -h['z'] - 0.01), (0.28, 0.12, 0.05), tail))
    parts.append(box('bumperF', (0, -h['y'] * 0.55, h['z'] + 0.02), (h['x'] * 2.02, 0.12, 0.1), trim, bevel=0.03))
    parts.append(box('bumperR', (0, -h['y'] * 0.55, -h['z'] - 0.02), (h['x'] * 2.02, 0.12, 0.1), trim, bevel=0.03))
    # body keeps its original material slots: join keeps per-object materials
    mesh = join(parts, 'body')

    for i in range(4):
        pivot = bpy.data.objects.new(f'wheel{i}', None)
        bpy.context.collection.objects.link(pivot)
        w = cylinder_x(f'wheel{i}spin', s['radius'], 0.28, tire)
        w.parent = pivot
    export_glb(os.path.join(OUT, f'{name}.glb'))
