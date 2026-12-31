"""
Renders each game's lobby tile in 3D with Blender (Cycles): a full scene (a glowing backdrop with light rays and
sparkles, the game's own 3D pieces) under its name in big bevelled gold letters. Every model comes from
render-symbols.py and render-casino.py, so the tiles match the games and all of the art is our own. The fonts are
free (SIL OFL / Apache) and live in scripts/fonts. (Fonts drawn from overlapping shapes, such as Bungee and Alfa
Slab, bevel into slivers, so titles use Titan One, Luckiest Guy and Abril Fatface; Bungee is kept for the small
kicker lines.)

    blender --background --python scripts/render-tiles.py -- <out-dir> [GAME_CODE ...]

Then scripts/pack-tiles.py writes them to assets/tiles/ (app) and frontend/public/art/tiles/ (website).
"""
import bpy, math, os, random, sys
from mathutils import Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
_source = open(os.path.join(HERE, 'render-casino.py')).read()
exec(_source[:_source.index('\nCASINO = {')], globals())

FONTS = os.path.join(HERE, 'fonts')
FACE = {'titan': 'TitanOne-Regular.ttf', 'lucky': 'LuckiestGuy-Regular.ttf',
        'bungee': 'Bungee-Regular.ttf', 'abril': 'AbrilFatface-Regular.ttf'}
W, H = 6.0, 5.0          # the tile, in scene units on the z=0 plane (6:5, like the lobby's tiles)
PX = 960                 # render width; height follows the tile's shape


# ---------------------------------------------------------------- scene
def stage(width=W, height=H, px=PX):
    reset()
    scene = bpy.context.scene
    scene.render.film_transparent = False
    scene.render.resolution_x, scene.render.resolution_y = px, round(px * height / width)
    scene.cycles.samples = 128
    cam = scene.camera
    cam.data.lens = 50; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    # Looking down at the tile from in front and a little below, so the pieces and the letters show their depth.
    cam.location = (0, -1.5, width * 50 / 36); cam.rotation_euler = (math.atan(1.5 / (width * 50 / 36)), 0, 0)
    # Bloom on whatever glows (the fire, the rays' hot centre, the sparkles), as a casino sign does.
    bloom(.45)


def bloom(strength):
    """A fog glow over the render, adding the glare at {strength} (0 none, 1 full). Blender 4 kept the compositor in
    scene.node_tree with the glare's settings as properties (its mix of -1..1 is strength - 1); Blender 5 keeps it in a
    compositing node group with the settings as inputs. Called again, it changes the strength of the existing glow."""
    scene = bpy.context.scene
    if hasattr(scene, 'node_tree'):
        scene.use_nodes = True; nt = scene.node_tree
        glare = nt.nodes.get('Glare')
        if glare is None:
            glare = nt.nodes.new('CompositorNodeGlare'); glare.glare_type = 'FOG_GLOW'; glare.quality = 'HIGH'; glare.threshold = 1.15; glare.size = 8
            nt.links.new(nt.nodes['Render Layers'].outputs['Image'], glare.inputs['Image']); nt.links.new(glare.outputs['Image'], nt.nodes['Composite'].inputs['Image'])
        glare.mix = strength - 1
        return
    nt = scene.compositing_node_group
    if nt is None:
        nt = bpy.data.node_groups.new('Bloom', 'CompositorNodeTree'); scene.compositing_node_group = nt
        nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        layers = nt.nodes.new('CompositorNodeRLayers'); out = nt.nodes.new('NodeGroupOutput')
        glare = nt.nodes.new('CompositorNodeGlare'); glare.name = 'Glare'
        glare.inputs['Type'].default_value = 'Fog Glow'; glare.inputs['Quality'].default_value = 'High'
        glare.inputs['Threshold'].default_value = 1.15; glare.inputs['Size'].default_value = .5
        nt.links.new(layers.outputs['Image'], glare.inputs['Image']); nt.links.new(glare.outputs['Image'], out.inputs[0])
    nt.nodes['Glare'].inputs['Strength'].default_value = strength


def backdrop(hot, mid, edge, rays=18, ray_strength=.22, centre=(0, .7), reach=5.2):
    """The glowing wall behind the pieces: a radial burst from {hot} through {mid} to {edge}, with rays of light."""
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -3)); plane = bpy.context.object
    m = bpy.data.materials.new('Backdrop'); m.use_nodes = True; nt = m.node_tree; n, l = nt.nodes, nt.links
    for node in list(n):
        if node.type != 'OUTPUT_MATERIAL': n.remove(node)
    coords = n.new('ShaderNodeTexCoord'); xyz = n.new('ShaderNodeSeparateXYZ'); l.new(coords.outputs['Object'], xyz.inputs[0])
    def math_node(op, a, b=None):
        node = n.new('ShaderNodeMath'); node.operation = op
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): node.inputs[i].default_value = v
            else: l.new(v, node.inputs[i])
        return node.outputs[0]
    x = math_node('SUBTRACT', xyz.outputs['X'], centre[0]); y = math_node('SUBTRACT', xyz.outputs['Y'], centre[1] * 1.4)
    dist = math_node('SQRT', math_node('ADD', math_node('MULTIPLY', x, x), math_node('MULTIPLY', y, y)))
    radial = math_node('MAXIMUM', math_node('SUBTRACT', 1, math_node('DIVIDE', dist, reach)), 0)
    angle = math_node('ARCTAN2', y, x)
    wave = math_node('POWER', math_node('ADD', .5, math_node('MULTIPLY', .5, math_node('SINE', math_node('MULTIPLY', angle, rays)))), 3)
    value = math_node('MINIMUM', math_node('ADD', radial, math_node('MULTIPLY', math_node('MULTIPLY', wave, radial), ray_strength)), 1)
    ramp = n.new('ShaderNodeValToRGB'); els = ramp.color_ramp.elements
    els[0].position = .05; els[0].color = (*edge, 1); els[1].position = .97; els[1].color = (*hot, 1)
    els.new(.5).color = (*mid, 1)
    l.new(value, ramp.inputs['Fac'])
    emit = n.new('ShaderNodeEmission'); l.new(ramp.outputs['Color'], emit.inputs['Color']); emit.inputs['Strength'].default_value = 1.15
    l.new(emit.outputs[0], n['Material Output'].inputs['Surface'])
    add(plane, m)


def sparkles(count=46, color=(1, .85, .55), seed=7):
    rng = random.Random(seed)
    glow = GLOW(color, 7)
    for _ in range(count):
        r = rng.uniform(.012, .04)
        sphere((rng.uniform(-W * .62, W * .62), rng.uniform(-H * .2, H * .62), rng.uniform(-2.4, -.6)), (r, r, r), glow, 10)


def group(build, loc, size, rot=(0, 0, 0)):
    """Builds a model on its own, then scales it so its widest side is {size} and puts its centre at {loc}."""
    before = set(bpy.context.scene.objects)
    build()
    new = set(bpy.context.scene.objects) - before
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for o in new:
        if o.type not in ('MESH', 'CURVE', 'FONT'): continue
        ev = o.evaluated_get(deps)
        try: mesh = ev.to_mesh()
        except RuntimeError: continue
        for v in mesh.vertices:
            w = o.matrix_world @ v.co; lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        ev.to_mesh_clear()
    span = max(hi.x - lo.x, hi.y - lo.y) or 1; centre = (lo + hi) / 2; k = size / span
    pivot = bpy.data.objects.new('Group', None); bpy.context.scene.collection.objects.link(pivot)
    holder = bpy.data.objects.new('Holder', None); bpy.context.scene.collection.objects.link(holder); holder.parent = pivot
    holder.location = (-centre.x * k, -centre.y * k, -centre.z * k); holder.scale = (k, k, k)
    for o in new:
        if o.parent is None: o.parent = holder
    pivot.location = loc; pivot.rotation_euler = tuple(math.radians(a) for a in rot)
    return pivot


def gold_face():
    """The letters' face, painted like a casino sign: bright yellow at the top to deep orange at the bottom. Glossy but
    not metal, so it stays gold in any light instead of mirroring the studio's white."""
    m = mat('TitleGold', (1, .7, .2), rough=.25, coat=.5)
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    coords = nt.nodes.new('ShaderNodeTexCoord'); xyz = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(coords.outputs['Generated'], xyz.inputs[0])
    ramp = nt.nodes.new('ShaderNodeValToRGB'); els = ramp.color_ramp.elements
    els[0].position = .12; els[0].color = (.75, .2, .0, 1); els[1].position = .8; els[1].color = (1, .8, .16, 1)
    els.new(.45).color = (1, .52, .03, 1)
    nt.links.new(xyz.outputs['Y'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], p.inputs['Base Color'])
    nt.links.new(ramp.outputs['Color'], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = .2
    return m


def letters(body, font, z, material, extrude=.02, bevel=0., size=1.):
    data = bpy.data.curves.new('Letters', 'FONT'); data.body = body; data.font = bpy.data.fonts.load(os.path.join(FONTS, FACE[font]), check_existing=True)
    data.size = size; data.extrude = extrude; data.bevel_depth = bevel; data.bevel_resolution = 3
    data.align_x = 'CENTER'; data.align_y = 'CENTER'; data.space_line = .82
    o = bpy.data.objects.new('Letters', data); bpy.context.scene.collection.objects.link(o); o.location = (0, 0, z)
    return add(o, material)


def bounds(o):
    bpy.context.view_layer.update()
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); mesh = ev.to_mesh()
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for v in mesh.vertices: lo = Vector(map(min, lo, v.co)); hi = Vector(map(max, hi, v.co))
    ev.to_mesh_clear()
    return lo, hi


def fit(lines, y, max_w, max_h, top=None, gap=.06):
    """Stacks lines of letter layers (each line a list of layers, its outermost last) one under another, scales the
    stack to fit max_w x max_h centred at y (or hung from {top}), and returns its top and bottom."""
    boxes = [bounds(layers[-1]) for layers in lines]
    width = max(hi.x - lo.x for lo, hi in boxes)
    height = sum(hi.y - lo.y for lo, hi in boxes) + gap * (len(lines) - 1)
    pivot = bpy.data.objects.new('LettersGroup', None); bpy.context.scene.collection.objects.link(pivot)
    cursor = height / 2
    for layers, (lo, hi) in zip(lines, boxes):
        holder = bpy.data.objects.new('Line', None); bpy.context.scene.collection.objects.link(holder); holder.parent = pivot
        holder.location = (-(lo.x + hi.x) / 2, cursor - hi.y, 0); cursor -= (hi.y - lo.y) + gap
        for o in layers: o.parent = holder
    k = min(max_w / width, max_h / height); size = height * k
    if top is not None: y = top - size / 2
    pivot.scale = (k, k, k); pivot.location = (0, y, .9); pivot.rotation_euler = (math.radians(8), 0, 0)
    return y + size / 2, y - size / 2


def title(body, font, y, max_w, max_h, outline=(.12, .02, .0)):
    """The game's name in layers: the painted gold face, a thin polished-gold edge, a thick dark outline and an outer
    gold rim. The outlines are round bevels of the letters (not offsets), so sharp serifs never spike. Each line is
    its own set of letters (a line break inside one text bevels into a sliver)."""
    polished = mat('Polished', (1, .78, .35), metallic=1, rough=.18)
    face, edge = gold_face(), mat('Outline', outline, rough=.5)
    lines = [[letters(line, font, .06, face, extrude=.04),
              letters(line, font, 0, polished, extrude=.03, bevel=.025),
              letters(line, font, -.12, edge, extrude=.01, bevel=.085),
              letters(line, font, -.26, polished, extrude=.01, bevel=.125)] for line in body.split('\n')]
    return fit(lines, y, max_w, max_h)


def kicker(body, top, max_w=W * .7, color=(1, .97, .9), font='bungee'):
    """A small line with the title (e.g. VEGAS JACKPOT), cream on a dark outline."""
    parts = [letters(body, font, .03, mat('Kicker', color, rough=.3, emission=color, strength=.4)),
             letters(body, font, -.04, mat('KickerEdge', (.05, .0, .02), rough=.4), bevel=.06)]
    return fit([parts], 0, max_w, .42, top=top)


def coin_pile(loc, size, seed=1):
    def build():
        rng = random.Random(seed)
        for i in range(7):
            lux_coin_at((rng.uniform(-1.4, 1.4), rng.uniform(-.5, .4), i * .05), (rng.uniform(55, 80), rng.uniform(-20, 20), rng.uniform(0, 360)))
    return group(build, loc, size)



# ---------------------------------------------------------------- Money Monsoon's pieces
STEEL = lambda: mat('Steel', (.55, .57, .62), metallic=1, rough=.22)
DARK_STEEL = lambda: mat('DarkSteel', (.12, .13, .16), metallic=1, rough=.3)

def vault_parts():
    """A bank vault door: a steel body, a round gold-rimmed door with a three-spoke wheel and a dial."""
    rounded_box((2.4, 2.4, .7), .16, DARK_STEEL(), loc=(0, 0, -.3))
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.0, depth=.3, location=(0, 0, .15)); door = bpy.context.object
    b = door.modifiers.new('Bevel', 'BEVEL'); b.width = .05; b.segments = 4; bpy.ops.object.shade_smooth(); add(door, STEEL())
    bpy.ops.mesh.primitive_torus_add(major_radius=1.02, minor_radius=.07, major_segments=96, location=(0, 0, .3)); add(bpy.context.object, GOLD()); bpy.ops.object.shade_smooth()
    for i in range(12):
        a = i * math.pi / 6
        sphere((.86 * math.cos(a), .86 * math.sin(a), .33), (.05, .05, .04), GOLD(), 16)
    for i in range(3):
        a = i * math.tau / 3 + .3
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.06, depth=1.2, location=(.3 * math.cos(a), .3 * math.sin(a), .45))
        o = bpy.context.object; o.rotation_euler = (0, math.pi / 2, a); add(o, GOLD()); bpy.ops.object.shade_smooth()
        sphere((.62 * math.cos(a), .62 * math.sin(a), .45), (.1, .1, .1), GOLD(), 24)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.2, depth=.16, location=(0, 0, .5)); add(bpy.context.object, GOLD()); bpy.ops.object.shade_smooth()

def vault(): tilted(vault_parts, (-12, 14, 0))

def cash_coin():
    """A plain gold coin, face on, whose prize the game prints on it."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.0, depth=.2, location=(0, 0, 0)); coin = bpy.context.object
    b = coin.modifiers.new('Bevel', 'BEVEL'); b.width = .05; b.segments = 4
    bpy.ops.object.shade_smooth(); add(coin, GOLD())
    # The face is painted bright gold (not mirror metal), so the prize printed over it always reads.
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.82, depth=.02, location=(0, 0, .105)); add(bpy.context.object, mat('CoinFace', (.95, .58, .08), rough=.45, coat=.25, emission=(1, .5, .05), strength=.12)); bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=.84, minor_radius=.05, major_segments=96, location=(0, 0, .11)); add(bpy.context.object, DARK_GOLD()); bpy.ops.object.shade_smooth()
    for i in range(24):
        a = i * math.tau / 24
        sphere((.93 * math.cos(a), .93 * math.sin(a), .1), (.03, .03, .02), DARK_GOLD(), 10)

def cloud(colour=(.85, .88, .95)):
    m = mat('Cloud', colour, rough=.8, sss=.3)
    for x, y, r in ((-.9, 0, .55), (-.3, .25, .75), (.4, .2, .7), (1.0, -.05, .5), (0, -.2, .6)):
        sphere((x, y, 0), (r, r * .8, r * .7), m, 32)

def rain_cloud():
    """A storm cloud with gold coins falling out of it."""
    cloud((.45, .5, .6))
    for i, (x, y) in enumerate(((-.7, -1.0), (.1, -1.4), (.8, -1.05), (-.3, -1.9), (.5, -2.2))):
        lux_coin_at((x, y, 0), (60 + i * 7, 10 * (i % 3), i * 40))

MONSOON = {'CROWN': crown, 'DIAMOND': lux_ring, 'GOLD': lambda: lux_bars(GOLD()), 'WATCH': lux_watch, 'CHIPS': chips, 'DICE': dice,
           'CARDS': cards, 'WILD': video_wild, 'CASH': cash_coin, 'VAULT': vault}

def monsoon_symbol(name, build):
    reset(); build(); render(f'MM_{name}')


# ---------------------------------------------------------------- Sheriff's Gold's pieces (the old West)
FELT = lambda: mat('Felt', (.09, .045, .015), rough=.75, bump=.08, bump_scale=120)
LEATHER = lambda: mat('Leather', (.13, .045, .012), rough=.4, coat=.5, bump=.06, bump_scale=60)
ROPE = lambda: mat('Rope', (.3, .18, .06), rough=.8, bump=.3, bump_scale=90)
CACTUS_GREEN = lambda: mat('Cactus', (.015, .13, .035), rough=.5, coat=.3, bump=.12, bump_scale=40)
PAPER = lambda: mat('Paper', (.86, .74, .5), rough=.9, bump=.05, bump_scale=30)
INK = lambda: mat('Ink', (.18, .07, .02), rough=.7)

def hat_parts():
    """A cowboy hat: a pinched crown over a wide brim that curls up at the sides, with a band."""
    lathe([(0, .95), (.3, .98), (.5, .9), (.56, .6), (.58, .25), (.6, .2), (1.05, .16), (1.3, .26), (1.42, .42)], FELT(), thickness=.05)
    bpy.ops.mesh.primitive_torus_add(major_radius=.585, minor_radius=.06, location=(0, 0, .3)); add(bpy.context.object, LEATHER()); bpy.ops.object.shade_smooth()
    star_badge((.0, -.62, .34), .14, SATIN_GOLD())
    for o in bpy.context.scene.objects:
        if o.name.startswith('Lathe'): o.scale = (1, .82, 1)
def cowboy_hat(): tilted(hat_parts, (-62, 0, 0))

def boot():
    """A cowboy boot side on, with a heel, a pointed toe and a gold star on the shaft."""
    outline = [(-.45, 1.2), (.15, 1.2), (.2, .2), (.55, .05), (1.05, -.15), (1.1, -.35), (.4, -.42), (.2, -.62), (-.15, -.62), (-.2, -.42), (-.45, -.4)]
    prism(outline, .45, .22, LEATHER(), .06)
    prism([(-.47, 1.22), (.17, 1.22), (.17, 1.05), (-.47, 1.05)], .5, .25, mat('Trim', (.15, .05, .02), rough=.4, coat=.6), .03)
    star_badge((-.15, .55, .26), .22, SATIN_GOLD())

def horseshoe():
    """A gold horseshoe, open end up, with its nail holes."""
    pts = [(math.cos(a) * .85, math.sin(a) * .95 - .1, 0) for a in [math.radians(d) for d in range(-30, 211, 20)]]
    o = tube(pts, .16, SATIN_GOLD()); o.data.bevel_resolution = 8
    for a in [math.radians(d) for d in (0, 40, 140, 180)]:
        sphere((math.cos(a) * .85, math.sin(a) * .95 - .1, .14), (.05, .05, .02), DARK_GOLD(), 12)

def cactus():
    """A saguaro: a ribbed trunk with two arms and a pink flower."""
    g = CACTUS_GREEN()
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.32, depth=2.0, location=(0, 0, 0)); trunk = bpy.context.object
    trunk.rotation_euler = (math.radians(90), 0, 0); add(trunk, g); bpy.ops.object.shade_smooth()
    sphere((0, 1.0, 0), (.32, .32, .32), g, 24)
    tube([(.3, .1, 0), (.75, .15, 0), (.8, .55, 0), (.8, .85, 0)], .2, g); sphere((.8, .9, 0), (.2, .2, .2), g, 20)
    tube([(-.3, -.2, 0), (-.7, -.15, 0), (-.75, .2, 0), (-.75, .45, 0)], .18, g); sphere((-.75, .5, 0), (.18, .18, .18), g, 20)
    sphere((.05, 1.3, .1), (.14, .1, .1), mat('Flower', (1, .25, .55), rough=.4, sss=.3), 16)

def poster():
    """A WANTED poster on aged paper, nailed up."""
    rounded_box((1.5, 2.0, .06), .03, PAPER(), loc=(0, 0, 0))
    text('WANTED', .34, .02, .005, INK(), loc=(0, .62, .05))
    text('$', 1.0, .03, .01, INK(), loc=(0, -.05, .05))
    text('REWARD', .2, .02, .004, INK(), loc=(0, -.68, .05))
    sphere((0, .9, .07), (.06, .06, .03), DARK_STEEL(), 12)

def lasso():
    """A coiled lasso: a loop of rope and its tail."""
    bpy.ops.mesh.primitive_torus_add(major_radius=.85, minor_radius=.09, major_segments=96, location=(0, 0, 0)); loop = bpy.context.object
    loop.scale = (1, .8, 1); add(loop, ROPE()); bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=.72, minor_radius=.09, major_segments=96, location=(.08, -.05, .12)); add(bpy.context.object, ROPE()); bpy.ops.object.shade_smooth()
    tube([(.7, -.5, .1), (1.0, -.8, .1), (1.1, -1.2, .1), (.9, -1.45, .1)], .09, ROPE())

def wild_sign():
    """WILD burned into a wooden plank, gold letters."""
    rounded_box((2.4, 1.1, .2), .06, WOOD(), loc=(0, 0, 0))
    text('WILD', .78, .08, .02, GOLD(), loc=(0, -.04, .14))
    for x in (-1.05, 1.05): sphere((x, .4, .12), (.06, .06, .03), DARK_STEEL(), 12)

def star_badge(loc, size, material, centre=None):
    """A six-pointed sheriff's star with a ball on each point; {centre} paints its middle disc (for a printed prize)."""
    pts = []
    for i in range(12):
        r = size * (1 if i % 2 == 0 else .52); a = math.pi / 2 + i * math.pi / 6
        pts.append((loc[0] + r * math.cos(a), loc[1] + r * math.sin(a)))
    star = prism(pts, size * .16, loc[2] + size * .08, material, size * .03)
    for i in range(6):
        a = math.pi / 2 + i * math.pi / 3
        sphere((loc[0] + size * 1.04 * math.cos(a), loc[1] + size * 1.04 * math.sin(a), loc[2]), (size * .12,) * 3, material, 16)
    if centre is not None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=size * .42, depth=size * .05, location=(loc[0], loc[1], loc[2] + size * .1))
        add(bpy.context.object, centre); bpy.ops.object.shade_smooth()
    return star

PAINTED_GOLD = lambda: mat('PaintedGold', (.95, .62, .1), rough=.4, coat=.3, emission=(1, .5, .05), strength=.12)
def hex_points(cx, cy, r):
    """A pointy-top hexagon's corners."""
    return [(cx + r * math.cos(math.pi / 2 + i * math.pi / 3), cy + r * math.sin(math.pi / 2 + i * math.pi / 3)) for i in range(6)]

def honeycomb():
    """Hexa Keno's board: seven glossy hexes, some marked gold and one a green hit, each with its number."""
    cells = [((0, 0), 18, 'hit'), ((.9, 0), 7, 'blue'), ((-.9, 0), 33, 'gold'), ((.45, .78), 26, 'blue'), ((-.45, .78), 2, 'gold'),
             ((.45, -.78), 40, 'blue'), ((-.45, -.78), 11, 'blue')]
    looks = {'blue': ((.01, .06, .45), (1, 1, 1)), 'gold': ((.9, .38, .0), (.12, .03, .0)), 'hit': ((.0, .4, .1), (1, 1, 1))}
    for (x, y), n, look in cells:
        fill, ink = looks[look]
        prism(hex_points(x, y, .5), .12, .12, SATIN_GOLD(), .02)
        prism(hex_points(x, y, .43), .1, .17, mat('Hex' + look, fill, rough=.25, coat=.4), .03)
        text(str(n), .36 if n < 10 else .3, .03, .005, mat('HexInk' + look, ink, rough=.4), loc=(x, y - .03, .18))

def hex_spinner():
    """The Hex Spinner: a gold hexagonal frame of six faces around a glowing x5."""
    prism(hex_points(0, 0, 1.0), .2, .1, SATIN_GOLD(), .04)
    prism(hex_points(0, 0, .86), .12, .16, mat('SpinFace', (.08, .0, .2), rough=.35, coat=.3), .02)
    for i in range(6):
        a = math.pi / 2 + i * math.pi / 3 + math.pi / 6
        sphere((.83 * math.cos(a), .83 * math.sin(a), .16), (.07, .07, .05), GLOW((1, .9, .5), 6), 16)
    prism(hex_points(0, 0, .55), .1, .22, mat('SpinHub', (.0, .02, .06), rough=.3, coat=.5), .03)
    prism(hex_points(0, 0, .6), .06, .19, mat('SpinRim', (.0, .7, 1), emission=(.0, .7, 1), strength=3), .0)
    text('×5', .55, .08, .015, SATIN_GOLD(), loc=(0, -.07, .26))

def prize_star(): star_badge((0, 0, 0), 1.0, SATIN_GOLD(), centre=PAINTED_GOLD())
def jackpot_star(metal, gem):
    """A jackpot's star: {metal} with a {gem} at its heart (both made per render: a reset clears materials)."""
    def build():
        star_badge((0, 0, 0), 1.0, metal())
        sphere((0, 0, .2), (.34, .34, .2), gem(), 32)
    return build
SILVER_STAR = lambda: mat('SilverStar', (.8, .82, .88), metallic=.75, rough=.32)
# Stars and the horseshoe in satin gold: a mirror finish on their flat faces reflects the dark of the studio.
SATIN_GOLD = lambda: mat('SatinGold', (1, .68, .18), metallic=.75, rough=.32)
GEM = lambda colour: mat('Gem', colour, rough=.05, coat=1, sss=.2)

SHERIFF = {'SEVEN': cowboy_hat, 'BAR': boot, 'BELL': horseshoe, 'STAR': cactus, 'ORANGE': poster, 'CHERRY': lasso, 'WILD': wild_sign,
           'BADGE': prize_star, 'MINI': jackpot_star(SILVER_STAR, lambda: GEM((.05, .45, .15))), 'MINOR': jackpot_star(SILVER_STAR, lambda: GEM((.05, .15, .6))),
           'MAJOR': jackpot_star(SATIN_GOLD, lambda: GEM((.6, .02, .05)))}

def sheriff_symbol(name, build):
    reset(); build(); render(f'SG_{name}')


# ---------------------------------------------------------------- the classic trio's pieces
def colour_seven(colour, edge=None):
    """A classic 7 in glossy enamel over a polished rim ({edge}: the rim's metal, gold by default)."""
    text('7', 2.6, .16, .05, mat('Enamel7', colour, rough=.08, coat=1, sss=.05), loc=(0, 0, .05))
    text('7', 2.6, .1, .04, (edge or GOLD)(), offset=.13, loc=(0, 0, -.1))

def classic_bars(count, colour):
    """One, two or three stacked BAR plaques in an enamel colour, gold-rimmed."""
    enamel = mat('BarEnamel', colour, rough=.1, coat=1)
    gap, h = .12, .5
    top = (count * h + (count - 1) * gap) / 2
    for i in range(count):
        y = top - h / 2 - i * (h + gap)
        rounded_box((2.3, h, .24), .08, GOLD(), loc=(0, y, -.04))
        rounded_box((2.12, h - .12, .24), .06, enamel, loc=(0, y, .02))
        text('BAR', .36, .05, .012, mat('BarInk', (1, 1, 1) if sum(colour) < 2 else (.08, .1, .3), rough=.3, coat=.5), loc=(0, y - .01, .15))

def diamond_wild(label, colour):
    """A faceted gem with its multiplier (2X, 3X, 5X) in front of it."""
    gem = mat('WildGem', colour, rough=.0)
    p = gem.node_tree.nodes['Principled BSDF']; p.inputs['Transmission Weight'].default_value = .85; p.inputs['IOR'].default_value = 2.2
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=1.0, radius2=.6, depth=.4, location=(0, .35, 0)); crown = bpy.context.object
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=1.0, radius2=0, depth=1.1, location=(0, -.4, 0)); pav = bpy.context.object
    crown.rotation_euler = (math.radians(-90), 0, math.radians(22.5)); pav.rotation_euler = (math.radians(90), 0, math.radians(22.5))
    add(crown, gem); add(pav, gem)
    # The multiplier stands in front of the gem: bright gold over a dark outline, so it reads on any colour.
    text(label, .95, .08, .02, mat('WildGold', (1, .8, .3), rough=.2, coat=.6, emission=(1, .62, .12), strength=.35), loc=(0, -.05, .95))
    text(label, .95, .04, .0, mat('WildEdge', (.03, .01, .05), rough=.4), offset=.07, loc=(0, -.05, .86))

def jackpot_flame():
    """JACKPOT on a gold plaque wrapped in fire."""
    for x, s, lean in ((-1.0, .7, -.3), (-.35, .95, -.08), (.35, 1.0, .1), (1.0, .72, .3)):
        prism([(px + x, py + .3 * s) for px, py in flame_shape(.4 * s, 1.5 * s, lean)], .08, -.3, FLAME(), .02)
        prism([(px + x, py + .25 * s) for px, py in flame_shape(.26 * s, 1.1 * s, lean)], .08, -.22, FLAME_MID(), .02)
        prism([(px + x, py + .2 * s) for px, py in flame_shape(.13 * s, .7 * s, lean)], .08, -.14, FLAME_CORE(), .015)
    rounded_box((2.6, .8, .26), .1, GOLD(), loc=(0, -.25, 0))
    rounded_box((2.42, .64, .26), .08, mat('JackpotRed', (.45, .0, .02), rough=.1, coat=1), loc=(0, -.25, .05))
    text('JACKPOT', .42, .06, .014, GOLD(), loc=(0, -.27, .2))

RED_ENAMEL, WHITE_ENAMEL, BLUE_ENAMEL = (.6, .0, .02), (.92, .93, .96), (.02, .1, .55)
STARS_STRIPES = {'RED7': lambda: colour_seven(RED_ENAMEL), 'WHITE7': lambda: colour_seven(WHITE_ENAMEL, SILVER_METAL),
                 'BLUE7': lambda: colour_seven(BLUE_ENAMEL), 'BAR1': lambda: classic_bars(1, RED_ENAMEL),
                 'BAR2': lambda: classic_bars(2, WHITE_ENAMEL), 'BAR3': lambda: classic_bars(3, BLUE_ENAMEL)}
DIAMOND = {'SEVEN': seven, 'BAR1': lambda: classic_bars(1, (.05, .05, .07)), 'BAR2': lambda: classic_bars(2, (.05, .05, .07)),
           'BAR3': lambda: classic_bars(3, (.05, .05, .07)), 'CHERRY': cherry,
           'WILD2': lambda: diamond_wild('2X', (.4, .85, 1)), 'WILD3': lambda: diamond_wild('3X', (.85, .3, 1)), 'WILD5': lambda: diamond_wild('5X', (1, .25, .4))}
INFERNO = {'JACKPOT': jackpot_flame, 'FIRE7': devil_seven, 'SEVEN': lambda: colour_seven((.95, .55, .02)),
           'BAR1': lambda: classic_bars(1, (.7, .06, .01)), 'BAR2': lambda: classic_bars(2, (.85, .35, .02)), 'BAR3': lambda: classic_bars(3, (.55, .0, .05))}
def multiplier_plaque(label, colour):
    """10x Triple's wild: an octagonal enamel plaque in a gold rim, its multiplier (2X ... 10X) standing out in gold."""
    octagon = [(math.cos(math.radians(22.5 + i * 45)) * 1.12, math.sin(math.radians(22.5 + i * 45)) * 1.0) for i in range(8)]
    prism(octagon, .22, -.11, GOLD(), .05)
    prism([(x * .86, y * .84) for x, y in octagon], .1, .1, mat('PlaqueEnamel', colour, rough=.08, coat=1, sss=.05), .03)
    text(label, .9 if len(label) > 2 else 1.05, .1, .03, mat('PlaqueGold', (1, .8, .3), rough=.18, coat=.6, emission=(1, .62, .12), strength=.3), loc=(0, -.05, .22))
    text(label, .9 if len(label) > 2 else 1.05, .05, .0, mat('PlaqueEdge', (.03, .01, .05), rough=.4), offset=.07, loc=(0, -.05, .14))

GREEN_ENAMEL = (.0, .32, .08)

# ---------------------------------------------------------------- Blazing Hit
def apple():
    """A glossy red apple with a leaf."""
    lathe([(0, -.95), (.55, -.9), (.95, -.45), (1.0, .1), (.85, .6), (.45, .9), (.12, .78), (0, .72)], mat('AppleRed', (.55, .01, .02), rough=.12, coat=1, sss=.1), thickness=.05)
    for o in bpy.context.scene.objects:
        if o.name.startswith('Lathe'): o.rotation_euler = (math.radians(-90), 0, 0)
    tube([(0, .7, 0), (.06, 1.05, .05), (.12, 1.25, .05)], .05, STEM())
    leaf((.35, 1.1, .1), -35, .7)

def blazing_hit():
    """The HIT: gold letters on a dark plaque, flames licking up its back."""
    for x, sc, lean in ((-.9, .8, -.25), (-.3, 1.1, -.08), (.3, 1.15, .1), (.9, .85, .25)):
        prism([(px + x, py + .1 * sc) for px, py in flame_shape(.45 * sc, 1.6 * sc, lean)], .08, -.35, FLAME(), .02)
        prism([(px + x, py + .05 * sc) for px, py in flame_shape(.28 * sc, 1.1 * sc, lean)], .08, -.27, FLAME_MID(), .02)
    rounded_box((2.6, 1.15, .28), .14, GOLD(), loc=(0, -.4, 0))
    rounded_box((2.42, .98, .28), .12, mat('HitPlate', (.35, .03, .0), rough=.2, coat=1), loc=(0, -.4, .05))
    text('HIT', .95, .12, .03, mat('HitGold', (1, .82, .3), rough=.15, coat=.6, emission=(1, .6, .1), strength=.35), loc=(0, -.43, .24))

def winged_wild():
    """The WILD: a gold plaque with WILD in red, broad gold wings spreading up from its sides."""
    for side in (-1, 1):
        for i in range(5):
            a = math.radians(55 + i * 13)
            length, width = 1.05 - i * .1, .2
            cx, cy = side * .7, .15
            tip = (cx + side * math.cos(a) * length, cy + math.sin(a) * length)
            perp = (-math.sin(a) * width * side, math.cos(a) * width)
            pts = [(cx, cy - .12), (tip[0] - perp[0] * .3, tip[1] - perp[1] * .3), (tip[0] + side * .08, tip[1] + .05), (cx + perp[0], cy + perp[1])]
            prism(pts, .1, .0 - i * .02, GOLD(), .03)
    rounded_box((2.0, 1.0, .26), .14, GOLD(), loc=(0, -.2, .02))
    rounded_box((1.82, .84, .26), .12, mat('WildPlate', (.6, .0, .03), rough=.12, coat=1), loc=(0, -.2, .08))
    text('WILD', .7, .09, .025, mat('WildGoldText', (1, .82, .32), rough=.15, coat=.6, emission=(1, .6, .1), strength=.3), loc=(0, -.22, .26))

def fever_coin():
    """FREE FEVER: a black and gold coin, FREE / FEVER / GAMES across it."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.05, depth=.22, location=(0, 0, -.06)); c = bpy.context.object
    b = c.modifiers.new('Bevel', 'BEVEL'); b.width = .06; b.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.9, depth=.12, location=(0, 0, .04)); bpy.ops.object.shade_smooth(); add(bpy.context.object, mat('FeverBlack', (.08, .01, .01), rough=.45, coat=.2))
    text('FREE', .3, .05, .012, GOLD(), loc=(0, .48, .12))
    text('FEVER', .5, .07, .02, mat('FeverRed', (1, .25, .02), rough=.15, coat=.8, emission=(1, .35, .05), strength=.6), loc=(0, .02, .12))
    text('GAMES', .3, .05, .012, GOLD(), loc=(0, -.46, .12))

BLAZING = {'G7': lambda: colour_seven((.95, .62, .05)), 'R7': lambda: colour_seven(RED_ENAMEL), 'BAR3': lambda: classic_bars(3, (.7, .02, .05)),
    'BAR2': lambda: classic_bars(2, (.02, .2, .6)), 'BAR1': lambda: classic_bars(1, (.05, .05, .07)), 'APPLE': apple, 'CHERRY': cherry, 'LEMON': lemon,
    'WILD': winged_wild, 'HIT': blazing_hit, 'FREE': fever_coin}

# ---------------------------------------------------------------- Simple Dollar: engraved banknote digits
MONEY_GREEN = lambda: mat('MoneyGreen', (.0, .13, .04), rough=.16, coat=1, sss=.05)
def money_digit(label):
    """A digit (or 00) in deep banknote green with a gold rim, standing on a dark engraved plate."""
    size = 2.3 if len(label) == 1 else 1.75
    text(label, size, .18, .05, MONEY_GREEN(), loc=(0, 0, .08))
    text(label, size, .11, .04, GOLD(), offset=.12, loc=(0, 0, -.08))

def money_multiplier(value):
    """The multiplier reel's tile: a gold-rimmed green note plaque with the value and MULTIPLY under it."""
    rounded_box((2.1, 2.3, .2), .14, GOLD(), loc=(0, 0, -.12))
    rounded_box((1.9, 2.1, .2), .12, mat('NotePlate', (.003, .04, .015), rough=.25, coat=.8), loc=(0, 0, -.04))
    text(f'{value}x', 1.05 if value < 10 else .85, .1, .03, mat('MultWhite', (.95, .97, .95), rough=.2, coat=.6, emission=(.9, 1, .9), strength=.15), loc=(0, .2, .1))
    text('MULTIPLY', .26, .04, .01, GOLD(), loc=(0, -.72, .1))

SIMPLE_DOLLAR = {'D1': lambda: money_digit('1'), 'D2': lambda: money_digit('2'), 'D5': lambda: money_digit('5'),
    'D10': lambda: money_digit('10'), 'D0': lambda: money_digit('0'), 'D00': lambda: money_digit('00'),
    'X1': lambda: money_multiplier(1), 'X2': lambda: money_multiplier(2), 'X5': lambda: money_multiplier(5), 'X10': lambda: money_multiplier(10)}

# ---------------------------------------------------------------- Dynamite Vault
STEEL = lambda: mat('Steel', (.55, .57, .6), metallic=1, rough=.22)
def dynamite_bundle():
    """Three red sticks taped together, a lit fuse curling off the top with a hot spark."""
    for x, z in ((-.42, 0), (.42, 0), (0, .22)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.34, depth=2.2, location=(x, 0, z), rotation=(math.radians(90), 0, 0)); stick = bpy.context.object
        b = stick.modifiers.new('Bevel', 'BEVEL'); b.width = .06; b.segments = 4; bpy.ops.object.shade_smooth()
        add(stick, mat('DynRed', (.62, .02, .02), rough=.35, coat=.4))
    for y in (-.55, .55):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.86, depth=.22, location=(0, y, .1), rotation=(math.radians(90), 0, 0)); band = bpy.context.object
        band.scale = (1.0, .66, 1); bpy.ops.object.shade_smooth()
        add(band, mat('Tape', (.04, .04, .05), rough=.6))
    tube([(0, 1.1, .22), (.15, 1.5, .4), (-.2, 1.85, .55), (.1, 2.15, .6)], .05, mat('Fuse', (.25, .18, .08), rough=.8))
    sphere((.1, 2.2, .6), (.16, .16, .16), mat('Spark', (1, .8, .3), emission=(1, .6, .15), strength=12), 24)
    rounded_box((.55, 1.2, .08), .06, mat('DynLabel', (.95, .85, .55), rough=.5), loc=(0, 0, .58))
    text('TNT', .3, .04, .0, mat('DynInk', (.5, .0, .0), rough=.5), loc=(0, -.02, .63)); bpy.context.object.rotation_euler = (0, 0, math.radians(90))

def money_bag():
    """A canvas money bag tied at the neck, a green $ on it."""
    bag = lathe([(0, -1.05), (.62, -1.0), (.98, -.6), (1.02, -.1), (.8, .35), (.38, .62), (.3, .72), (.46, .95), (.2, 1.08), (0, 1.1)], mat('Canvas', (.26, .17, .07), rough=.75, bump=.2, bump_scale=30), thickness=.05)
    bag.rotation_euler = (math.radians(-90), 0, 0)
    bpy.ops.mesh.primitive_torus_add(major_radius=.33, minor_radius=.07, location=(0, .7, 0), rotation=(math.radians(90), 0, 0)); add(bpy.context.object, mat('Rope', (.35, .25, .1), rough=.8))
    text('$', 1.0, .06, .02, mat('BagInk', (.02, .38, .08), rough=.4), loc=(0, -.25, .98))

def robber_mask():
    """A black robber's eye mask with its tie tails."""
    pts = [(-1.25, .1), (-1.1, .45), (-.55, .5), (0, .32), (.55, .5), (1.1, .45), (1.25, .1), (1.05, -.35), (.5, -.42), (.12, -.2), (-.12, -.2), (-.5, -.42), (-1.05, -.35)]
    prism(pts, .18, .08, mat('Mask', (.03, .03, .04), rough=.35, coat=.5), .04)
    for x in (-.55, .55):
        bpy.ops.mesh.primitive_torus_add(major_radius=.24, minor_radius=.05, location=(x, .02, .1)); o = bpy.context.object; o.scale = (1.25, .8, 1); add(o, mat('MaskRim', (.75, .05, .05), rough=.3))
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.22, depth=.02, location=(x, .02, .09)); o = bpy.context.object; o.scale = (1.25, .8, 1); add(o, mat('MaskEye', (.95, .95, .97), rough=.3))
        sphere((x + .04, .0, .12), (.1, .1, .05), mat('Pupil', (.02, .02, .03), rough=.2), 24)
    tube([(-1.22, .1, .0), (-1.55, -.2, -.1), (-1.6, -.75, -.05)], .07, mat('Mask', (.03, .03, .04), rough=.35))
    tube([(1.22, .1, .0), (1.5, -.3, -.1), (1.35, -.85, -.05)], .07, mat('Mask', (.03, .03, .04), rough=.35))

def top_hat():
    """A banker's black silk top hat with a gold band and a monocle on a chain."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=1.15, depth=.1, location=(0, -.72, 0)); brim = bpy.context.object; brim.rotation_euler = (math.radians(-75), 0, 0)
    b = brim.modifiers.new('Bevel', 'BEVEL'); b.width = .04; b.segments = 3; bpy.ops.object.shade_smooth(); add(brim, mat('Silk', (.03, .03, .05), rough=.25, coat=.8))
    crown = lathe([(0, -.7), (.7, -.7), (.72, .9), (.0, .9)], mat('Silk', (.03, .03, .05), rough=.25, coat=.8), thickness=.04)
    crown.rotation_euler = (math.radians(-90), 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=.735, depth=.3, location=(0, -.45, 0)); band = bpy.context.object; band.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.shade_smooth(); add(band, GOLD())
    bpy.ops.mesh.primitive_torus_add(major_radius=.32, minor_radius=.05, location=(.75, -.7, .55)); add(bpy.context.object, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.3, depth=.02, location=(.75, -.7, .55)); add(bpy.context.object, mat('Glass', (.85, .95, 1), rough=.02, coat=1))

def power_drill():
    """A safecracker's drill: orange body, black grip, a steel bit."""
    rounded_box((1.7, .62, .62), .2, mat('DrillBody', (.95, .42, .02), rough=.3, coat=.6), loc=(0, .35, 0))
    rounded_box((.5, 1.3, .5), .18, mat('Grip', (.05, .05, .06), rough=.6), loc=(-.35, -.45, 0))
    rounded_box((.8, .32, .56), .1, mat('Battery', (.05, .05, .06), rough=.5), loc=(-.35, -1.15, 0))
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.22, depth=.35, location=(1.0, .35, 0), rotation=(0, math.radians(90), 0)); add(bpy.context.object, mat('Chuck', (.05, .05, .06), rough=.4))
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=.08, radius2=.01, depth=1.0, location=(1.65, .35, 0), rotation=(0, math.radians(90), 0)); add(bpy.context.object, STEEL())

def gold_stack():
    """Stacked gold bars with a band of cash."""
    for loc in ((-.6, -.45, 0), (.6, -.45, 0), (0, .15, .1)): bar_ingot(loc, GOLD())
    rounded_box((1.5, .7, .1), .03, mat('Cash', (.35, .62, .35), rough=.6), loc=(0, .9, .35))
    rounded_box((.3, .72, .12), .02, mat('CashBand', (.95, .85, .55), rough=.5), loc=(0, .9, .36))

def card_rank(label, colour):
    text(label, 2.2 if len(label) == 1 else 1.7, .16, .05, mat('RankEnamel', colour, rough=.08, coat=1, sss=.05), loc=(0, 0, .05))
    text(label, 2.2 if len(label) == 1 else 1.7, .1, .04, GOLD(), offset=.11, loc=(0, 0, -.1))

def vault_wild():
    """The WILD: a round steel vault door with its spoked handle, WILD across it in red."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.15, depth=.3, location=(0, 0, -.1)); door = bpy.context.object
    b = door.modifiers.new('Bevel', 'BEVEL'); b.width = .06; b.segments = 4; bpy.ops.object.shade_smooth(); add(door, STEEL())
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=.05, location=(0, 0, .06)); add(bpy.context.object, GOLD())
    for i in range(12):
        a = i * math.pi / 6; sphere((math.cos(a) * .86, math.sin(a) * .86, .07), (.06, .06, .06), GOLD(), 16)
    for i in range(3):
        a = i * math.pi / 3
        rounded_box((1.3, .1, .1), .04, STEEL(), loc=(0, 0, .2)); o = bpy.context.object; o.rotation_euler = (0, 0, a)
    rounded_box((2.2, .6, .12), .1, mat('WildRed', (.65, .0, .03), rough=.1, coat=1), loc=(0, -.05, .32))
    text('WILD', .52, .07, .02, mat('WildText', (1, .9, .55), rough=.15, coat=.6, emission=(1, .75, .3), strength=.35), loc=(0, -.07, .42))

SAFE_LOOK = {'B': ((.55, .28, .1), (.75, .45, .2)), 'S': ((.72, .74, .78), (.9, .92, .95)), 'G': ((1, .68, .18), (1, .82, .4)), 'D': ((.05, .45, .7), (.2, .75, .95))}
def vault_safe(tier):
    """A strongbox: body in its metal, a round dial and a handle; diamond safes are cut crystal."""
    body, trim = SAFE_LOOK[tier]
    metal = mat('SafeBody' + tier, body, metallic=1, rough=.25, coat=.4) if tier != 'D' else mat('SafeBodyD', (.05, .45, .7), rough=.05, coat=1, emission=(.1, .6, 1), strength=.15)
    rounded_box((2.0, 1.8, 1.2), .14, metal, loc=(0, 0, -.3))
    rounded_box((1.7, 1.5, .1), .08, mat('SafeDoor' + tier, trim, metallic=1 if tier != 'D' else 0, rough=.18), loc=(0, 0, .33))
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=.38, depth=.16, location=(-.3, .1, .45)); bpy.ops.object.shade_smooth(); add(bpy.context.object, mat('Dial', (.08, .08, .1), metallic=1, rough=.3))
    for i in range(12):
        a = i * math.pi / 6; sphere((-.3 + math.cos(a) * .3, .1 + math.sin(a) * .3, .54), (.025, .025, .02), GOLD(), 8)
    rounded_box((.12, .7, .14), .05, mat('Handle', (.08, .08, .1), metallic=1, rough=.3), loc=(.55, .1, .48))
    for x in (-.8, .8):
        for y in (-.7, .7): sphere((x, y, .4), (.06, .06, .04), GOLD(), 12)

def rock_cell():
    """A lump of rock: the vault's dirt, blasted away a cell at a time."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0, location=(0, 0, 0)); o = bpy.context.object; o.scale = (1.15, .85, .7)
    d = o.modifiers.new('Rough', 'DISPLACE'); tex = bpy.data.textures.new('RockTex', 'CLOUDS'); tex.noise_scale = .5; d.texture = tex; d.strength = .25
    bpy.ops.object.shade_smooth(); add(o, mat('Rock', (.05, .045, .04), rough=.9, bump=.4, bump_scale=12))
    for x, y in ((-.5, .35), (.45, -.2), (.1, .45)): sphere((x, y, .55), (.18, .14, .1), mat('Pebble', (.09, .08, .07), rough=.9), 12)

DYNAMITE_VAULT = {'GOLD': gold_stack, 'CROOK': robber_mask, 'TYCOON': top_hat, 'DRILL': power_drill, 'BAG': money_bag,
    'A': lambda: card_rank('A', (.7, .02, .05)), 'K': lambda: card_rank('K', (.02, .2, .6)), 'Q': lambda: card_rank('Q', (.35, .02, .55)),
    'J': lambda: card_rank('J', (.0, .4, .12)), '10': lambda: card_rank('10', (.75, .35, .0)), '9': lambda: card_rank('9', (.02, .45, .5)),
    'WILD': vault_wild, 'DYNAMITE': dynamite_bundle, 'SAFE_B': lambda: vault_safe('B'), 'SAFE_S': lambda: vault_safe('S'),
    'SAFE_G': lambda: vault_safe('G'), 'SAFE_D': lambda: vault_safe('D'), 'ROCK': rock_cell, 'COIN': lux_coin}

# ---------------------------------------------------------------- Carnival Wheel 7s
CARNIVAL_COLOURS = [(.75, .02, .05), (.95, .7, .05), (.02, .25, .7), (.85, .25, .0), (.45, .02, .55), (.02, .45, .2)]
def prize_wheel(radius=1.0, segments=12, label=True):
    """A carnival prize wheel: coloured wedges in a gold rim with bulbs, a gold hub; WHEEL across it when labelled."""
    for i in range(segments):
        a0, a1 = i * 2 * math.pi / segments, (i + 1) * 2 * math.pi / segments
        pts = [(0, 0)] + [(radius * .9 * math.cos(a0 + (a1 - a0) * t / 6), radius * .9 * math.sin(a0 + (a1 - a0) * t / 6)) for t in range(7)]
        prism(pts, .12, .06, mat('Wedge', CARNIVAL_COLOURS[i % len(CARNIVAL_COLOURS)], rough=.12, coat=1), .01)
    bpy.ops.mesh.primitive_torus_add(major_radius=radius * .95, minor_radius=radius * .08, location=(0, 0, 0)); add(bpy.context.object, GOLD()); bpy.ops.object.shade_smooth()
    for i in range(segments):
        a = i * 2 * math.pi / segments + math.pi / segments
        sphere((radius * .95 * math.cos(a), radius * .95 * math.sin(a), .08), (radius * .05,) * 3, mat('Bulb', (1, .95, .7), rough=.2, emission=(1, .85, .5), strength=2.5), 16)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=radius * .2, depth=.2, location=(0, 0, .08)); add(bpy.context.object, GOLD()); bpy.ops.object.shade_smooth()
    if label:
        rounded_box((radius * 2.1, radius * .52, .1), .08, mat('WheelPlate', (.08, .0, .12), rough=.2, coat=1), loc=(0, 0, .22))
        text('WHEEL', radius * .46, .06, .015, mat('WheelGold', (1, .8, .3), rough=.18, coat=.6, emission=(1, .62, .12), strength=.3), loc=(0, -.02, .3))

def carnival_ticket():
    """An admit-one carnival ticket in red with gold edging, BONUS across it, held at a tilt."""
    w, h = 2.2, 1.2
    notch = [(math.cos(a) * .18, math.sin(a) * .18) for a in [i * math.pi / 8 for i in range(-4, 5)]]
    pts = [(-w / 2, -h / 2), (w / 2, -h / 2)] + [(w / 2 - x, y) for x, y in notch] + [(w / 2, h / 2), (-w / 2, h / 2)] + [(-w / 2 + x, -y) for x, y in notch]
    prism(pts, .16, .02, GOLD(), .03)
    prism([(x * .9, y * .84) for x, y in pts], .08, .1, mat('TicketRed', (.7, .02, .04), rough=.12, coat=1), .02)
    text('BONUS', .5, .07, .02, mat('TicketGold', (1, .82, .3), metallic=1, rough=.15, emission=(1, .6, .1), strength=.25), loc=(0, .05, .17))
    text('ADMIT ONE', .16, .03, .0, GOLD(), loc=(0, -.38, .14))

def mystery_box():
    """A striped carnival gift box with a gold bow and a big question mark."""
    rounded_box((1.7, 1.5, 1.2), .08, mat('BoxPurple', (.35, .02, .55), rough=.15, coat=1), loc=(0, -.15, 0))
    rounded_box((.34, 1.54, 1.24), .03, PAINTED_GOLD(), loc=(0, -.15, 0))
    rounded_box((1.74, .3, 1.24), .03, PAINTED_GOLD(), loc=(0, -.15, 0))
    for side in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=.3, minor_radius=.09, location=(side * .32, .78, .1), rotation=(math.radians(90), 0, math.radians(side * 30)))
        add(bpy.context.object, PAINTED_GOLD()); bpy.ops.object.shade_smooth()
    text('?', 1.15, .1, .03, mat('QuestionGold', (1, .9, .45), rough=.15, coat=.6, emission=(1, .75, .25), strength=.6), loc=(0, -.18, .7))

def ringmaster_star():
    """The WILD: a gold five-pointed showman's star with WILD in red across it."""
    pts = [((1 if i % 2 == 0 else .45) * math.sin(i * math.pi / 5) * 1.15, (1 if i % 2 == 0 else .45) * math.cos(i * math.pi / 5) * 1.15) for i in range(10)]
    prism(pts, .26, .08, PAINTED_GOLD(), .05)
    prism([(x * .82, y * .82) for x, y in pts], .06, .12, mat('StarShine', (1, .82, .3), rough=.25, coat=.8, emission=(1, .6, .1), strength=.3), .02)
    rounded_box((2.2, .6, .12), .1, mat('WildRed', (.65, .0, .03), rough=.1, coat=1), loc=(0, -.05, .14))
    text('WILD', .52, .07, .02, mat('WildText', (1, .9, .55), rough=.15, coat=.6, emission=(1, .75, .3), strength=.35), loc=(0, -.07, .24))

def green_dollar():
    text('$', 2.4, .16, .05, mat('DollarGreen', (.02, .45, .08), rough=.08, coat=1, sss=.05), loc=(0, 0, .05))
    text('$', 2.4, .1, .04, GOLD(), offset=.12, loc=(0, 0, -.1))

CARNIVAL = {'WILD': ringmaster_star, 'SEVEN': lambda: colour_seven(RED_ENAMEL), 'BAR3': lambda: classic_bars(3, (.35, .02, .55)),
            'BAR2': lambda: classic_bars(2, (.02, .2, .6)), 'BAR1': lambda: classic_bars(1, (.7, .02, .05)), 'CHERRY': cherry,
            'DOLLAR': green_dollar, 'WHEEL': prize_wheel, 'TICKET': carnival_ticket, 'MYSTERY': mystery_box,
            'HUB': lambda: prize_wheel(1.0, 12, False),
            # The app's spinning wheel: thirteen wedges (the engine's segments, wedge i from i*360/13 degrees counter-clockwise
            # from the right), no label; the app lays the prize values over it.
            'DISC': lambda: prize_wheel(1.0, 13, False)}
# Piazza 7s: green, white and red 7s, a green single bar, a white double bar and a red triple bar (no scatter).
PIAZZA = {'GREEN7': lambda: colour_seven(GREEN_ENAMEL), 'WHITE7': lambda: colour_seven(WHITE_ENAMEL, SILVER_METAL),
          'RED7': lambda: colour_seven(RED_ENAMEL), 'BAR1': lambda: classic_bars(1, GREEN_ENAMEL),
          'BAR2': lambda: classic_bars(2, WHITE_ENAMEL), 'BAR3': lambda: classic_bars(3, RED_ENAMEL)}
# 10x Triple: multiplier wilds, a red 7, a gold bell and black bars.
TENX = {'WILD10': lambda: multiplier_plaque('10X', (.0, .45, .6)), 'WILD5': lambda: multiplier_plaque('5X', (.75, .22, .0)),
        'WILD3': lambda: multiplier_plaque('3X', (.35, .04, .55)), 'WILD2': lambda: multiplier_plaque('2X', (.02, .4, .08)),
        'SEVEN': lambda: colour_seven(RED_ENAMEL), 'BELL': bell, 'BAR3': lambda: classic_bars(3, (.03, .03, .05)),
        'BAR2': lambda: classic_bars(2, (.03, .03, .05)), 'BAR1': lambda: classic_bars(1, (.03, .03, .05))}
# ---------------------------------------------------------------- Quick Hit: lucky charms behind rising curtains
LACQUER = lambda: mat('Lacquer', (.55, .01, .02), rough=.1, coat=1, sss=.05)
def gold_ingot():
    """A boat-shaped gold ingot, its dome rising from the middle, on a red tasselled cushion."""
    rounded_box((1.9, .3, .8), .12, LACQUER(), loc=(0, -.55, -.3))
    sphere((0, -.1, 0), (1.15, .42, .55), GOLD(), 64)
    for side in (-1, 1): sphere((side * .82, .12, 0), (.36, .28, .42), GOLD(), 32)
    sphere((0, .28, .05), (.5, .42, .42), mat('IngotDome', (1, .82, .38), metallic=1, rough=.1), 48)

def lacquer_drum():
    """A red barrel drum seen from a little above: a pale skin, gold rims and a row of gold studs."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.0, depth=1.3, location=(0, 0, 0)); d = bpy.context.object
    d.scale = (1, 1, 1); bv = d.modifiers.new('Bevel', 'BEVEL'); bv.width = .08; bv.segments = 6; bpy.ops.object.shade_smooth(); add(d, LACQUER())
    d.rotation_euler = (math.radians(-62), 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.93, depth=.04, location=(0, 0, .66)); skin = bpy.context.object; add(skin, mat('Skin', (.95, .86, .66), rough=.55))
    skin.parent = d
    for z in (.62, -.62):
        bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=.06, location=(0, 0, z)); ring = bpy.context.object; add(ring, GOLD()); ring.parent = d
    for i in range(16):
        a = i * math.pi / 8; s = sphere((math.cos(a) * 1.0, math.sin(a) * 1.0, .48), (.05, .05, .05), GOLD(), 12); s.parent = d

def firecrackers():
    """Three red firecrackers bound with gold bands, a lit fuse sparking at the top."""
    for x, h, z in ((-.55, 1.9, -.1), (0, 2.2, .1), (.55, 1.9, -.1)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.3, depth=h, location=(x, -.15, z)); c = bpy.context.object
        c.rotation_euler = (math.radians(90), 0, 0); bpy.ops.object.shade_smooth(); add(c, LACQUER())
        for y in (-.15 + h * .32, -.15 - h * .32):
            bpy.ops.mesh.primitive_torus_add(major_radius=.3, minor_radius=.04, location=(x, y, z)); t = bpy.context.object; t.rotation_euler = (math.radians(90), 0, 0); add(t, GOLD())
    rounded_box((1.75, .34, .72), .08, GOLD(), loc=(0, -.15, 0))
    tube([(0, .95, .1), (.12, 1.2, .15), (.05, 1.4, .2)], .03, STEM())
    sphere((.05, 1.45, .22), (.14, .14, .14), mat('Spark', (1, .9, .4), emission=(1, .7, .2), strength=8), 24)

def lucky_peach():
    """A blushing peach with its crease and two leaves."""
    sphere((0, -.05, 0), (1.0, 1.05, .9), mat('Peach', (.9, .3, .2), rough=.45), 64)
    sphere((.2, .2, .3), (.75, .75, .65), mat('Blush', (.85, .08, .12), rough=.4, sss=.1), 48)
    tube([(0, 1.0, .5), (.05, .2, .95), (0, -.9, .6)], .035, mat('Crease', (.75, .2, .2), rough=.4))
    leaf((-.45, 1.0, .2), 140, .7); leaf((.4, 1.05, .2), 40, .6)

def lucky_coin():
    """A gold cash coin: a square hole in its middle and four raised marks round it."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.1, depth=.22, location=(0, 0, 0)); c = bpy.context.object
    bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .05; bv.segments = 5; bpy.ops.object.shade_smooth(); add(c, PAINTED_GOLD())
    bpy.ops.mesh.primitive_torus_add(major_radius=.98, minor_radius=.05, location=(0, 0, .11)); add(bpy.context.object, DARK_GOLD())
    rounded_box((.55, .55, .3), .04, mat('CoinHole', (.18, .0, .02), rough=.5), loc=(0, 0, .02))
    rounded_box((.7, .7, .06), .03, DARK_GOLD(), loc=(0, 0, .12))
    for x, y in ((0, .65), (0, -.65), (.65, 0), (-.65, 0)): rounded_box((.24, .24, .1), .04, DARK_GOLD(), loc=(x, y, .13))

def lucky_wild():
    """The WILD: a gold medallion with a red lacquer face, WILD across it, red silk tassels hanging below."""
    for x in (-.45, .45):
        tube([(x, -.9, 0), (x * 1.1, -1.4, 0)], .07, LACQUER()); sphere((x * 1.1, -1.5, 0), (.12, .2, .12), GOLD(), 24)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.15, depth=.3, location=(0, 0, -.05)); c = bpy.context.object
    bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .07; bv.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.95, depth=.3, location=(0, 0, .03)); bpy.ops.object.shade_smooth(); add(bpy.context.object, LACQUER())
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8; sphere((math.cos(a) * 1.05, math.sin(a) * 1.05, .14), (.07, .07, .07), mat('Pearl', (1, .97, .9), rough=.15, coat=1), 16)
    text('WILD', .62, .08, .025, mat('WildGold', (1, .85, .35), metallic=.6, rough=.15, emission=(1, .6, .1), strength=.3), loc=(0, -.02, .2))

def quick_plaque():
    """QUICK: a lightning bolt cracking behind a violet plaque, QUICK in gold across it."""
    bolt = [(.25, 1.25), (-.35, .1), (.02, .1), (-.3, -1.25), (.4, .25), (.05, .25), (.45, 1.25)]
    prism([(x * 1.2, y) for x, y in bolt], .1, -.2, mat('Bolt', (1, .85, .2), emission=(1, .75, .1), strength=2.5), .02)
    rounded_box((2.6, .95, .28), .3, GOLD(), loc=(0, 0, 0))
    rounded_box((2.42, .8, .28), .26, mat('QuickPlate', (.18, .03, .5), rough=.15, coat=1), loc=(0, 0, .05))
    text('QUICK', .62, .1, .025, mat('QuickGold', (1, .86, .35), metallic=.5, rough=.15, emission=(1, .65, .1), strength=.35), loc=(0, -.03, .22))

def bonus_scroll():
    """BONUS: a hanging red scroll with gold rods top and bottom, BONUS down it in gold."""
    rounded_box((1.15, 2.2, .1), .03, LACQUER(), loc=(0, 0, 0))
    rounded_box((.95, 2.0, .1), .02, mat('ScrollInner', (.75, .05, .05), rough=.3, coat=.6), loc=(0, 0, .03))
    for y in (1.15, -1.15):
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.1, depth=1.5, location=(0, y, .05)); r = bpy.context.object
        r.rotation_euler = (0, math.radians(90), 0); bpy.ops.object.shade_smooth(); add(r, GOLD())
        for x in (-.8, .8): sphere((x, y, .05), (.14, .14, .14), GOLD(), 24)
    for k, letter in enumerate('BONUS'):
        text(letter, .42, .05, .015, mat('ScrollGold', (1, .82, .3), metallic=.7, rough=.2, emission=(1, .55, .1), strength=.2), loc=(0, .8 - k * .4, .1))

QUICK_HIT = {'INGOT': gold_ingot, 'DRUM': lacquer_drum, 'CRACKER': firecrackers, 'PEACH': lucky_peach, 'COIN': lucky_coin,
    'A': lambda: card_rank('A', (.7, .02, .05)), 'K': lambda: card_rank('K', (.02, .2, .6)), 'Q': lambda: card_rank('Q', (.35, .02, .55)),
    'J': lambda: card_rank('J', (.0, .4, .12)), '10': lambda: card_rank('10', (.75, .35, .0)), '9': lambda: card_rank('9', (.02, .45, .5)),
    'WILD': lucky_wild, 'QUICK': quick_plaque, 'BONUS': bonus_scroll}
# ---------------------------------------------------------------- Wild Buffalo: the frontier cabinet's reels
FUR = lambda: mat('Fur', (.055, .022, .008), rough=.8, bump=.35, bump_scale=45)
MANE = lambda: mat('Mane', (.025, .012, .005), rough=.9, bump=.6, bump_scale=25)
BONE = lambda: mat('Horn', (.92, .86, .72), rough=.35, coat=.4)
def big_horns(y, span, scale):
    """The shared horns, grown: a bison's are thick and long."""
    before = set(bpy.context.scene.objects); horns(y, span, BONE())
    for o in set(bpy.context.scene.objects) - before: o.scale = (scale, scale, scale)
def bison_head():
    """A bison looking out: a shaggy dark mane, a broad brown face, pale curved horns, a dark muzzle and bright eyes."""
    sphere((0, .25, -.3), (1.25, 1.05, .8), MANE(), 48)
    for x, y in ((-.75, .55), (.75, .55), (0, .95), (-.45, .9), (.45, .9)): sphere((x, y, -.05), (.42, .38, .35), MANE(), 24)
    sphere((0, -.05, .25), (.72, .95, .6), FUR(), 48)
    sphere((0, -.75, .55), (.5, .38, .38), mat('Muzzle', (.06, .035, .02), rough=.4, coat=.3), 32)
    for x in (-.17, .17): sphere((x, -.8, .9), (.07, .05, .04), mat('Nostril', (0, 0, 0), rough=.6), 12)
    for x in (-.38, .38):
        sphere((x, .2, .75), (.11, .09, .07), mat('Eye', (.02, .01, .0), rough=.05, coat=1), 16)
        sphere((x + .03, .23, .81), (.03, .03, .02), mat('Glint', (1, 1, 1), emission=(1, 1, 1), strength=2), 8)
    big_horns(.3, 1.05, 1.9)
    for x in (-1.05, 1.05): sphere((x, .25, .1), (.22, .12, .1), FUR(), 16)

def bags_trio():
    """Three canvas money bags, the middle one in front."""
    for loc, size, rot in (((-.95, -.1, -.2), 1.3, 10), ((.95, -.1, -.2), 1.3, -10), ((0, -.25, .3), 1.55, 0)):
        before = set(bpy.context.scene.objects); group(money_bag, loc, size, (0, 0, rot))
        for o in set(bpy.context.scene.objects) - before:
            if o.type == 'MESH' and o.data.materials and o.data.materials[0].name.startswith('Canvas'): add(o, mat('BagCanvas', (.11, .065, .025), rough=.75, bump=.2, bump_scale=30))

def wood_bars(count):
    """One, two or three weathered planks bound with rope, BAR burned into each."""
    plank = mat('Plank', (.16, .075, .025), rough=.75, bump=.4, bump_scale=18)
    ink = mat('Burnt', (.08, .04, .02), rough=.7)
    gap, h = .1, .52
    top = (count * h + (count - 1) * gap) / 2
    for i in range(count):
        y = top - h / 2 - i * (h + gap)
        rounded_box((2.3, h, .22), .04, plank, loc=(0, y, 0))
        text('BAR', .38, .03, .008, mat('BarBrand', (.95, .78, .45), rough=.4, emission=(1, .6, .2), strength=.15), loc=(0, y - .01, .12))
        for x in (-.95, .95):
            bpy.ops.mesh.primitive_torus_add(major_radius=.2, minor_radius=.04, location=(x, y, 0), rotation=(0, math.radians(90), 0)); add(bpy.context.object, mat('Rope', (.62, .48, .26), rough=.9))

def dollar_coin():
    """BONUS: a gold coin with a raised $."""
    cash_coin()
    text('$', 1.1, .08, .02, DARK_GOLD(), loc=(0, -.02, .12))

def bull_wild():
    """The BULL: a red medallion ringed in gold, a bison's horns over it and 2X across it; it doubles the line it completes."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.1, depth=.26, location=(0, -.1, 0)); c = bpy.context.object
    b = c.modifiers.new('Bevel', 'BEVEL'); b.width = .06; b.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.92, depth=.28, location=(0, -.1, .04)); bpy.ops.object.shade_smooth(); add(bpy.context.object, mat('BullRed', (.6, .02, .02), rough=.12, coat=1))
    big_horns(.6, .95, 1.6)
    text('BULL', .42, .06, .015, mat('BullGold', (1, .82, .3), metallic=.6, rough=.2), loc=(0, .2, .2))
    text('2X', .62, .09, .02, mat('BullTwo', (1, .9, .45), metallic=.5, rough=.15, emission=(1, .6, .1), strength=.4), loc=(0, -.42, .2))

WILD_BUFFALO = {'BAGS': bags_trio, 'BAR3': lambda: wood_bars(3), 'BAR2': lambda: wood_bars(2), 'BAR1': lambda: wood_bars(1), 'BUFFALO': bison_head,
    'A': lambda: card_rank('A', (.85, .45, .0)), 'K': lambda: card_rank('K', (.02, .25, .7)), 'Q': lambda: card_rank('Q', (.7, .02, .05)),
    'J': lambda: card_rank('J', (.0, .45, .15)), 'TEN': lambda: card_rank('10', (.4, .05, .6)), 'SCATTER': dollar_coin, 'WILD2': bull_wild}
# ---------------------------------------------------------------- Fruit Rush: the fruit stand
def pineapple():
    """A pineapple: a golden diamond-scaled body under a crown of spiky leaves."""
    skin = mat('PineSkin', (.9, .48, .02), rough=.35, coat=.4, bump=.4, bump_scale=10)
    sphere((0, -.35, 0), (.72, .95, .62), skin, 64)
    # The criss-cross of the skin: two sets of dark ridges round the body, each scale a raised golden bead.
    ridge = mat('PineRidge', (.3, .12, .0), rough=.45)
    for k in range(-4, 5):
        for sign in (1, -1):
            pts = [(.72 * math.sin(t) * math.sqrt(max(0, 1 - ((y + .35) / .95) ** 2)), y, .62 * math.cos(t) * math.sqrt(max(0, 1 - ((y + .35) / .95) ** 2)))
                   for y, t in ((-1.15 + j * .16, sign * (k * .32 + (-1.15 + j * .16) * .9)) for j in range(13)) if abs(t) < 1.45]
            if len(pts) > 2: tube(pts, .022, ridge)
    bead = mat('PineBead', (1, .72, .12), rough=.3, coat=.5)
    for row in range(6):
        for i in range(-3, 4):
            y = -1.05 + row * .3 + (i % 2) * .15; f = math.sqrt(max(0, 1 - ((y + .35) / .95) ** 2)); t = i * .32
            if f > .3 and abs(t) < 1.2: sphere((.74 * f * math.sin(t), y, .64 * f * math.cos(t)), (.05, .05, .03), bead, 12)
    crown = mat('PineLeaf', (.05, .38, .06), rough=.3, coat=.5)
    for k, (a, length) in enumerate(((0, 1.35), (-24, 1.15), (24, 1.15), (-50, .95), (50, .95), (-12, 1.25), (12, 1.25), (-72, .7), (72, .7))):
        o = sphere((math.sin(math.radians(a)) * length * .45, .5 + math.cos(math.radians(a)) * length * .45, -.05 * (k % 2)), (.13, length * .55, .05), crown, 24)
        o.rotation_euler = (0, 0, math.radians(-a))

def plum():
    """A plum: a deep violet fruit with a soft bloom, its cleft down one side, a stem and a leaf."""
    skin = mat('Plum', (.2, .0, .2), rough=.25, coat=.6, sss=.15)
    sphere((0, -.05, 0), (.92, .98, .85), skin, 64)
    tube([(.05, .1, .82), (.0, -.4, .86), (-.05, -.85, .5)], .025, mat('PlumCleft', (.12, .0, .12), rough=.3))
    tube([(0, .88, .1), (.08, 1.15, .1), (.2, 1.3, .05)], .045, STEM())
    leaf((.5, 1.12, .15), -20, .55)

def dragon_fruit():
    """A dragon fruit: a hot pink bulb with green-tipped scales curling up from it."""
    skin = mat('DragonSkin', (.85, .02, .35), rough=.2, coat=.7, sss=.1)
    sphere((0, -.1, 0), (.8, 1.0, .75), skin, 64)
    tip = mat('DragonTip', (.25, .6, .05), rough=.3, coat=.4)
    # Scales lie flat on the skin, each turned to face out from the fruit, pointing up, its tip green.
    for k in range(14):
        a = k * 2 * math.pi / 7 + (k // 7) * math.pi / 7; y = -.55 + (k // 7) * .62
        f = math.sqrt(max(.05, 1 - ((y + .1) / 1.0) ** 2))
        pos = Vector((.8 * f * math.cos(a), y, .75 * f * math.sin(a)))
        normal = Vector((pos.x / .8 ** 2, (pos.y + .1) / 1.0 ** 2, pos.z / .75 ** 2)).normalized()
        side = Vector((0, 1, 0)).cross(normal).normalized(); up = normal.cross(side)
        o = sphere(pos + normal * .02, (.16, .36, .04), skin, 24)
        o.rotation_euler = Matrix((side, up, normal)).transposed().to_euler()
        sphere(pos + normal * .06 + up * .34, (.06, .08, .04), tip, 16)
    for a in (-40, -20, 0, 20, 40):
        o = sphere((math.sin(math.radians(a)) * .35, .95, 0), (.12, .42, .05), mat('DragonCrown', (.85, .05, .4), rough=.2, coat=.7), 20); o.rotation_euler = (0, 0, math.radians(-a))

def lucky_star():
    """The top prize: a gold star on a blue enamel disc ringed in gold, LUCKY across it."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.12, depth=.2, location=(0, 0, -.25)); c = bpy.context.object
    b = c.modifiers.new('Bevel', 'BEVEL'); b.width = .05; b.segments = 4; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.98, depth=.22, location=(0, 0, -.22)); bpy.ops.object.shade_smooth()
    add(bpy.context.object, mat('LuckyBlue', (.02, .12, .7), rough=.08, coat=1))
    star()
    for o in bpy.context.scene.objects:
        if o.name.startswith('Star'): o.scale = (.82, .82, .82)
    text('LUCKY', .36, .06, .015, mat('LuckyInk', (1, 1, 1), rough=.2, coat=.6, emission=(1, .9, .6), strength=.3), loc=(0, -.1, .4))

def bonus_bell():
    """BONUS: a gold bell with a red ribbon reading BONUS across its waist."""
    bell()
    rounded_box((2.5, .52, .14), .08, mat('BellRibbon', (.75, .0, .05), rough=.15, coat=1), loc=(0, -.25, .7))
    text('BONUS', .4, .05, .012, mat('BellInk', (1, .85, .35), metallic=.6, rough=.2), loc=(0, -.27, .8))

def gold_medal():
    """The gold medal (wild in the medal games): a gold disc with a raised star on a blue and red ribbon."""
    for side, colour in ((-1, (.02, .15, .65)), (1, (.7, .02, .05))):
        o = prism([(0, .0), (side * .55, 1.35), (side * .15, 1.45), (side * -.2, .1)], .06, -.15, mat('Ribbon', colour, rough=.3, coat=.4), .02)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.95, depth=.24, location=(0, -.3, 0)); c = bpy.context.object
    b = c.modifiers.new('Bevel', 'BEVEL'); b.width = .07; b.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.8, depth=.26, location=(0, -.3, .02)); bpy.ops.object.shade_smooth(); add(bpy.context.object, SATIN_GOLD())
    bpy.ops.mesh.primitive_torus_add(major_radius=.8, minor_radius=.045, location=(0, -.3, .14)); add(bpy.context.object, GOLD()); bpy.ops.object.shade_smooth()
    pts = [((.32 if i % 2 == 0 else .13) * math.sin(i * math.pi / 5), -.02 + (.32 if i % 2 == 0 else .13) * math.cos(i * math.pi / 5)) for i in range(10)]
    prism(pts, .06, .22, mat('MedalStar', (.75, .02, .05), rough=.15, coat=1), .015)
    text('WILD', .42, .07, .02, mat('MedalInk', (.7, .02, .05), rough=.15, coat=1), loc=(0, -.5, .2))

FRUIT_STAND = {'STAR': lucky_star, 'BAR': bar, 'SEVEN': lambda: colour_seven(RED_ENAMEL), 'DRAGON': dragon_fruit, 'MELON': watermelon,
    'GRAPE': grape, 'PINEAPPLE': pineapple, 'PLUM': plum, 'ORANGE': orange, 'LEMON': lemon, 'CHERRY': cherry, 'SCATTER': bonus_bell, 'WILD1': gold_medal}
# ---------------------------------------------------------------- Jade Fortune (243 ways)
JADE_STONE = lambda: mat('Jade', (.04, .5, .26), rough=.1, coat=1, sss=.3)
def crane():
    """A red-crowned crane in flight, drawn flat to the reel: wings raised in a V with black flight feathers, a long
    white neck reaching up to the right, a red crown and a gold beak, legs trailing behind."""
    white, black = WHITE(), BLACK()
    sphere((-.1, -.35, 0), (.75, .34, .3), white, 48)
    for side in (-1, 1):
        wing = [(.0 * side, -.2), (side * .55, .9), (side * 1.05, 1.3), (side * 1.2, .95), (side * .9, .3), (side * .35, -.35)]
        prism(wing, .08, .05, white, .03)
        prism([(side * .55, .9), (side * 1.05, 1.3), (side * 1.2, .95), (side * .95, .55)], .1, .08, black, .02)
    tube([(.5, -.3, .05), (.95, -.05, .1), (1.15, .45, .12)], .1, white)
    sphere((1.18, .55, .14), (.17, .15, .14), white, 32)
    sphere((1.16, .66, .26), (.09, .06, .05), mat('Crown', (.85, .02, .05), rough=.2, coat=1), 16)
    sphere((1.24, .58, .26), (.03, .03, .03), black, 12)
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=.055, radius2=0, depth=.5, location=(1.48, .5, .14)); b = bpy.context.object
    b.rotation_euler = (0, math.radians(90), math.radians(-12)); add(b, GOLD())
    prism([(-.75, -.25), (-1.2, -.05), (-1.15, -.55), (-.75, -.45)], .06, .04, black, .02)
    for dy in (-.05, .05): tube([(-.6, -.55 + dy, -.05), (-1.1, -.85 + dy, -.05), (-1.45, -1.0 + dy, -.05)], .03, mat('Leg', (.25, .25, .28), rough=.5))

def lion_head():
    """A gold guardian lion's face: a ring of curled mane, jade eyes, a broad nose and an open red mouth."""
    for i in range(16):
        a = i * math.pi / 8; sphere((math.cos(a) * 1.0, math.sin(a) * 1.0, -.1), (.3, .3, .25), DARK_GOLD(), 24)
    for i in range(10):
        a = i * math.pi / 5 + .3; sphere((math.cos(a) * .72, math.sin(a) * .72, .05), (.22, .22, .2), GOLD(), 24)
    sphere((0, 0, .05), (.78, .74, .5), GOLD(), 64)
    for x in (-.32, .32):
        sphere((x, .2, .45), (.15, .11, .08), JADE_STONE(), 24); sphere((x, .2, .5), (.06, .05, .04), BLACK(), 12)
        sphere((x * 1.05, .4, .42), (.2, .07, .07), DARK_GOLD(), 16)
    sphere((0, -.08, .55), (.22, .16, .14), DARK_GOLD(), 24)
    sphere((0, -.42, .38), (.3, .14, .12), mat('Mouth', (.6, .02, .04), rough=.3, coat=.6), 24)
    for x in (-.14, .14): sphere((x, -.36, .46), (.05, .07, .04), WHITE(), 12)
    sphere((0, .78, .3), (.12, .12, .1), mat('Pearl', (1, .97, .9), rough=.15, coat=1), 16)

def gold_koi():
    """A leaping gold koi drawn flat to the reel: one scaled body arching up to the right, jade fins and a fanned tail."""
    skin = mat('KoiGold', (1, .7, .2), metallic=1, rough=.25, bump=.5, bump_scale=140)
    body = sphere((0, 0, 0), (1.05, .5, .38), skin, 64); body.rotation_euler = (0, 0, math.radians(25))
    sphere((.82, .42, .08), (.36, .3, .3), skin, 48)
    fin = mat('KoiFin', (.1, .65, .4), rough=.15, coat=.6, sss=.4)
    prism([(-.85, -.35), (-1.65, .2), (-1.35, -.5), (-1.5, -1.15)], .06, 0, fin, .03)
    prism([(-.15, .3), (.45, .55), (-.4, .95)], .05, 0, fin, .02)
    prism([(.1, -.4), (.5, -.35), (0, -.9)], .05, .1, fin, .02)
    sphere((.98, .52, .3), (.08, .08, .06), BLACK(), 16); sphere((1.0, .55, .35), (.025, .025, .02), WHITE(), 8)
    for dz in (-.1, .1): tube([(1.08, .3, dz), (1.35, .05, dz * 2), (1.45, -.2, dz * 2)], .02, GOLD())
    for i in range(4): sphere((1.35 + i * .12, .75 + i * .2, .1), (.05 + i * .015,) * 3, mat('Bubble', (.7, .95, 1), rough=0, coat=1), 16)

def turtle_parts():
    """A jade-shelled turtle: plates edged in gold, gold head, legs and tail."""
    sphere((0, 0, 0), (1.05, 1.2, .55), JADE_STONE(), 64)
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=.07, location=(0, 0, -.05)); t = bpy.context.object; t.scale = (1.05, 1.2, 1); add(t, GOLD())
    for x, y in ((0, 0), (0, .55), (0, -.55), (.48, .28), (-.48, .28), (.48, -.28), (-.48, -.28)):
        z = .55 * math.sqrt(max(0, 1 - (x / 1.05) ** 2 - (y / 1.2) ** 2)) + .02
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=.24, depth=.08, location=(x, y, z)); h = bpy.context.object
        add(h, mat('Plate', (.08, .62, .34), rough=.08, coat=1, sss=.2))
        bpy.ops.mesh.primitive_torus_add(major_radius=.24, minor_radius=.02, major_segments=6, location=h.location); add(bpy.context.object, GOLD())
    sphere((0, 1.45, .05), (.3, .35, .25), GOLD(), 32)
    for x in (-.12, .12): sphere((x, 1.65, .18), (.05, .05, .04), BLACK(), 12)
    for x, y in ((.85, .75), (-.85, .75), (.8, -.8), (-.8, -.8)): sphere((x, y, -.15), (.28, .2, .14), GOLD(), 24)
    sphere((0, -1.35, -.1), (.1, .2, .08), GOLD(), 16)

def turtle(): tilted(turtle_parts, (-20, 0, 0))

def red_envelope():
    """A red gift envelope: gold-edged lacquer, its flap folded down, a gold cash coin pressed on the front."""
    rounded_box((1.5, 2.05, .12), .06, LACQUER(), loc=(0, 0, 0))
    rounded_box((1.58, 2.13, .08), .06, GOLD(), loc=(0, 0, -.03))
    prism([(-.75, 1.0), (.75, 1.0), (0, .25)], .04, .07, mat('Flap', (.45, .0, .02), rough=.12, coat=1), .01)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=.42, depth=.08, location=(0, -.15, .1)); bpy.ops.object.shade_smooth(); add(bpy.context.object, GOLD())
    rounded_box((.22, .22, .12), .02, LACQUER(), loc=(0, -.15, .12))
    for i in range(4):
        a = i * math.pi / 2; rounded_box((.1, .1, .05), .02, DARK_GOLD(), loc=(math.cos(a) * .27, -.15 + math.sin(a) * .27, .15))

DRAGON_FACES = {'JADE': ((.04, .5, .26), (.6, 1, .7)), 'WHITE': ((.85, .88, .9), (1, 1, 1)), 'RED': ((.75, .02, .04), (1, .4, .3)),
                'BLACK': ((.03, .03, .05), (.5, .5, .6)), 'BLUE': ((.02, .2, .75), (.4, .7, 1)), 'GOLD': ((1, .7, .15), (1, .9, .5))}
def dragon_medallion(face, label=None):
    """A dragon coiled on a medallion: a gold rim round a face in the dragon's colour, the dragon's body a scaled coil
    with its horned head rising in the middle. Labelled WILD for the reels; plain for the choice of free games."""
    colour, glow = DRAGON_FACES[face]
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.2, depth=.28, location=(0, 0, -.1)); c = bpy.context.object
    bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .07; bv.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.0, depth=.3, location=(0, 0, -.05)); bpy.ops.object.shade_smooth()
    add(bpy.context.object, mat('Face' + face, colour, metallic=.6 if face == 'GOLD' else 0, rough=.12, coat=1, sss=.2 if face == 'JADE' else 0))
    scale = DARK_GOLD if face == 'GOLD' else GOLD
    body = [(math.cos(t) * (.75 - t * .07), math.sin(t) * (.75 - t * .07), .15 + t * .02) for t in [i * .25 for i in range(24)]]
    tube(body, .13, scale())
    for x, y, z in body[::2]: sphere((x, y, z + .08), (.08, .08, .05), mat('Scale' + face, glow, rough=.2, coat=.6), 12)
    # The head, in profile facing right: a long snout, an open jaw, a fiery eye, swept-back horns and a spiked mane.
    head = sphere((.12, .22, .5), (.42, .22, .2), scale(), 32); head.rotation_euler = (0, 0, math.radians(18))
    jaw = sphere((.18, .02, .45), (.34, .1, .12), scale(), 24); jaw.rotation_euler = (0, 0, math.radians(-12))
    sphere((.2, .13, .45), (.24, .06, .08), mat('Mouth', (.6, .02, .04), rough=.3), 16)
    sphere((-.02, .32, .66), (.08, .06, .05), mat('Eye', (1, .15, .05), emission=(1, .2, .05), strength=2), 16)
    for k, (x, y) in enumerate(((-.2, .38), (-.12, .42))):
        bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=.06, radius2=0, depth=.6, location=(x - .2, y + .12, .6 + k * .05)); h = bpy.context.object
        h.rotation_euler = (0, math.radians(-70), math.radians(150 + k * 12)); add(h, scale())
    for k in range(5):
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=.07, radius2=0, depth=.28, location=(-.3 - k * .1, .15 - k * .08, .5)); m = bpy.context.object
        m.rotation_euler = (0, math.radians(-80), math.radians(200 + k * 10)); add(m, mat('Mane' + face, glow, rough=.25, coat=.5))
    tube([(.5, .12, .5), (.75, .0, .55), (.9, .1, .6)], .018, scale()); tube([(.5, .08, .48), (.7, -.12, .5), (.82, -.2, .55)], .018, scale())
    if label:
        rounded_box((1.7, .5, .12), .1, mat('WildPlate', (.45, .0, .02), rough=.1, coat=1), loc=(0, -.82, .5))
        text(label, .44, .07, .02, mat('WildText', (1, .88, .45), metallic=.5, rough=.15, emission=(1, .6, .1), strength=.3), loc=(0, -.84, .6))

def jade_coin():
    """The COIN scatter: a gold cash coin with a jade ring set round its square hole."""
    lucky_coin()
    bpy.ops.mesh.primitive_torus_add(major_radius=.55, minor_radius=.06, location=(0, 0, .14)); add(bpy.context.object, JADE_STONE()); bpy.ops.object.shade_smooth()

JADE_FORTUNE = {'CRANE': crane, 'LION': lion_head, 'KOI': gold_koi, 'TURTLE': turtle, 'ENVELOPE': red_envelope,
    'A': lambda: card_rank('A', (.75, .05, .1)), 'K': lambda: card_rank('K', (.05, .45, .25)), 'Q': lambda: card_rank('Q', (.85, .55, .0)),
    'J': lambda: card_rank('J', (.05, .2, .65)), '10': lambda: card_rank('10', (.7, .02, .05)), '9': lambda: card_rank('9', (.05, .5, .2)),
    'WILD': lambda: dragon_medallion('JADE', 'WILD'), 'COIN': jade_coin,
    **{f'D{face}': (lambda f=face: dragon_medallion(f)) for face in ('WHITE', 'RED', 'BLACK', 'BLUE', 'GOLD')}}
# ---------------------------------------------------------------- Citrus Coast (30 lines)
def bow_bell():
    """The WILD: a gold bell tied with a green and red bow, WILD on a green plaque across its waist."""
    bell()
    for side in (-1, 1):
        loop = sphere((side * .42, .95, .55), (.36, .2, .1), mat('BowRed', (.8, .02, .05), rough=.2, coat=1, sss=.1), 32); loop.rotation_euler = (0, 0, side * math.radians(20))
        sphere((side * .3, .62, .5), (.1, .32, .06), mat('BowTail', (.75, .02, .04), rough=.2, coat=1), 24)
    sphere((0, .95, .6), (.14, .12, .1), mat('BowKnot', (.05, .55, .15), rough=.2, coat=1), 24)
    for x in (-.12, .12): sphere((x, 1.08, .66), (.06, .06, .06), mat('Holly', (.85, .02, .04), rough=.1, coat=1), 16)
    rounded_box((2.2, .5, .14), .08, mat('WildGreen', (.02, .4, .12), rough=.15, coat=1), loc=(0, -.3, .7))
    text('WILD', .42, .05, .012, mat('WildInk', (1, .88, .4), metallic=.6, rough=.2, emission=(1, .6, .1), strength=.25), loc=(0, -.32, .8))

def triple_seven():
    """The 777 scatter: a red 7 on a gold sunburst, 777 across a red ribbon below it."""
    for i in range(12):
        a = i * math.pi / 6
        ray = prism([(0, 0), (math.cos(a - .12) * 1.15, math.sin(a - .12) * 1.15), (math.cos(a + .12) * 1.15, math.sin(a + .12) * 1.15)], .04, -.3, GOLD(), .01)
    colour_seven(RED_ENAMEL)
    rounded_box((2.3, .5, .14), .08, mat('SevensRibbon', (.7, .0, .04), rough=.15, coat=1), loc=(0, -.85, .5))
    text('777', .44, .06, .015, mat('SevensInk', (1, .85, .35), metallic=.6, rough=.2), loc=(0, -.87, .6))

def lucky_medallion():
    """The LUCKY bonus: a gold medallion with a violet face, LUCKY across it, studded with gems."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.15, depth=.28, location=(0, 0, -.05)); c = bpy.context.object
    bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .07; bv.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.92, depth=.3, location=(0, 0, .02)); bpy.ops.object.shade_smooth()
    add(bpy.context.object, mat('LuckyFace', (.3, .05, .65), rough=.1, coat=1))
    for i in range(8):
        a = i * math.pi / 4
        sphere((math.cos(a) * 1.04, math.sin(a) * 1.04, .14), (.08, .08, .07), mat('Gem', [(1, .05, .3), (.1, .5, 1), (.1, .9, .4), (1, .8, .1)][i % 4], rough=0, coat=1), 16)
    text('LUCKY', .44, .07, .02, mat('LuckyInk', (1, .85, .3), metallic=.6, rough=.15, emission=(1, .55, .1), strength=.3), loc=(0, -.02, .2))

CITRUS_COAST = {'BAR': bar, 'CHERRY': cherry, 'LEMON': lemon, 'PLUM': plum, 'MELON': watermelon, 'GRAPE': grape, 'ORANGE': orange,
    'WILD': bow_bell, 'SEVENS': triple_seven, 'LUCKY': lucky_medallion}
# ---------------------------------------------------------------- Jungle Titan (1,600 ways)
KHAKI = lambda: mat('Khaki', (.48, .36, .17), rough=.55, bump=.2, bump_scale=60)
def pith_helmet():
    """An explorer's pith helmet: a domed khaki crown, a wide brim, a dark band and a brass vent on top."""
    sphere((0, .15, 0), (.95, .82, .7), KHAKI(), 64)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.45, depth=.1, location=(0, -.35, -.25)); b = bpy.context.object
    b.scale = (1, .55, 1); bv = b.modifiers.new('Bevel', 'BEVEL'); bv.width = .04; bv.segments = 4; bpy.ops.object.shade_smooth(); add(b, KHAKI())
    bpy.ops.mesh.primitive_torus_add(major_radius=.92, minor_radius=.08, location=(0, -.1, -.08)); t = bpy.context.object; t.scale = (1, .62, 1); add(t, mat('Band', (.18, .1, .04), rough=.4))
    sphere((0, .55, .62), (.14, .14, .08), GOLD(), 24)

def amber_fossil():
    """A cut amber gem glowing from inside, a dark fossil insect caught in it."""
    gem = mat('Amber', (1, .45, .02), rough=.05, coat=1, emission=(1, .4, 0), strength=.6)
    g = gem.node_tree.nodes['Principled BSDF']; g.inputs['Transmission Weight'].default_value = .7; g.inputs['IOR'].default_value = 1.55
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1.1, location=(0, 0, 0)); o = bpy.context.object; o.scale = (1, 1.15, .6); add(o, gem)
    bug = mat('Bug', (.06, .03, .01), rough=.4)
    sphere((0, .1, .15), (.22, .38, .12), bug, 24); sphere((0, .55, .15), (.14, .14, .1), bug, 16)
    for side in (-1, 1):
        for k in range(3): tube([(side * .15, -.1 + k * .2, .15), (side * .5, -.25 + k * .25, .1)], .02, bug)
        prism([(side * .1, .1), (side * .7, .45), (side * .6, -.05)], .01, .2, mat('Wing', (.4, .3, .1), rough=.2), .005)

def golden_idol():
    """A golden temple idol's head: a square jaw, a heavy brow, emerald eyes and a stepped crown."""
    rounded_box((1.3, 1.5, .8), .2, GOLD(), loc=(0, -.1, 0))
    rounded_box((1.5, .25, .9), .08, DARK_GOLD(), loc=(0, .35, .1))
    for x in (-.32, .32): sphere((x, .12, .42), (.14, .1, .08), mat('Emerald', (.05, .8, .3), rough=0, coat=1), 24)
    rounded_box((.25, .45, .3), .08, DARK_GOLD(), loc=(0, -.15, .45))
    rounded_box((.8, .12, .2), .05, mat('IdolMouth', (.2, .08, .02), rough=.4), loc=(0, -.6, .42))
    for k, w in enumerate((1.4, 1.0, .6)): rounded_box((w, .22, .7), .06, GOLD(), loc=(0, .75 + k * .24, 0))

def box_camera():
    """An old film camera: a black box, two film reels on top, a brass lens and a hand crank."""
    rounded_box((1.7, 1.0, .9), .1, mat('CamBody', (.06, .06, .07), rough=.3, coat=.6), loc=(0, -.2, 0))
    for x in (-.45, .45):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=.45, depth=.18, location=(x, .72, .1)); bpy.ops.object.shade_smooth(); add(bpy.context.object, mat('Reel', (.12, .12, .14), metallic=1, rough=.3))
        bpy.ops.mesh.primitive_torus_add(major_radius=.45, minor_radius=.04, location=(x, .72, .2)); add(bpy.context.object, GOLD())
        for k in range(3):
            a = k * 2 * math.pi / 3; sphere((x + math.cos(a) * .24, .72 + math.sin(a) * .24, .22), (.08, .08, .03), mat('ReelHole', (.03, .03, .04)), 12)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=.32, depth=.6, location=(0, -.2, .6)); bpy.ops.object.shade_smooth(); add(bpy.context.object, GOLD())
    sphere((0, -.2, .92), (.25, .25, .06), mat('Glass', (.4, .6, .9), rough=0, coat=1), 32)
    tube([(.85, -.2, 0), (1.15, -.2, .1), (1.2, -.5, .1)], .05, GOLD())

def steamship():
    """The steamship, stretched upward so it fills a square cell instead of a thin strip."""
    before = set(bpy.context.scene.objects); steamship_parts()
    pivot = bpy.data.objects.new('ShipPivot', None); bpy.context.scene.collection.objects.link(pivot)
    for o in set(bpy.context.scene.objects) - before - {pivot}:
        if o.parent is None: o.parent = pivot
    pivot.scale = (1, 1.7, 1)

def steamship_parts():
    """A steamship on the sea: a dark hull with a red waterline, a white deck house and three red funnels."""
    prism([(-1.5, -.2), (1.6, -.2), (1.3, -.75), (-1.3, -.75)], .7, -.1, mat('Hull', (.05, .05, .08), rough=.3, coat=.6), .03)
    rounded_box((2.7, .12, .72), .03, mat('Waterline', (.7, .05, .05), rough=.3), loc=(0, -.7, -.1))
    rounded_box((1.9, .4, .5), .05, WHITE(), loc=(0, .05, -.1))
    for x in (-.55, 0, .55):
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.16, depth=.7, location=(x, .55, -.1)); f = bpy.context.object
        f.rotation_euler = (math.radians(-90), 0, 0); bpy.ops.object.shade_smooth(); add(f, mat('Funnel', (.75, .3, .05), rough=.3, coat=.5))
        rounded_box((.34, .1, .34), .04, BLACK(), loc=(x, .9, -.1))
    sphere((0, -.9, -.3), (1.75, .22, .35), mat('Sea', (.05, .3, .6), rough=.1, coat=1), 32)

def tiki_totem():
    """A carved tiki totem: stacked faces in teal and red with wide eyes and a grimacing mouth."""
    wood = mat('Totem', (.4, .22, .1), rough=.6, bump=.3, bump_scale=30)
    rounded_box((1.2, 2.0, .8), .15, wood, loc=(0, 0, 0))
    for y, colour in ((.45, (.05, .55, .55)), (-.45, (.75, .1, .05))):
        rounded_box((1.3, .25, .9), .06, mat('TotemPaint', colour, rough=.3, coat=.5), loc=(0, y + .25, 0))
        for x in (-.28, .28): sphere((x, y, .4), (.16, .16, .08), WHITE(), 16); sphere((x, y, .45), (.07, .07, .05), BLACK(), 12)
        rounded_box((.7, .14, .2), .05, mat('TotemMouth', (.9, .9, .85), rough=.3), loc=(0, y - .25, .4))

def titan_medallion(colour=(.35, .05, .55), label='WILD'):
    """The titan: a giant ape's fist raised from a stone medallion in the titan's colour, WILD across the bottom."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.15, depth=.28, location=(0, 0, -.1)); c = bpy.context.object
    bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .07; bv.segments = 5; bpy.ops.object.shade_smooth(); add(c, GOLD())
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.98, depth=.3, location=(0, 0, -.05)); bpy.ops.object.shade_smooth()
    add(bpy.context.object, mat('TitanFace', colour, rough=.15, coat=1))
    # A roaring gorilla's face: a furred head, a heavy brow, a bare grey face, red eyes and fangs bared.
    fur = mat('Fur', (.07, .06, .09), rough=.7, bump=.6, bump_scale=120)
    sphere((0, .1, .3), (.72, .74, .42), fur, 48)
    for x in (-.68, .68): sphere((x, .15, .3), (.14, .2, .1), fur, 24)
    skin = mat('ApeSkin', (.2, .18, .22), rough=.45, bump=.2, bump_scale=60)
    sphere((0, .38, .62), (.52, .13, .14), skin, 32)
    sphere((0, -.12, .6), (.45, .38, .22), skin, 48)
    for x in (-.2, .2):
        sphere((x, .22, .72), (.09, .06, .05), mat('ApeEye', (1, .15, .02), emission=(1, .2, 0), strength=3), 16)
        sphere((x * .45, -.02, .8), (.05, .04, .04), BLACK(), 12)
    sphere((0, -.33, .72), (.3, .14, .1), mat('ApeMouth', (.45, .02, .05), rough=.3), 32)
    for x in (-.17, .17):
        for down in (1, -1):
            bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=.04, radius2=0, depth=.16, location=(x, -.33 + down * .07, .8)); f = bpy.context.object
            f.rotation_euler = (math.radians(90 if down > 0 else -90), 0, 0); add(f, WHITE())
    if label:
        rounded_box((1.7, .45, .12), .1, mat('WildPlate', (.75, .1, .02), rough=.15, coat=1), loc=(0, -.78, .45))
        text(label, .4, .06, .015, mat('WildInk', (1, .85, .3), metallic=.6, rough=.2, emission=(1, .55, .1), strength=.3), loc=(0, -.8, .55))

def tower_scatter():
    """The TOWER scatter: a stepped skyscraper in pink and gold against a violet starburst, SCATTER across it."""
    for i in range(12):
        a = i * math.pi / 6
        prism([(0, 0), (math.cos(a - .14) * 1.2, math.sin(a - .14) * 1.2), (math.cos(a + .14) * 1.2, math.sin(a + .14) * 1.2)], .04, -.3, mat('Burst', (.5, .1, .8), rough=.2, emission=(.6, .1, 1), strength=.4), .01)
    for k, (w, h) in enumerate(((.9, .7), (.7, .55), (.5, .45), (.3, .35))):
        rounded_box((w, h, .4), .03, mat('Tower', (.95, .4, .7), rough=.2, coat=1), loc=(0, -.6 + sum(x[1] for x in ((.9, .7), (.7, .55), (.5, .45), (.3, .35))[:k]) + h / 2, 0))
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=.08, radius2=0, depth=.6, location=(0, 1.75, 0)); s = bpy.context.object; s.rotation_euler = (math.radians(-90), 0, 0); add(s, GOLD())
    for y in (-.3, .15, .5, .85): rounded_box((.95, .04, .45), .01, GOLD(), loc=(0, y, 0))
    rounded_box((2.1, .45, .12), .08, mat('ScatterPlate', (.55, .02, .4), rough=.15, coat=1), loc=(0, -.85, .35))
    text('SCATTER', .32, .05, .012, mat('ScatterInk', (1, .85, .3), metallic=.6, rough=.2), loc=(0, -.87, .45))

JUNGLE_TITAN = {'HELMET': pith_helmet, 'AMBER': amber_fossil, 'IDOL': golden_idol, 'CAMERA': box_camera, 'SHIP': steamship, 'TOTEM': tiki_totem,
    'A': lambda: card_rank('A', (.75, .05, .5)), 'K': lambda: card_rank('K', (.85, .4, .0)), 'Q': lambda: card_rank('Q', (.85, .6, .05)),
    'J': lambda: card_rank('J', (.05, .25, .75)), '10': lambda: card_rank('10', (.8, .05, .05)),
    'WILD': titan_medallion, 'TOWER': tower_scatter,
    'GREEN': lambda: titan_medallion((.05, .5, .15), '15 SPINS'), 'BLUE': lambda: titan_medallion((.05, .2, .75), '10 SPINS'), 'RED': lambda: titan_medallion((.7, .04, .04), '5 SPINS')}
# ---------------------------------------------------------------- Cheeky Monkey (20 lines)
def banana_bunch():
    """A bunch of three ripe bananas fanning out from one green stem, each a curved crescent."""
    skin = mat('Banana', (1, .76, .06), rough=.35, coat=.4)
    stem = (0, 1.0, 0)
    for k, fan in enumerate((-32, 0, 32)):
        f = math.radians(fan); pts = []
        for i in range(11):
            t = i / 10; a = math.radians(-20 + t * 130)          # an arc bowing outward and down from the stem
            x, y = math.sin(a) * 1.1 - .38, math.cos(a) * 1.1 - .1
            pts.append((stem[0] + (x * math.cos(f) - (y - 1.0) * math.sin(f)) * .95, stem[1] + (x * math.sin(f) + (y - 1.0) * math.cos(f)) * .95 - .05, (k - 1) * .12))
        tube(pts, .22, skin)
        sphere(pts[0], (.16, .16, .16), skin, 16)
        sphere(pts[-1], (.12, .12, .12), mat('BananaTip', (.3, .2, .05), rough=.5), 16)
    tube([(0, 1.0, 0), (.05, 1.35, .05)], .1, mat('BananaStem', (.35, .5, .1), rough=.5))
    sphere((0, .98, 0), (.16, .14, .16), mat('BananaStem2', (.4, .45, .12), rough=.5), 16)

def toucan():
    """A toucan perched side on: black body, white chest, a huge orange and yellow beak, blue eye ring."""
    black, white = BLACK(), WHITE()
    sphere((-.15, -.1, 0), (.62, .85, .5), black, 48)
    sphere((.18, .15, .25), (.32, .45, .2), mat('Chest', (1, .95, .7), rough=.3), 32)
    sphere((.05, .75, .05), (.42, .38, .38), black, 32)
    sphere((.2, .82, .32), (.12, .12, .06), mat('EyeRing', (.1, .55, 1), rough=.2, coat=1), 16); sphere((.22, .84, .37), (.05, .05, .04), black, 12)
    beak = sphere((.72, .68, .08), (.6, .22, .24), mat('Beak', (1, .5, .02), rough=.15, coat=1), 32); beak.rotation_euler = (0, 0, math.radians(-14))
    sphere((.5, .76, .14), (.3, .17, .22), mat('BeakTop', (1, .86, .1), rough=.15, coat=1), 24)
    sphere((1.24, .55, .06), (.1, .09, .1), mat('BeakTip', (.8, .05, .05), rough=.2), 16)
    prism([(-.45, -.8), (-.6, -1.5), (-.25, -1.45), (-.1, -.85)], .1, .05, black, .02)
    tube([(-.6, -1.0, -.1), (.6, -1.0, -.1)], .07, mat('Branch', (.3, .17, .07), rough=.6))

def jungle_snake():
    """A coiled green snake rearing its head, yellow belly and a forked red tongue."""
    skin = mat('Snake', (.15, .6, .12), rough=.3, coat=.6, bump=.3, bump_scale=80)
    coil = [(math.cos(t) * (.85 - t * .06), math.sin(t) * (.5 - t * .03) - .5, t * .05) for t in [i * .3 for i in range(22)]]
    tube(coil, .2, skin)
    neck = [(.1, -.4, .4), (.15, .2, .45), (0, .7, .4)]
    tube(neck, .19, skin)
    sphere((0, .82, .4), (.3, .22, .2), skin, 32)
    for x in (-.12, .12): sphere((x, .92, .55), (.06, .05, .04), mat('SnakeEye', (1, .9, .1), emission=(1, .8, .1), strength=.5), 12)
    tube([(0, .62, .5), (0, .45, .6), (-.05, .35, .62)], .02, mat('Tongue', (.85, .05, .05), rough=.3))

def bongo_drums():
    """Two bongo drums bound together: carved wood shells, pale skins and brass studs."""
    for x, r, h in ((-.5, .6, 1.1), (.55, .5, .95)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=h, location=(x, -.1, 0)); d = bpy.context.object
        d.rotation_euler = (math.radians(-60), 0, 0); bv = d.modifiers.new('Bevel', 'BEVEL'); bv.width = .05; bv.segments = 4; bpy.ops.object.shade_smooth()
        add(d, mat('BongoWood', (.45, .22, .08), rough=.4, coat=.6, bump=.2, bump_scale=30))
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r * .94, depth=.03, location=(x, -.1 + h / 2 * math.sin(math.radians(60)), h / 2 * math.cos(math.radians(60)))); sk = bpy.context.object
        sk.rotation_euler = (math.radians(-60), 0, 0); add(sk, mat('BongoSkin', (.95, .87, .66), rough=.55))
        for k in range(10):
            a = k * 2 * math.pi / 10; sphere((x + r * math.cos(a), -.1 + r * .5 * math.sin(a) + .35, .25 + r * .85 * math.sin(a) * .5), (.04, .04, .04), GOLD(), 8)
    rounded_box((.3, .3, .3), .05, mat('Tie', (.75, .1, .05), rough=.4), loc=(0, -.1, 0))

def monkey_face(colour=(.2, .1, .04)):
    """A grinning monkey's face: a round brown head, big ears, a pale muzzle with a wide toothy grin."""
    fur = mat('MonkeyFur', colour, rough=.7, bump=.5, bump_scale=110)
    sphere((0, .05, 0), (.8, .76, .55), fur, 48)
    for x in (-.85, .85):
        sphere((x, .1, -.05), (.26, .3, .12), fur, 24); sphere((x, .1, .02), (.15, .19, .06), mat('EarIn', (.95, .7, .55), rough=.5), 16)
    face = mat('MonkeyFace', (.98, .8, .62), rough=.45)
    sphere((-.22, .2, .4), (.26, .28, .14), face, 24); sphere((.22, .2, .4), (.26, .28, .14), face, 24)
    sphere((0, -.25, .38), (.48, .32, .2), face, 32)
    for x in (-.22, .22): sphere((x, .22, .52), (.1, .12, .06), WHITE(), 16); sphere((x + .02, .2, .57), (.05, .06, .04), BLACK(), 12)
    sphere((0, -.36, .56), (.32, .1, .06), mat('Grin', (.35, .02, .05), rough=.3), 24)
    for k in range(6): rounded_box((.08, .07, .05), .015, WHITE(), loc=(-.2 + k * .08, -.31, .6))

def monkey_wild():
    """The WILD: the grinning monkey in a bamboo frame, WILD on a leaf-green plaque."""
    for (x0, y0, x1, y1) in ((-1.05, -1.05, -1.05, 1.05), (1.05, -1.05, 1.05, 1.05), (-1.05, 1.05, 1.05, 1.05), (-1.05, -1.05, 1.05, -1.05)):
        tube([(x0, y0, -.2), (x1, y1, -.2)], .08, mat('Bamboo', (.55, .65, .2), rough=.4, coat=.4))
    rounded_box((2.0, 2.0, .1), .05, mat('Jungle', (.05, .3, .1), rough=.5), loc=(0, 0, -.35))
    monkey_face()
    rounded_box((1.7, .45, .12), .1, mat('WildPlate', (.2, .55, .05), rough=.15, coat=1), loc=(0, -.85, .5))
    text('WILD', .4, .06, .015, mat('WildInk', (1, .9, .3), metallic=.6, rough=.2, emission=(1, .6, .1), strength=.3), loc=(0, -.87, .6))

def mad_monkey():
    """MAD MONKEY: the scatter, a wooden sign reading MAD MONKEY with a roaring red-faced monkey above it."""
    monkey_face((.32, .06, .03))
    rounded_box((2.2, .9, .16), .1, mat('Sign', (.45, .25, .08), rough=.5, bump=.2, bump_scale=30), loc=(0, -.95, .3))
    rounded_box((2.3, 1.0, .1), .1, GOLD(), loc=(0, -.95, .22))
    text('MAD', .34, .05, .012, mat('MadInk', (1, .85, .2), metallic=.5, rough=.2), loc=(0, -.78, .45))
    text('MONKEY', .3, .05, .012, mat('MadInk2', (1, .85, .2), metallic=.5, rough=.2), loc=(0, -1.12, .45))

CHEEKY_MONKEY = {'BANANA': banana_bunch, 'TOUCAN': toucan, 'SNAKE': jungle_snake, 'DRUM': bongo_drums, 'TIKI': tiki_totem,
    'A': lambda: card_rank('A', (.85, .15, .55)), 'K': lambda: card_rank('K', (.8, .1, .1)), 'Q': lambda: card_rank('Q', (.9, .45, .05)),
    'J': lambda: card_rank('J', (.1, .4, .85)), '10': lambda: card_rank('10', (.15, .6, .15)),
    'WILD': monkey_wild, 'MADMONKEY': mad_monkey}
# ---------------------------------------------------------------- Bamboo Panda (30 lines)
PANDA_WHITE = lambda: mat('PandaWhite', (.95, .94, .9), rough=.75, bump=.35, bump_scale=120)
PANDA_BLACK = lambda: mat('PandaBlack', (.03, .03, .035), rough=.7, bump=.35, bump_scale=120)
BAMBOO = lambda: mat('BambooCane', (.35, .62, .12), rough=.3, coat=.6, bump=.05, bump_scale=30)

def panda_face(loc=(0, 0, 0), k=1.0):
    """A panda's face: a round white head, black ears, tilted black eye patches with bright eyes, a black nose and a smile."""
    x0, y0, z0 = loc
    P = lambda x, y, z: (x0 + x * k, y0 + y * k, z0 + z * k)
    S = lambda a, b, c: (a * k, b * k, c * k)
    white, black = PANDA_WHITE(), PANDA_BLACK()
    sphere(P(0, 0, 0), S(.82, .74, .62), white, 48)
    for x in (-.62, .62): sphere(P(x, .58, -.08), S(.26, .26, .18), black, 24)
    for x in (-.28, .28):
        patch = sphere(P(x, .08, .48), S(.2, .27, .1), black, 24); patch.rotation_euler = (0, 0, math.radians(-30 if x < 0 else 30))
        sphere(P(x * 1.05, .11, .56), S(.085, .095, .05), WHITE(), 16); sphere(P(x * 1.05 + .01, .1, .6), S(.05, .055, .03), BLACK(), 12)
        sphere(P(x * 1.05 - .02, .14, .63), S(.018, .018, .01), mat('Gleam', (1, 1, 1), emission=(1, 1, 1), strength=2), 8)
    sphere(P(0, -.12, .6), S(.13, .08, .07), black, 16)
    tube([P(-.14, -.28, .58), P(0, -.34, .62), P(.14, -.28, .58)], .018 * k, black)
    for x in (-.42, .42): sphere(P(x, -.22, .5), S(.1, .06, .03), mat('Blush', (1, .45, .5), rough=.6), 12)

def bamboo_cane(x, y0, y1, r=.11, joints=4):
    """A green bamboo cane from y0 to y1 with darker rings at its joints."""
    tube([(x, y0, 0), (x, y1, 0)], r, BAMBOO())
    ring = mat('BambooJoint', (.2, .4, .06), rough=.35, coat=.5)
    for j in range(1, joints + 1):
        y = y0 + (y1 - y0) * j / (joints + 1)
        bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=r * .22, location=(x, y, 0)); t = bpy.context.object
        t.rotation_euler = (math.radians(90), 0, 0); bpy.ops.object.shade_smooth(); add(t, ring)

def bamboo_leaf(loc, angle, length=.5):
    o = sphere(loc, (length, length * .22, .03), mat('BambooLeaf', (.18, .55, .1), rough=.35, coat=.4), 24)
    o.rotation_euler = (math.radians(15), 0, math.radians(angle)); return o

def sitting_panda():
    """PANDA: a round panda sitting up, munching a bamboo stalk held in both black paws."""
    white, black = PANDA_WHITE(), PANDA_BLACK()
    sphere((0, -.75, -.1), (.85, .75, .62), white, 48)
    for x in (-.55, .55): sphere((x, -1.3, .2), (.3, .22, .28), black, 24)
    bamboo_cane(.05, -1.0, .75, r=.07, joints=2)
    for a, y in ((40, .55), (-35, .7), (60, .82)): bamboo_leaf((.05 + .25 * math.copysign(1, a), y, .1), a, .35)
    for x in (-.32, .38): sphere((x, -.42, .45), (.22, .3, .2), black, 24)
    panda_face((0, .35, .05), .8)

def lucky_charm():
    """CHARM: a string of five gold coins with square holes, tied with a red knot to a bamboo stem, a red tassel below."""
    tube([(-.95, -.95, -.2), (.95, 1.05, -.2)], .07, BAMBOO())
    for k in range(5):
        t = (k + .7) / 6.4; x, y = -.75 + 1.5 * t, -.75 + 1.55 * t
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.34, depth=.08, location=(x + .18, y - .18, .05 + k * .02)); c = bpy.context.object
        c.rotation_euler = (math.radians(10), math.radians(-10), 0); bv = c.modifiers.new('Bevel', 'BEVEL'); bv.width = .02; bv.segments = 3
        bpy.ops.object.shade_smooth(); add(c, SATIN_GOLD())
        rounded_box((.16, .16, .14), .02, mat('CoinHole', (.25, .05, .02), rough=.4), loc=(x + .18, y - .18, .07 + k * .02))
    red = mat('Knot', (.75, .02, .03), rough=.3, coat=.6)
    sphere((.75, .75, .2), (.2, .2, .14), red, 24)
    for a in (-30, 30, 150, 210): o = sphere((.75 + .22 * math.cos(math.radians(a)), .75 + .22 * math.sin(math.radians(a)), .18), (.16, .08, .08), red, 16); o.rotation_euler = (0, 0, math.radians(a))
    for k in range(7): tube([(.75, .6, .2), (.62 + k * .045, -.15, .25 + k * .01)], .025, red)
    rounded_box((.24, .14, .14), .04, GOLD(), loc=(.75, .55, .22))

def bamboo_shoots():
    """SHOOTS: three young bamboo shoots, cones of overlapping brown husks with pale green tips."""
    husk = mat('Husk', (.32, .2, .07), rough=.55, bump=.4, bump_scale=60)
    for x, h, r in ((-.6, 1.5, .42), (.55, 1.25, .38), (0, 1.9, .5)):
        base = -1.0
        for k in range(6):
            y = base + k * h / 7; rr = r * (1 - k / 7)
            o = sphere((x, y + h / 7, 0), (rr, h / 6, rr * .8), husk if k % 2 == 0 else mat('Husk2', (.42, .4, .1), rough=.55, bump=.4, bump_scale=60), 24)
        sphere((x, base + h, 0), (r * .2, h / 9, r * .18), mat('ShootTip', (.6, .8, .25), rough=.35), 16)
    for x in (-.9, .9): bamboo_leaf((x, -.95, .25), 10 if x < 0 else 170, .35)

def panda_wild():
    """WILD: the panda's face in a round jade frame ringed with bamboo, WILD on a red and gold plaque."""
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=.1, location=(0, 0, -.15)); t = bpy.context.object; bpy.ops.object.shade_smooth(); add(t, BAMBOO())
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=1.0, depth=.1, location=(0, 0, -.3)); add(bpy.context.object, mat('JadeDisc', (.05, .45, .25), rough=.15, coat=1))
    for a in range(0, 360, 45): bamboo_leaf((1.05 * math.cos(math.radians(a)), 1.05 * math.sin(math.radians(a)), -.05), a + 90, .25)
    panda_face((0, .12, .1), .9)
    rounded_box((1.8, .5, .14), .12, mat('WildRed', (.7, .02, .03), rough=.15, coat=1), loc=(0, -.85, .55))
    rounded_box((1.9, .6, .1), .12, GOLD(), loc=(0, -.85, .48))
    text('WILD', .42, .06, .015, mat('WildInk', (1, .85, .3), metallic=.7, rough=.2, emission=(1, .6, .1), strength=.3), loc=(0, -.87, .66))

def treasure_pot():
    """POT: a round gold pot heaped with gold coins, pearls and a jade ring, FREE SPINS on a red ribbon across it."""
    pot = lathe([(.0, -1.0), (.55, -.98), (.9, -.7), (1.0, -.3), (.92, .15), (.8, .3), (.88, .38)], SATIN_GOLD(), thickness=.06)
    pot.rotation_euler = (math.radians(-75), 0, 0)
    rng = random.Random(5)
    for _ in range(16):
        x, y = rng.uniform(-.7, .7), rng.uniform(.2, .75)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.18, depth=.05, location=(x, y, rng.uniform(-.1, .35))); c = bpy.context.object
        c.rotation_euler = (math.radians(rng.uniform(30, 80)), math.radians(rng.uniform(-30, 30)), 0); bpy.ops.object.shade_smooth(); add(c, SATIN_GOLD())
    for _ in range(6): sphere((rng.uniform(-.6, .6), rng.uniform(.35, .8), rng.uniform(.1, .4)), (.09, .09, .09), mat('Pearl', (.95, .93, .88), rough=.1, coat=1), 16)
    bpy.ops.mesh.primitive_torus_add(major_radius=.22, minor_radius=.07, location=(.35, .85, .25)); r = bpy.context.object
    r.rotation_euler = (math.radians(70), 0, 0); bpy.ops.object.shade_smooth(); add(r, mat('Jade', (.05, .55, .3), rough=.1, coat=1, sss=.2))
    rounded_box((2.2, .55, .12), .12, mat('Ribbon', (.75, .02, .03), rough=.2, coat=1), loc=(0, -.45, .95))
    text('FREE SPINS', .3, .05, .012, mat('PotInk', (1, .85, .3), metallic=.6, rough=.2, emission=(1, .6, .1), strength=.3), loc=(0, -.46, 1.05))

def wild_reel():
    """The free spins' WILD reel: a big panda hugging a bamboo cane among leaves, WILD on a plaque at its foot."""
    for x in (-.85, .85): bamboo_cane(x, -2.4, 2.4, r=.12, joints=5)
    bamboo_cane(0, -2.4, 2.4, r=.17, joints=5)
    for x, y, a in ((-.95, 2.1, 150), (.95, 1.9, 30), (-1.0, .4, 165), (1.0, -.6, 15), (-.95, -1.5, 170), (.95, -1.9, 25)): bamboo_leaf((x, y, .1), a, .55)
    white, black = PANDA_WHITE(), PANDA_BLACK()
    sphere((0, -.35, .4), (.95, 1.15, .6), white, 48)
    for x in (-.62, .62): o = sphere((x, .2, .75), (.24, .62, .24), black, 24); o.rotation_euler = (0, 0, math.radians(-28 if x < 0 else 28))
    for x in (-.55, .55): sphere((x, -1.35, .65), (.27, .36, .26), black, 24)
    panda_face((0, 1.05, .65), 1.1)
    rounded_box((1.7, .55, .14), .12, mat('WildRed', (.7, .02, .03), rough=.15, coat=1), loc=(0, -2.05, .9))
    rounded_box((1.8, .65, .1), .12, GOLD(), loc=(0, -2.05, .82))
    text('WILD', .46, .06, .015, mat('WildInk', (1, .85, .3), metallic=.7, rough=.2, emission=(1, .6, .1), strength=.3), loc=(0, -2.07, 1.0))

BAMBOO_PANDA = {'PANDA': sitting_panda, 'CHARM': lucky_charm, 'SHOOTS': bamboo_shoots,
    'A': lambda: card_rank('A', (.75, .1, .45)), 'K': lambda: card_rank('K', (.8, .35, .05)), 'Q': lambda: card_rank('Q', (.85, .65, .05)),
    'J': lambda: card_rank('J', (.1, .3, .8)), '10': lambda: card_rank('10', (.8, .08, .05)),
    'WILD': panda_wild, 'POT': treasure_pot, 'WILD_REEL': wild_reel}

# ---------------------------------------------------------------- Crystal Quarry: cut gems, a nugget and the mine cart
def gem_mat(name, colour, ior=1.9, glow=.18):
    """Coloured glass with a hard polish: light passes through and bends, the facets flash, and a faint inner glow keeps
    the stone's colour rich where it would otherwise see only the dark studio behind it."""
    m = mat(name, colour, rough=.02, coat=.3, emission=colour, strength=glow)
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Transmission Weight'].default_value = 1; p.inputs['IOR'].default_value = ior
    return m

def cut_gem(outline, material, table=.56, crown=.32, pavilion=.78, girdle=.04, rot=(-26, 0, 0)):
    """A faceted stone from its outline (XY, about a unit across): a flat table, crown facets up to it, a thin girdle and
    pavilion facets down to the culet. Shaded flat so each facet catches the light on its own; tipped towards the
    camera so the crown and the table both show."""
    bm = bmesh.new()
    top = [bm.verts.new((x, y, girdle)) for x, y in outline]
    bottom = [bm.verts.new((x, y, -girdle)) for x, y in outline]
    tab = [bm.verts.new((x * table, y * table, girdle + crown)) for x, y in outline]
    culet = bm.verts.new((0, 0, -pavilion))
    n = len(outline)
    bm.faces.new(tab)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((top[i], top[j], tab[j], tab[i]))
        bm.faces.new((bottom[j], bottom[i], top[i], top[j]))
        bm.faces.new((bottom[i], bottom[j], culet))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Gem'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Gem', me); bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = tuple(math.radians(a) for a in rot)
    return add(o, material)

def ring_outline(sides, rx=1., ry=1., turn=0.):
    return [(rx * math.cos(turn + i * 2 * math.pi / sides), ry * math.sin(turn + i * 2 * math.pi / sides)) for i in range(sides)]

def round_brilliant(colour, ior=2.2, squash=1.):
    cut_gem(ring_outline(16, 1, squash), gem_mat('Brilliant', colour, ior))

def step_cut(colour):
    """EMERALD: a long octagon, stepped (two crown tiers) to a wide flat table."""
    w, h, c = .74, 1.0, .26
    outline = [(-w + c, h), (w - c, h), (w, h - c), (w, -h + c), (w - c, -h), (-w + c, -h), (-w, -h + c), (-w, h - c)]
    m = gem_mat('Emerald', colour, 1.58, .22)
    cut_gem(outline, m, table=.82, crown=.12, pavilion=.5)
    cut_gem([(x * .82, y * .82) for x, y in outline], m, table=.7, crown=.2, pavilion=.01, girdle=.0).location.z += .1

def heart_cut(colour):
    """RUBY: a heart, from the heart curve."""
    outline = []
    for i in range(28):
        t = i / 28 * 2 * math.pi
        outline.append((.062 * 16 * math.sin(t) ** 3, .062 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) + .12))
    cut_gem(outline, gem_mat('Ruby', colour, 1.77, .22))

def trillion(colour):
    """TOPAZ: a triangle with softly curved sides."""
    outline = []
    for i in range(3):
        a0, a1 = math.radians(90 + i * 120), math.radians(90 + (i + 1) * 120)
        for k in range(6):
            f = k / 6; a = a0 + (a1 - a0) * f
            r = 1.05 * (1 - .32 * math.sin(f * math.pi))     # the sides bow in between the points, then out again
            outline.append((r * math.cos(a), r * math.sin(a) - .08))
    cut_gem(outline, gem_mat('Topaz', colour, 1.62, .24), table=.5)

def amethyst_cluster():
    """AMETHYST: three hexagonal crystal points rising from a dark rock, fanned out."""
    m = gem_mat('Amethyst', (.55, .15, .9), 1.55, .3)
    sphere((0, -.75, -.1), (.85, .3, .35), mat('Rock', (.08, .05, .1), rough=.8, bump=.4, bump_scale=8), 24)
    for x, height, lean, r in ((-.42, 1.15, 18, .26), (.0, 1.6, 0, .32), (.42, 1.25, -16, .27)):
        bm = bmesh.new()
        base = [bm.verts.new((r * math.cos(i * math.pi / 3), r * math.sin(i * math.pi / 3), 0)) for i in range(6)]
        upper = [bm.verts.new((r * math.cos(i * math.pi / 3), r * math.sin(i * math.pi / 3), height * .72)) for i in range(6)]
        tip = bm.verts.new((0, 0, height))
        bm.faces.new(list(reversed(base)))
        for i in range(6):
            j = (i + 1) % 6; bm.faces.new((base[i], base[j], upper[j], upper[i])); bm.faces.new((upper[i], upper[j], tip))
        me = bpy.data.meshes.new('Point'); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new('Point', me); bpy.context.scene.collection.objects.link(o)
        o.rotation_euler = (math.radians(-90), math.radians(lean), 0); o.location = (x, -.75, 0)
        add(o, m)

def gold_nugget():
    """GOLD: a lumpy nugget of polished gold, pitted and bright on its bumps."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1)
    o = bpy.context.object; o.scale = (1.1, .85, .7)
    tex = bpy.data.textures.new('Lumps', 'CLOUDS'); tex.noise_scale = .55; tex.noise_depth = 3
    d = o.modifiers.new('Lumps', 'DISPLACE'); d.texture = tex; d.strength = .45; d.mid_level = .5
    bpy.ops.object.shade_smooth()
    add(o, mat('Nugget', (1, .72, .22), metallic=1, rough=.22, bump=.25, bump_scale=18))
    o.rotation_euler = (math.radians(-30), math.radians(10), math.radians(15))

def mine_cart():
    """MINE CART: a wooden tub on iron wheels, banded and riveted, heaped with cut stones."""
    wood = mat('CartWood', (.32, .14, .05), rough=.6, bump=.3, bump_scale=30)
    iron = mat('CartIron', (.35, .36, .4), metallic=1, rough=.35)
    for k, y in enumerate((-.35, -.05, .25)):
        rounded_box((2.1 - k * -.08, .3, 1.0), .04, wood, loc=(0, y, 0))
    for y in (-.45, .38): rounded_box((2.24, .09, 1.06), .03, iron, loc=(0, y, .02))
    for x in (-1.02, 1.02): rounded_box((.1, 1.0, 1.06), .03, iron, loc=(x, -.05, .02))
    for x in (-.65, .65):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.3, depth=.18, location=(x, -.62, .56))
        bpy.ops.object.shade_smooth(); add(bpy.context.object, iron)
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.11, depth=.2, location=(x, -.62, .62))
        add(bpy.context.object, GOLD())
    for x, y, colour, k in ((-.6, .45, (.9, .05, .1), .34), (.05, .55, (.2, .45, 1), .38), (.62, .44, (.1, .8, .35), .32), (-.22, .72, (1, .95, .9), .3), (.38, .74, (1, .55, .05), .26)):
        before = set(bpy.context.scene.objects)
        round_brilliant(colour)
        for o in set(bpy.context.scene.objects) - before: o.scale = (k, k, k); o.location = (x, y, .05); o.rotation_euler = (math.radians(-60), 0, math.radians(x * 30))

CRYSTAL_QUARRY = {'DIAMOND': lambda: round_brilliant((.92, .96, 1), 2.42), 'SAPPHIRE': lambda: round_brilliant((.08, .22, .95), 1.77, .82),
    'EMERALD': lambda: step_cut((.05, .75, .3)), 'RUBY': lambda: heart_cut((.9, .02, .12)), 'TOPAZ': lambda: trillion((1, .45, .03)),
    'AMETHYST': amethyst_cluster, 'GOLD': gold_nugget, 'CART': mine_cart}
# Each classic game's FREE SPINS scatter: the star coin with its ribbon (Seven Stars' scatter).
for builds in (STARS_STRIPES, DIAMOND, INFERNO, TENX): builds['SCATTER'] = video_scatter
# ---------------------------------------------------------------- Coin Climb: the two faces of its coin
# Mirror gold seen face on reflects the dark room and reads black; the emblems are painted gold that glows a little.
BRIGHT_EMBLEM = lambda: mat('CoinEmblem', (1, .72, .2), metallic=.35, rough=.28, coat=.6, emission=(1, .62, .15), strength=.35)

def coin_face(side):
    """Coin Climb's coin, face on: gold with a milled rim; HEADS a jewelled crown on red enamel, TAILS a star on blue."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=1.0, depth=.2, location=(0, 0, 0)); coin = bpy.context.object
    b = coin.modifiers.new('Bevel', 'BEVEL'); b.width = .05; b.segments = 4
    bpy.ops.object.shade_smooth(); add(coin, GOLD())
    enamel = mat('HeadsEnamel', (.42, .0, .03), rough=.08, coat=1) if side == 'HEADS' else mat('TailsEnamel', (.01, .07, .4), rough=.08, coat=1)
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=.76, depth=.03, location=(0, 0, .1)); add(bpy.context.object, enamel); bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=.79, minor_radius=.045, major_segments=128, location=(0, 0, .115)); add(bpy.context.object, DARK_GOLD()); bpy.ops.object.shade_smooth()
    for i in range(36):
        a = i * math.tau / 36
        sphere((.9 * math.cos(a), .9 * math.sin(a), .1), (.035, .035, .025), DARK_GOLD(), 10)
    if side == 'HEADS':
        crown = [(-.42, -.2), (.42, -.2), (.48, .3), (.24, .06), (0, .38), (-.24, .06), (-.48, .3)]
        prism([(x, y + .1) for x, y in crown], .06, .17, BRIGHT_EMBLEM(), .015)
        prism([(-.42, -.17), (.42, -.17), (.42, -.06), (-.42, -.06)], .03, .19, BRIGHT_EMBLEM(), .01)
        for (x, y), gem in (((-.48, .42), (.9, .05, .1)), ((0, .5), (.1, .5, 1)), ((.48, .42), (.1, .85, .3))):
            sphere((x, y, .2), (.065, .065, .05), mat('Gem', gem, rough=.02, coat=1, emission=gem, strength=.6), 16)
    else:
        star = []
        for i in range(10):
            r = .44 if i % 2 == 0 else .19; a = math.pi / 2 + i * math.pi / 5
            star.append((r * math.cos(a), .1 + r * math.sin(a)))
        prism(star, .07, .19, BRIGHT_EMBLEM(), .02)
    text(side, .27, .03, .008, BRIGHT_EMBLEM(), loc=(0, -.47, .14))

COIN_CLIMB = {'HEADS': lambda: coin_face('HEADS'), 'TAILS': lambda: coin_face('TAILS')}

# ---------------------------------------------------------------- Gem Sweep: the gem, the mine and the covered tile
def sweep_bomb():
    """MINE: a round black iron bomb with a brass cap, a short fuse and a hot spark, lit from inside by a red glint."""
    sphere((0, -.1, 0), (.82, .82, .82), mat('BombIron', (.05, .05, .07), metallic=.7, rough=.25, coat=.5), 64)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=.26, depth=.3, location=(0, .78, 0), rotation=(math.radians(90), 0, 0))
    bpy.ops.object.shade_smooth(); add(bpy.context.object, DARK_GOLD())
    bpy.ops.mesh.primitive_torus_add(major_radius=.27, minor_radius=.05, location=(0, .93, 0), rotation=(math.radians(90), 0, 0)); add(bpy.context.object, GOLD())
    tube([(0, .9, 0), (.12, 1.15, .05), (.32, 1.28, .1), (.48, 1.24, .12)], .05, mat('SweepFuse', (.3, .2, .08), rough=.8))
    sphere((.52, 1.25, .12), (.17, .17, .17), mat('SweepSpark', (1, .85, .35), emission=(1, .6, .15), strength=14), 24)
    for i in range(8):
        a = i * math.tau / 8
        sphere((.52 + .3 * math.cos(a), 1.25 + .3 * math.sin(a), .12), (.035, .035, .035), mat('SweepSpark2', (1, .9, .5), emission=(1, .75, .3), strength=10), 8)
    sphere((-.3, .22, .66), (.16, .12, .08), mat('BombGlint', (1, 1, 1), emission=(1, 1, 1), strength=1.5), 16)

def sweep_tile():
    """TILE: the covered face, a slate block with a gold rim and a gold diamond on it, so the board reads as treasure."""
    rounded_box((2.0, 2.0, .3), .16, mat('SweepSlate', (.06, .2, .24), rough=.35, coat=.5, bump=.15, bump_scale=12), loc=(0, 0, 0))
    rounded_box((1.7, 1.7, .05), .12, mat('SweepInset', (.03, .12, .15), rough=.3, coat=.8), loc=(0, 0, .16))
    for x, y, w, h in ((0, .86, 1.76, .07), (0, -.86, 1.76, .07), (.86, 0, .07, 1.76), (-.86, 0, .07, 1.76)):
        rounded_box((w, h, .08), .03, BRIGHT_EMBLEM(), loc=(x, y, .18))
    prism([(0, .52), (.4, 0), (0, -.52), (-.4, 0)], .06, .2, BRIGHT_EMBLEM(), .02)

GEM_SWEEP = {'GEM': lambda: step_cut((.05, .8, .35)), 'MINE': sweep_bomb, 'TILE': sweep_tile}

# ---------------------------------------------------------------- Prism Drop: the peg pyramid, its balls and a glass prism
def peg_pyramid():
    """PEGS: five rows of polished pegs in a triangle on a dark glass plate, a neon ball bouncing in from the top."""
    prism([(0, 1.25), (1.25, -1.0), (-1.25, -1.0)], .06, -.12, mat('PegPlate', (.05, .04, .2), rough=.08, coat=1), .04)
    peg = mat('Peg', (.85, .88, 1), metallic=1, rough=.12)
    for r in range(5):
        for j in range(r + 3):
            x, y = (j - (r + 2) / 2) * .36, .85 - r * .4
            sphere((x, y, 0), (.075, .075, .075), peg, 24)
    sphere((.18, .42, .12), (.14, .14, .14), mat('PegBall', (1, .25, .7), rough=.05, coat=1, emission=(1, .2, .65), strength=1.8), 48)

def neon_ball(colour):
    """BALL: a glossy ball that glows from inside."""
    def build():
        sphere((0, 0, 0), (1, 1, 1), mat('NeonBall', colour, rough=.04, coat=1, emission=colour, strength=1.4), 64)
        sphere((-.35, .38, .82), (.22, .16, .08), mat('BallGlint', (1, 1, 1), emission=(1, 1, 1), strength=2), 16)
    return build

def glass_prism():
    """PRISM: a triangular bar of violet glass, its edges catching the light."""
    o = prism([(0, .9), (.78, -.45), (-.78, -.45)], 1.6, .8, gem_mat('PrismGlass', (.55, .35, 1), 1.5, .25), .03)
    o.rotation_euler = (math.radians(70), math.radians(0), math.radians(18))

CLASSIC_SETS = {'SS': STARS_STRIPES, 'DW': DIAMOND, 'IJ': INFERNO, 'PZ': PIAZZA, 'TX': TENX, 'CW': CARNIVAL, 'DV': DYNAMITE_VAULT, 'SD': SIMPLE_DOLLAR, 'BH': BLAZING, 'QH': QUICK_HIT, 'WB': WILD_BUFFALO, 'FR': FRUIT_STAND, 'JF': JADE_FORTUNE, 'CC': CITRUS_COAST, 'JT': JUNGLE_TITAN, 'CM': CHEEKY_MONKEY, 'BP': BAMBOO_PANDA, 'CQ': CRYSTAL_QUARRY, 'CB': COIN_CLIMB, 'GS': GEM_SWEEP}


# ---------------------------------------------------------------- the fish tables: bosses and seabeds
def kraken():
    """The Kraken rising: a tall dark-crimson mantle, glowing slit eyes, and eight heavy arms reaching out and down that
    taper to curled tips, ringed with pale suckers."""
    skin = mat('KrakenSkin', (.12, .005, .04), rough=.32, coat=.8, sss=.15, bump=.12, bump_scale=14)
    spots = mat('KrakenSpots', (.08, .0, .03), rough=.4, coat=.6)
    sucker = mat('Sucker', (.85, .42, .38), rough=.4, sss=.3)
    sphere((0, .8, -.1), (.8, 1.35, .7), skin, 64)
    sphere((0, -.2, 0), (.95, .6, .7), skin, 48)
    for x, y, r in ((-.3, 1.3, .12), (.25, 1.0, .1), (-.15, .6, .08), (.35, 1.6, .09)): sphere((x, y, .55), (r, r, .05), spots, 16)
    for side in (-1, 1):
        sphere((side * .42, -.12, .58), (.24, .2, .12), mat('EyeGlow', (1, .75, .1), rough=.1, emission=(1, .55, .05), strength=4), 32)
        sphere((side * .42, -.12, .69), (.05, .16, .04), mat('Pupil', (.0, .0, .0), rough=.2), 16)
    for i in range(8):
        a = math.radians(-168 + i * 22.3)
        side = 1 if math.cos(a) >= 0 else -1
        pts = []
        for k in range(7):
            rr = .55 + k * .5
            bend = math.radians((k / 6) ** 2 * 70 * side)          # the tip curls upward, away from the body
            pts.append((math.cos(a + bend) * rr * 1.15, -.45 + math.sin(a + bend) * rr * .8, .2 - k * .04))
        arm = tube(pts, .3, skin); arm.data.bevel_resolution = 8
        for j, bp in enumerate(arm.data.splines[0].bezier_points): bp.radius = max(.15, 1 - j * .14)
        for j in range(1, 6):
            px, py, pz = pts[j]; r = .07 * max(.4, 1 - j * .13)
            sphere((px, py - .14 * max(.4, 1 - j * .14), pz + .1), (r, r, r * .5), sucker, 12)

def megalodon():
    """The Megalodon lunging, side on: a long spindle body (slate above, pale below), a pointed snout over open jaws of
    white teeth, a black eye, and tall swept fins."""
    hide = mat('SharkHide', (.08, .1, .14), rough=.3, coat=.6, bump=.04, bump_scale=30)
    belly = mat('SharkBelly', (.78, .8, .82), rough=.4)
    body = lathe([(0, -2.3), (.22, -1.9), (.5, -1.0), (.62, -.1), (.58, .7), (.44, 1.4), (.24, 1.85), (.08, 2.1), (0, 2.18)], hide, thickness=.02)
    body.rotation_euler = (0, math.radians(90), 0); body.scale = (.8, 1, 1)
    sphere((.1, -.24, .1), (1.75, .3, .42), belly, 48)
    prism([(-.3, .5), (.2, 1.45), (.75, .45)], .12, .06, hide, .03)
    prism([(-1.95, .1), (-2.75, 1.0), (-2.5, .05), (-2.85, -.8), (-2.0, -.05)], .12, .06, hide, .03)
    prism([(.25, -.3), (-.45, -1.05), (.8, -.35)], .1, .25, hide, .03)
    # Jaws: a dark wedge under the snout, rows of teeth along both edges.
    prism([(1.15, -.12), (2.0, .05), (1.95, -.18), (1.25, -.42)], .1, .5, mat('Maw', (.2, .0, .02), rough=.5), .02)
    tooth = mat('Tooth', (.98, .97, .92), rough=.2, coat=.5)
    for k in range(8):
        x = 1.3 + k * .09
        prism([(x - .035, -.11 + k * .019), (x + .035, -.11 + k * .019), (x, -.24 + k * .015)], .03, .56, tooth)
        prism([(x - .035, -.4 + k * .025), (x + .035, -.4 + k * .025), (x, -.27 + k * .02)], .03, .56, tooth)
    sphere((1.55, .2, .4), (.08, .08, .04), mat('SharkEye', (.0, .0, .0), rough=.05, coat=1), 16)
    for k in range(5): rounded_box((.025, .3, .03), .01, mat('Gill', (.03, .04, .06), rough=.5), loc=(.95 - k * .09, -.02, .46))

def seabed_scene(name, sand, deep, glow, decor):
    """A seabed seen from above for a fish table (16:9): sand fading into deep water at the edges, rocks, coral and
    shells, softly lit; the table draws its creatures, light shafts and bubbles over it."""
    stage(16.0, 9.0, 1600)
    scene = bpy.context.scene; scene.cycles.samples = 64
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -1.2))
    add(bpy.context.object, mat('Sand', sand, rough=.9, bump=.35, bump_scale=6))
    rng = random.Random(len(name))
    rock = mat('Rock', (deep[0] * 1.6 + .05, deep[1] * 1.6 + .05, deep[2] * 1.6 + .06), rough=.8, bump=.4, bump_scale=10)
    for _ in range(14):
        x, y = rng.choice([-1, 1]) * rng.uniform(4, 8.5), rng.uniform(-4.5, 4.5)
        s = rng.uniform(.4, 1.1); sphere((x, y, -1.0), (s * 1.4, s, s * .6), rock, 24)
    for _ in range(18):
        x, y = rng.uniform(-8, 8), rng.choice([-1, 1]) * rng.uniform(3.4, 4.6)
        c = (glow, (1, .5, .3), (.95, .9, .5))[rng.randrange(3)]
        for k in range(3):
            a = rng.uniform(0, math.tau)
            tube([(x, y, -1), (x + math.cos(a) * .3, y + math.sin(a) * .3, -.6), (x + math.cos(a) * .5, y + math.sin(a) * .5, -.3)], .07, mat('Coral', c, rough=.5, sss=.3, emission=c, strength=.15))
    for build, n in decor:
        for _ in range(n):
            group(build, (rng.uniform(-7.5, 7.5), rng.choice([-1, 1]) * rng.uniform(2.8, 4.2), -.9), rng.uniform(.5, .9), (0, 0, rng.uniform(0, 360)))
    # Lit from above like shallow water; the table darkens its own edges and adds light shafts and bubbles.
    light('Sun', (0, 0, 14), 9000, (.85, .95, 1), 14)
    scene.render.filepath = os.path.join(OUT, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)

def shell():
    lathe([(0, .0), (.5, .1), (.7, .3), (.6, .55), (.2, .7), (0, .72)], mat('Shell', (.95, .8, .7), rough=.3, coat=.6, sss=.2), steps=12, thickness=.03)
def starfish():
    pts = []
    for i in range(10):
        r = 1 if i % 2 == 0 else .42; a = math.pi / 2 + i * math.pi / 5; pts.append((r * math.cos(a), r * math.sin(a)))
    prism(pts, .18, .09, mat('Star', (1, .45, .2), rough=.5, bump=.3, bump_scale=40), .06)
def skull():
    sphere((0, 0, 0), (.6, .7, .5), mat('Bone', (.85, .82, .72), rough=.6, bump=.2, bump_scale=30), 32)
    for x in (-.22, .22): sphere((x, .05, .38), (.16, .18, .1), mat('Hollow', (.02, .02, .02), rough=.9), 16)

FISH_TABLES = {
    'KRAKENS_DEEP': dict(boss=kraken, bossName='FT_KRAKEN', seabed=dict(name='FS_KRAKENS_DEEP', sand=(.18, .14, .2), deep=(.03, .0, .08), glow=(.6, .2, 1),
        decor=[(skull, 3), (lambda: lux_bars(GOLD()), 2), (shell, 4)])),
    'SHARK_FRENZY': dict(boss=megalodon, bossName='FT_MEGALODON', seabed=dict(name='FS_SHARK_FRENZY', sand=(.85, .72, .5), deep=(.0, .12, .3), glow=(1, .4, .5),
        decor=[(starfish, 5), (shell, 6), (LUXURY['COIN'], 3)])),
}

# ---------------------------------------------------------------- the tiles
# Each tile: its backdrop (hot centre, middle, edge), its pieces (model, centre, size, turn) and its name.
EMBER = ((1, .62, .16), (.62, .05, .02), (.07, .0, .02))
NEON_PURPLE = ((1, .5, .95), (.42, .06, .6), (.04, .0, .09))
OCEAN = ((.5, .95, 1), (.02, .3, .6), (.0, .03, .1))
JADE = ((.75, 1, .6), (.02, .4, .2), (.0, .06, .04))
CITRUS = ((1, .95, .45), (.95, .45, .02), (.18, .03, .0))
NIGHT = ((.55, .65, 1), (.12, .1, .45), (.01, .0, .06))
ROYAL = ((1, .85, .45), (.45, .12, .45), (.05, .0, .06))
MONEY = ((.85, 1, .55), (.1, .45, .12), (.01, .07, .02))
SPACE = ((.8, .55, 1), (.2, .05, .55), (.0, .0, .05))
FIESTA = ((1, .75, .3), (.75, .04, .2), (.08, .0, .05))
CANDY = ((1, .7, .95), (.7, .1, .55), (.07, .0, .08))
SUNSET = ((1, .78, .35), (.75, .2, .05), (.12, .02, .05))
BLACK_GOLD = ((1, .72, .28), (.16, .07, .01), (.0, .0, .0))

fire = lambda name: (lambda: fireball(*FIREBALLS[name]))
devil = lambda name: DEVIL[name]
lux = lambda name: LUXURY[name]

TILES = {
    'HOT_7S': dict(bg=EMBER, name='HOT 7s', font='titan', pieces=[
        (devil('SEVEN'), (-1.75, .95, 0), 1.9, (0, 0, 14)), (devil('SEVEN'), (1.75, .95, 0), 1.9, (0, 0, -14)), (seven, (0, .95, .4), 2.3, (0, 0, 0))]),
    'FRUIT_RUSH': dict(bg=((1, .95, .5), (.15, .65, .2), (.0, .1, .04)), name='FRUIT\nRUSH', font='lucky', pieces=[
        (watermelon, (-1.9, .9, 0), 1.8, (0, 0, 18)), (grape, (1.95, 1.0, 0), 1.7, (0, 0, -12)), (cherry, (0, 1.15, .4), 2.0, (0, 0, 0)),
        (lemon, (-.95, 1.85, -.2), 1.2, (0, 0, -20)), (orange, (1.0, 1.9, -.2), 1.0, (0, 0, 0))]),
    'ORANGE_RUSH': dict(bg=CITRUS, name='ORANGE\nRUSH', font='lucky', pieces=[
        (orange, (-1.6, 1.0, 0), 1.7, (0, 0, 0)), (orange, (1.6, 1.0, 0), 1.7, (0, 0, 20)), (orange, (0, 1.25, .5), 2.2, (0, 0, -10))]),
    'ROULETTE': dict(bg=((.6, 1, .6), (.02, .35, .14), (.0, .05, .02)), name='ROULETTE', kicker='EUROPEAN', font='abril', pieces=[
        (roulette, (0, 1.1, 0), 3.4, (0, 0, 0)), (chips, (-2.15, .55, .4), 1.5, (0, 0, 0)), (chips, (2.2, .5, .4), 1.4, (0, 0, 30))]),
    'VEGAS_JACKPOT_DEVIL_HEART': dict(bg=((1, .35, .35), (.45, .0, .06), (.04, .0, .02)), name='DEVIL\nHEART', kicker='VEGAS JACKPOT', font='abril',
        outline=(.08, .0, .01), pieces=[
        (devil('SEVEN'), (-1.85, .95, 0), 1.7, (0, 0, 12)), (devil('JACKPOT'), (0, 1.25, .3), 2.4, (0, 0, 0)), (devil('WILD'), (1.85, .95, 0), 1.6, (0, 0, -12))]),
    'TEN_X_TRIPLE': dict(bg=NEON_PURPLE, name='10x TRIPLE', font='titan', pieces=[
        (bar, (-1.8, .95, 0), 1.6, (0, 0, 10)), (lambda: devil_bar(3), (0, 1.15, .3), 2.1, (0, 0, 0)), (bar, (1.8, .95, 0), 1.6, (0, 0, -10)),
        (chips, (0, .15, .6), 1.2, (0, 0, 0))]),
    'WILD_BUFFALO': dict(bg=SUNSET, name='WILD\nBUFFALO', font='titan', pieces=[
        (bison_head, (0, 1.2, .3), 2.5, (0, 0, 0)), (bags_trio, (-2.0, .85, 0), 1.5, (0, 0, 10)), (dollar_coin, (2.0, .95, 0), 1.25, (0, 0, -12))]),
    'SIMPLE_DOLLAR': dict(bg=MONEY, name='SIMPLE\nDOLLAR', font='titan', outline=(.0, .08, .02), pieces=[
        (lux('COIN'), (0, 1.2, .3), 2.2, (0, 0, 0)), (lambda: lux_bars(GOLD()), (-1.9, .85, 0), 1.7, (0, 0, 10)), (lux('GOLD'), (1.95, .9, 0), 1.7, (0, 0, -8))]),
    'BLAZING_HIT': dict(bg=EMBER, name='BLAZING\nHIT', font='titan', pieces=[
        (fire('FIRE'), (-1.85, 1.0, -.2), 1.6, (0, 0, 0)), (devil('SEVEN'), (0, 1.15, .4), 2.4, (0, 0, 0)), (fire('FIRE'), (1.85, 1.0, -.2), 1.6, (0, 0, 0))]),
    'QUICK_HIT': dict(bg=((1, .82, .4), (.72, .04, .05), (.12, .0, .03)), name='QUICK HIT', font='titan', pieces=[
        (quick_plaque, (0, 1.25, .4), 2.5, (0, 0, 0)), (lucky_coin, (-2.05, .85, 0), 1.35, (0, 0, 14)), (gold_ingot, (2.05, .85, 0), 1.45, (0, 0, -10))]),
    'LUCKY_FIRE_BLITZ': dict(bg=((1, .85, .4), (.7, .1, .02), (.08, .0, .02)), name='LUCKY FIRE\nBLITZ', font='titan', pieces=[
        (fire('MAJOR'), (0, 1.2, .3), 2.3, (0, 0, 0)), (fire('MINOR'), (-1.95, .95, 0), 1.45, (0, 0, 0)), (fire('MINI'), (1.95, .95, 0), 1.45, (0, 0, 0))]),
    'ASCENT_CRASH': dict(bg=SPACE, name='ASCENT\nCRASH', font='titan', sparkle=(.8, .9, 1), pieces=[
        (rocket, (.3, .9, .2), 2.9, (0, 0, 0)), (lux('COIN'), (-2.1, .9, .2), 1.4, (0, 0, 14)), (star, (2.2, 1.6, 0), .9, (0, 0, -12))]),
    'SOLAR_SEVENS': dict(bg=((.7, 1, .5), (.08, .4, .12), (.01, .08, .02)), name='CHEEKY\nMONKEY', font='titan', outline=(.03, .1, .02), sparkle=(1, .95, .6), pieces=[
        (banana_bunch, (-1.85, .95, 0), 1.5, (0, 0, 12)), (monkey_wild, (0, 1.15, .3), 2.3, (0, 0, 0)), (toucan, (1.85, .95, 0), 1.5, (0, 0, -10))]),
    'BAMBOO_PANDA': dict(bg=((.9, 1, .6), (.15, .5, .12), (.01, .07, .02)), name='BAMBOO\nPANDA', font='titan', outline=(.03, .1, .02), sparkle=(1, .95, .7), pieces=[
        (bamboo_shoots, (-1.9, .95, 0), 1.45, (0, 0, 10)), (sitting_panda, (0, 1.15, .3), 2.4, (0, 0, 0)), (lucky_charm, (1.9, .95, 0), 1.5, (0, 0, -10))]),
    'CRYSTAL_QUARRY': dict(bg=((.95, .75, 1), (.3, .08, .5), (.03, .0, .07)), name='CRYSTAL\nQUARRY', font='titan', outline=(.08, .0, .12), sparkle=(.9, .85, 1), pieces=[
        (amethyst_cluster, (-1.9, .95, 0), 1.6, (0, 0, 8)), (mine_cart, (0, 1.1, .3), 2.5, (0, 0, 0)), (CRYSTAL_QUARRY['DIAMOND'], (1.9, 1.05, 0), 1.4, (0, 0, -10)),
        (CRYSTAL_QUARRY['RUBY'], (-1.0, 2.0, -.2), .9, (0, 0, 12)), (CRYSTAL_QUARRY['EMERALD'], (1.05, 2.05, -.2), .8, (0, 0, -14))]),
    'VELVET_21': dict(bg=((.8, 1, .75), (.04, .42, .2), (.0, .06, .03)), name='VELVET\n21', logo='VELVET   21', font='abril', outline=(.0, .07, .03), sparkle=(1, .9, .6), pieces=[
        (chips, (-1.95, .9, 0), 1.6, (0, 0, 10)), (cards, (0, 1.2, .3), 2.6, (0, 0, 0)), (dice, (1.95, .95, 0), 1.4, (0, 0, -12))]),
    'COIN_CLIMB': dict(bg=((.75, .88, 1), (.1, .2, .7), (.0, .02, .12)), name='COIN\nCLIMB', logo='COIN   CLIMB', font='abril', outline=(.02, .03, .2), sparkle=(1, .95, .7), pieces=[
        (lambda: coin_face('TAILS'), (-1.95, .9, 0), 1.5, (-20, 10, 14)), (lambda: coin_face('HEADS'), (0, 1.2, .3), 2.4, (-12, 0, 0)), (lux('COIN'), (1.95, .95, 0), 1.45, (0, 0, -12)),
        (star, (-1.0, 2.05, -.2), .8, (0, 0, 12)), (star, (1.05, 2.1, -.2), .7, (0, 0, -14))]),
    'GEM_SWEEP': dict(bg=((.7, 1, .85), (.04, .42, .36), (.0, .06, .07)), name='GEM\nSWEEP', logo='GEM   SWEEP', font='abril', outline=(.0, .07, .05), sparkle=(.8, 1, .9), pieces=[
        (sweep_bomb, (-1.95, .9, 0), 1.45, (0, 0, 14)), (lambda: step_cut((.05, .8, .35)), (0, 1.2, .3), 2.2, (0, 0, 0)), (amethyst_cluster, (1.95, .95, 0), 1.5, (0, 0, -10)),
        (CRYSTAL_QUARRY['SAPPHIRE'], (-1.0, 2.05, -.2), .8, (0, 0, 12)), (CRYSTAL_QUARRY['RUBY'], (1.05, 2.1, -.2), .75, (0, 0, -14))]),
    'PRISM_DROP': dict(bg=((.95, .75, 1), (.25, .15, .75), (.02, .01, .1)), name='PRISM\nDROP', logo='PRISM   DROP', font='abril', outline=(.05, .02, .2), sparkle=(1, .8, 1), pieces=[
        (neon_ball((.1, .85, 1)), (-1.95, .9, 0), .7, (0, 0, 0)), (peg_pyramid, (0, 1.15, .3), 1.55, (0, 0, 0)), (glass_prism, (1.95, .95, 0), 1.0, (0, 0, -10)),
        (neon_ball((1, .3, .75)), (-1.0, 2.05, -.2), .32, (0, 0, 0)), (neon_ball((1, .75, .15)), (1.05, 2.1, -.2), .3, (0, 0, 0))]),
    'CITRUS_COAST': dict(bg=((1, .95, .6), (.05, .6, .7), (.0, .08, .15)), name='CITRUS\nCOAST', font='lucky', pieces=[
        (lemon, (-1.6, 1.05, 0), 1.9, (0, 0, 15)), (orange, (1.6, 1.0, 0), 1.6, (0, 0, 0)), (watermelon, (0, 1.35, .4), 1.8, (0, 0, 0))]),
    'JADE_FORTUNE': dict(bg=JADE, name='JADE\nFORTUNE', font='abril', outline=(.0, .07, .03), pieces=[
        (fire('MINI'), (0, 1.2, .3), 2.2, (0, 0, 0)), (lux('COIN'), (-1.9, .9, 0), 1.5, (0, 0, 14)), (crown, (1.9, .95, 0), 1.6, (0, 0, -10))]),
    'MIDNIGHT_BARS': dict(bg=((.85, .6, 1), (.28, .1, .45), (.03, .01, .06)), name='JUNGLE\nTITAN', font='titan', outline=(.06, .02, .08), sparkle=(1, .85, .6), pieces=[
        (tower_scatter, (-1.85, .95, 0), 1.5, (0, 0, 10)), (titan_medallion, (0, 1.15, .3), 2.3, (0, 0, 0)), (pith_helmet, (1.85, .95, 0), 1.5, (0, 0, -12))]),
    'SEVEN_STARS_DELUXE': dict(bg=ROYAL, name='SEVEN STARS', kicker='DELUXE', kicker_below=True, font='abril', pieces=[
        (star, (-1.9, 1.0, 0), 1.5, (0, 0, 15)), (seven, (0, 1.15, .3), 2.3, (0, 0, 0)), (star, (1.9, 1.0, 0), 1.5, (0, 0, -15)), (video_scatter, (0, 2.05, -.3), 1.0, (0, 0, 0))]),
    'DRAGON_TIDE': dict(bg=OCEAN, name='DRAGON\nTIDE', font='titan', outline=(.0, .04, .1), sparkle=(.7, 1, 1), pieces=[
        (fish, (-.2, 1.1, .2), 3.9, (0, 0, 8)), (lux('COIN'), (2.25, .6, .4), 1.3, (0, 0, -10)), (fire('MINOR'), (-2.3, 1.7, -.2), 1.0, (0, 0, 0))]),
    'GALAXY_KENO': dict(bg=SPACE, name='GALAXY\nKENO', font='titan', sparkle=(.85, .9, 1), pieces=[
        (keno, (0, 1.15, .2), 3.4, (0, 0, 0))]),
    'TRIPLE_MATCH_SCRATCH': dict(bg=CANDY, name='TRIPLE\nMATCH', font='titan', pieces=[
        (scratch, (0, 1.15, .2), 2.8, (0, 0, -6)), (lux('COIN'), (-2.1, .8, .4), 1.3, (0, 0, 12)), (star, (2.05, 1.0, .3), 1.2, (0, 0, -12))]),
    'LOTERIA_SCRATCH': dict(bg=FIESTA, name='LOTERÍA', font='abril', pieces=[
        (cards, (0, 1.15, .2), 2.9, (0, 0, 0)), (scratch, (-2.0, .85, .3), 1.4, (0, 0, 12)), (lux('COIN'), (2.1, .8, .4), 1.3, (0, 0, -12))]),
    'BREAK_THE_BANK': dict(bg=EMBER, name='BREAK\nTHE BANK', font='titan', pieces=[
        (lambda: lux_bars(GOLD()), (0, .85, .5), 2.1, (0, 0, 0)), (fire('MAJOR'), (-1.95, 1.15, 0), 1.6, (0, 0, 0)), (fire('FIRE'), (1.95, 1.15, 0), 1.6, (0, 0, 0)),
        (lux('COIN'), (0, 1.9, -.4), 1.2, (0, 0, 0))]),
    'STARS_STRIPES_7S': dict(bg=((1, .9, .95), (.6, .05, .12), (.02, .03, .2)), name='STARS &\nSTRIPES 7s', font='titan', outline=(.02, .03, .2), sparkle=(1, 1, 1), rays=26, pieces=[
        (STARS_STRIPES['RED7'], (-1.85, 1.0, 0), 1.8, (0, 0, 10)), (STARS_STRIPES['WHITE7'], (0, 1.15, .3), 2.0, (0, 0, 0)), (STARS_STRIPES['BLUE7'], (1.85, 1.0, 0), 1.8, (0, 0, -10)),
        (star, (-2.6, 2.1, -.3), .9, (0, 0, 12)), (star, (2.6, 2.1, -.3), .9, (0, 0, -12))]),
    'DYNAMITE_VAULT': dict(bg=((1, .8, .35), (.55, .25, .05), (.08, .03, .0)), name='DYNAMITE\nVAULT', font='titan', outline=(.12, .03, .0), sparkle=(1, .85, .5), rays=26, pieces=[
        (DYNAMITE_VAULT['SAFE_G'], (0, 1.15, .2), 2.1, (0, 0, 0)), (DYNAMITE_VAULT['DYNAMITE'], (-2.05, 1.0, .4), 1.7, (0, 0, 28)), (DYNAMITE_VAULT['GOLD'], (2.05, .95, .4), 1.6, (0, 0, -10)),
        (DYNAMITE_VAULT['SAFE_D'], (-2.6, 2.15, -.3), .9, (0, 0, 10))]),
    'CARNIVAL_WHEEL': dict(bg=((1, .85, .4), (.7, .05, .12), (.08, .0, .1)), name='CARNIVAL\nWHEEL 7s', font='titan', outline=(.12, .0, .04), sparkle=(1, .9, .6), rays=28, pieces=[
        (CARNIVAL['HUB'], (0, 1.2, .2), 2.3, (0, 0, 8)), (CARNIVAL['SEVEN'], (-2.05, .95, .4), 1.6, (0, 0, 12)), (CARNIVAL['TICKET'], (2.05, 1.0, .4), 1.5, (0, 0, -14)),
        (CARNIVAL['MYSTERY'], (-2.6, 2.1, -.3), .9, (0, 0, 10))]),
    'PIAZZA_7S': dict(bg=((1, .95, .9), (.04, .42, .14), (.45, .02, .05)), name='PIAZZA\n7s', font='titan', outline=(.02, .12, .03), sparkle=(1, 1, .9), rays=26, pieces=[
        (PIAZZA['GREEN7'], (-1.85, 1.0, 0), 1.8, (0, 0, 10)), (PIAZZA['WHITE7'], (0, 1.15, .3), 2.0, (0, 0, 0)), (PIAZZA['RED7'], (1.85, 1.0, 0), 1.8, (0, 0, -10)),
        (PIAZZA['BAR3'], (-2.6, 2.1, -.3), .9, (0, 0, 12)), (PIAZZA['BAR1'], (2.6, 2.1, -.3), .9, (0, 0, -12))]),
    'DIAMOND_WILDS': dict(bg=((.75, .95, 1), (.15, .2, .6), (.0, .02, .1)), name='DIAMOND\nWILDS', font='abril', outline=(.0, .03, .12), sparkle=(.85, .95, 1), pieces=[
        (DIAMOND['WILD5'], (0, 1.15, .3), 2.1, (0, 0, 0)), (DIAMOND['WILD2'], (-2.0, .95, 0), 1.6, (0, 0, 12)), (DIAMOND['WILD3'], (2.0, .95, 0), 1.6, (0, 0, -12))]),
    'INFERNO_JACKPOT': dict(bg=EMBER, name='INFERNO\nJACKPOT', font='titan', pieces=[
        (jackpot_flame, (0, 1.2, .3), 2.4, (0, 0, 0)), (devil_seven, (-2.0, .95, 0), 1.6, (0, 0, 12)), (devil_seven, (2.0, .95, 0), 1.6, (0, 0, -12))]),
    'SHERIFFS_GOLD': dict(bg=SUNSET, name="SHERIFF'S\nGOLD", font='titan', outline=(.14, .04, .0), pieces=[
        (prize_star, (0, 1.1, .35), 2.3, (0, 0, 8)), (cowboy_hat, (-2.0, 1.0, 0), 2.0, (0, 0, 10)), (horseshoe, (2.05, 1.05, 0), 1.5, (0, 0, -14)),
        (cactus, (-2.6, 2.1, -.4), 1.4, (0, 0, 0)), (cactus, (2.7, 2.15, -.4), 1.2, (0, 0, 0))]),
    'STARBALL_KENO': dict(bg=((1, .9, .55), (.35, .1, .6), (.02, .0, .08)), name='STARBALL\nKENO', font='titan', outline=(.05, .0, .12), sparkle=(1, .95, .7), rays=26, ray_strength=.35, pieces=[
        (star, (0, 1.25, .4), 2.1, (0, 0, 0)), (keno, (-1.95, .9, 0), 1.9, (0, 0, 10)), (keno, (1.95, .9, 0), 1.9, (0, 0, -10))]),
    'HEXA_KENO': dict(bg=((.55, 1, .95), (.02, .35, .5), (.0, .03, .08)), name='HEXA\nKENO', font='titan', outline=(.0, .05, .08), sparkle=(.7, 1, 1), rays=24, ray_strength=.3, pieces=[
        (hex_spinner, (0, 1.2, .4), 1.9, (0, 0, 0)), (honeycomb, (-2.0, .9, 0), 1.6, (0, 0, 8)), (honeycomb, (2.0, .9, 0), 1.6, (0, 0, -8))]),
    'KRAKENS_DEEP': dict(bg=((.85, .5, 1), (.25, .02, .4), (.01, .0, .05)), name="KRAKEN'S\nDEEP", font='titan', outline=(.06, .0, .1), sparkle=(.8, .6, 1), pieces=[
        (kraken, (0, 1.05, .2), 3.0, (0, 0, 0)), (lux('COIN'), (-2.35, .7, .4), 1.0, (0, 0, 15)), (lambda: lux_bars(GOLD()), (2.3, .65, .4), 1.2, (0, 0, -10))]),
    'SHARK_FRENZY': dict(bg=OCEAN, name='SHARK\nFRENZY', font='titan', outline=(.0, .04, .1), sparkle=(.7, 1, 1), pieces=[
        (megalodon, (0, 1.1, .2), 4.2, (0, 0, 6)), (starfish, (-2.4, .5, .4), .9, (0, 0, 20)), (lux('COIN'), (2.4, .55, .4), 1.0, (0, 0, -15))]),
    'MONEY_MONSOON': dict(bg=((.7, 1, .75), (.05, .38, .3), (.0, .05, .05)), name='MONEY\nMONSOON', font='titan', outline=(.0, .07, .04), sparkle=(1, .9, .5), pieces=[
        (vault, (0, 1.05, .3), 2.4, (0, 0, 0)), (rain_cloud, (-2.0, 1.4, 0), 1.9, (0, 0, 6)), (rain_cloud, (2.05, 1.45, 0), 1.8, (0, 0, -6)),
        (lambda: lux_bars(GOLD()), (0, .1, .6), 1.3, (0, 0, 0))]),
    'LUXURY_LIFE': dict(bg=BLACK_GOLD, name='LUXURY\nLIFE', font='abril', pieces=[
        (lux('YACHT'), (-1.75, 1.2, 0), 2.3, (0, 0, 0)), (lux('JET'), (1.8, 1.55, 0), 2.1, (0, 0, 0)), (lux('GOLD'), (.1, .75, .5), 1.9, (0, 0, 0)),
        (lux('RING'), (0, 1.75, .2), 1.1, (0, 0, 0))]),
}


def tile(code, spec):
    stage()
    backdrop(*spec['bg'], rays=spec.get('rays', 18), ray_strength=spec.get('ray_strength', .22))
    sparkles(color=spec.get('sparkle', (1, .85, .55)), seed=len(code))
    for build, loc, size, rot in spec['pieces']: group(build, loc, size, rot)
    two_lines = '\n' in spec['name']
    # The name fills the lower part of the tile, as big as it fits; a kicker sits just above it (or below it).
    room_top, room_bottom = (-.15 if two_lines else -.55), -2.35
    below = spec.get('kicker_below')
    if 'kicker' in spec and not below:
        _, bottom = kicker(spec['kicker'], room_top); room_top = bottom - .05
    if 'kicker' in spec and below: room_bottom += .5
    top, bottom = title(spec['name'], spec['font'], (room_top + room_bottom) / 2, W * .84, room_top - room_bottom, outline=spec.get('outline', (.12, .02, .0)))
    if below: kicker(spec['kicker'], bottom - .02)
    scene = bpy.context.scene
    scene.render.filepath = os.path.join(OUT, f'TILE_{code}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered tile', code)


def intro(name, w, h, pieces):
    """The app's opening screen: the casino bursting out of a glowing centre, round a clear middle where the app draws
    its animated coin, LOOT777X and loading bar. One wide (16:9) and one tall (9:16) picture."""
    stage(w, h, 1600 if w > h else 900)
    backdrop((1, .72, .3), (.5, .08, .35), (.03, .0, .06), rays=22, ray_strength=.3, centre=(0, 0), reach=max(w, h) * .6)
    rng = random.Random(77)
    glow = GLOW((1, .85, .55), 7)
    for _ in range(140):
        r = rng.uniform(.015, .05)
        sphere((rng.uniform(-w * .6, w * .6), rng.uniform(-h * .6, h * .6), rng.uniform(-2.4, -.6)), (r, r, r), glow, 10)
    for build, loc, size, rot in pieces: group(build, loc, size, rot)
    bpy.context.scene.render.filepath = os.path.join(OUT, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)


coin = lux('COIN')
gold_bars = lambda: lux_bars(GOLD())
INTROS = {
    'INTRO_WIDE': (16.0, 9.0, [
        (roulette, (-5.3, 2.0, 0), 4.2, (0, 0, 0)), (slot_machine, (5.6, 1.4, 0), 3.6, (0, 0, -10)), (cards, (-5.6, -2.6, 0), 3.4, (0, 0, 12)),
        (chips, (5.4, -2.8, .4), 2.6, (0, 0, 30)), (dice, (-2.2, -3.4, 0), 1.5, (0, 0, 20)), (gold_bars, (2.3, -3.4, 0), 1.8, (0, 0, -10)),
        (coin, (-1.8, 3.4, 0), 1.2, (0, 0, 15)), (coin, (2.2, 3.5, 0), 1.0, (0, 0, -20)), (coin, (-7.4, -.2, 0), 1.0, (0, 0, 0)), (coin, (7.5, -.6, 0), 1.1, (0, 0, 0))]),
    'INTRO_TALL': (9.0, 16.0, [
        (roulette, (-2.0, 5.6, 0), 4.0, (0, 0, 0)), (slot_machine, (2.6, 5.2, 0), 3.2, (0, 0, -10)), (cards, (-2.4, -5.0, 0), 3.4, (0, 0, 12)),
        (chips, (2.6, -5.4, .4), 2.6, (0, 0, 30)), (dice, (-3.2, 2.6, 0), 1.4, (0, 0, 20)), (gold_bars, (3.0, -2.6, 0), 1.8, (0, 0, -10)),
        (coin, (3.2, 2.7, 0), 1.1, (0, 0, -20)), (coin, (-3.3, -2.6, 0), 1.1, (0, 0, 15)), (coin, (0, 7.2, 0), 1.0, (0, 0, 0)), (coin, (0, -7.3, 0), 1.0, (0, 0, 0))]),
}



# ---------------------------------------------------------------- inside the games
# Every game is played over its own scene (BG_<CODE>, 16:9): the tile's colours and pieces, moved out to the edges
# and corners where the reels don't cover them, softly out of focus. Its name is a separate 3D logo with a clear
# background (LOGO_<CODE>), drawn above the reels in place of the typed one.
EDGES = [(-6.3, 1.9, 2.6, 8), (6.3, 1.9, 2.6, -8), (-6.5, -2.4, 2.3, -6), (6.5, -2.4, 2.3, 6), (-4.9, 3.6, 1.6, 12), (4.9, 3.6, 1.6, -12)]

def soft_glow(colour, strength):
    """A disc of light that is brightest in the middle and fades to nothing at its rim, like an out-of-focus bulb."""
    m = bpy.data.materials.new('SoftGlow'); m.use_nodes = True; m.blend_method = 'BLEND'
    nt = m.node_tree; n, l = nt.nodes, nt.links
    for node in list(n):
        if node.type != 'OUTPUT_MATERIAL': n.remove(node)
    coords = n.new('ShaderNodeTexCoord'); mapping = n.new('ShaderNodeMapping')
    mapping.inputs['Location'].default_value = (-1, -1, 0); mapping.inputs['Scale'].default_value = (2, 2, 1)
    grad = n.new('ShaderNodeTexGradient'); grad.gradient_type = 'SPHERICAL'
    l.new(coords.outputs['Generated'], mapping.inputs['Vector']); l.new(mapping.outputs['Vector'], grad.inputs['Vector'])
    soft = n.new('ShaderNodeMath'); soft.operation = 'POWER'; soft.inputs[1].default_value = 2.2; l.new(grad.outputs['Fac'], soft.inputs[0])
    emit = n.new('ShaderNodeEmission'); emit.inputs['Color'].default_value = (*colour, 1); emit.inputs['Strength'].default_value = strength
    clear = n.new('ShaderNodeBsdfTransparent'); mix = n.new('ShaderNodeMixShader')
    l.new(soft.outputs[0], mix.inputs['Fac']); l.new(clear.outputs[0], mix.inputs[1]); l.new(emit.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], n['Material Output'].inputs['Surface'])
    return m


def scene_bg(code, spec):
    w, h = 16.0, 9.0
    stage(w, h, 1600)
    scene = bpy.context.scene; scene.cycles.samples = 64
    hot, mid, edge = spec['bg']
    # Dimmer than the tile: it sits behind the reels and the buttons.
    dim = lambda c, k: tuple(v * k for v in c)
    backdrop(dim(hot, .5), dim(mid, .55), dim(edge, .7), rays=spec.get('rays', 22), ray_strength=spec.get('ray_strength', .22) * .5, centre=(0, .2), reach=9)
    rng = random.Random(len(code) * 7)
    glow = GLOW(spec.get('sparkle', (1, .85, .55)), 6)
    for _ in range(50):
        r = rng.uniform(.015, .04)
        sphere((rng.uniform(-w * .6, w * .6), rng.uniform(-h * .6, h * .6), rng.uniform(-2.4, -.6)), (r, r, r), glow, 10)
    # Casino lights far behind, out of focus: soft glows of the game's colours that fade out at their edges.
    for _ in range(16):
        r = rng.uniform(.5, 1.1); colour = (hot, mid, (1, .8, .45))[rng.randrange(3)]
        bpy.ops.mesh.primitive_circle_add(vertices=48, radius=r, fill_type='NGON', location=(rng.uniform(-w * .75, w * .75), rng.uniform(-h * .7, h * .7), -2.8))
        add(bpy.context.object, soft_glow(colour, rng.uniform(.35, .8)))
    pieces = spec['pieces']
    for i, (x, y, size, turn) in enumerate(EDGES):
        build = pieces[i % len(pieces)][0]
        group(build, (x, y, -.4), size, (0, 0, turn))
    cam = scene.camera.data
    cam.dof.use_dof = True; cam.dof.focus_distance = scene.camera.location.z - 1.5; cam.dof.aperture_fstop = 1.1
    scene.render.filepath = os.path.join(OUT, f'BG_{code}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered background', code)


def scene_logo(code, spec):
    w, h = 12.0, 4.2
    stage(w, h, 1200)
    scene = bpy.context.scene; scene.render.film_transparent = True
    bloom(.25)
    # A logo can name itself (logo=...) where a font's narrow space runs the words together.
    name = spec.get('logo') or (spec['name'].replace('\n', ' ') if len(spec['name']) <= 18 else spec['name'])
    top = 1.9
    if 'kicker' in spec and not spec.get('kicker_below'):
        _, bottom = kicker(spec['kicker'], top, max_w=w * .5); top = bottom - .08
    room_bottom = -1.95 + (.55 if spec.get('kicker_below') else 0)
    t_top, t_bottom = title(name, spec['font'], (top + room_bottom) / 2, w * .94, top - room_bottom, outline=spec.get('outline', (.12, .02, .0)))
    if spec.get('kicker_below'): kicker(spec['kicker'], t_bottom - .04, max_w=w * .4)
    scene.render.filepath = os.path.join(OUT, f'LOGO_{code}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered logo', code)


# Money Monsoon's reel symbols (MM_<NAME>, 512px, clear background); MM picks them all.
for name, build in MONSOON.items():
    if (ONLY and f'MM_{name}' in ONLY) or 'MM' in ONLY: monsoon_symbol(name, build)

# Sheriff's Gold's reel symbols (SG_<NAME>, named by the engine's symbols: SEVEN is the hat, BADGE the prize star); SG picks them all.
for name, build in SHERIFF.items():
    if (ONLY and f'SG_{name}' in ONLY) or 'SG' in ONLY: sheriff_symbol(name, build)

# The classic games' symbols (SS_ / DW_ / IJ_ / PZ_<NAME>); SS, DW, IJ or PZ picks a set.
for prefix, builds in CLASSIC_SETS.items():
    for name, build in builds.items():
        if (ONLY and f'{prefix}_{name}' in ONLY) or prefix in ONLY: reset(); build(); render(f'{prefix}_{name}')

# The fish tables' bosses (FT_<NAME>, clear background) and seabeds (FS_<CODE>, 16:9); FT / FS pick a kind.
for code, spec in FISH_TABLES.items():
    if (ONLY and spec['bossName'] in ONLY) or 'FT' in ONLY: reset(); spec['boss'](); render(spec['bossName'])
    if (ONLY and spec['seabed']['name'] in ONLY) or 'FS' in ONLY: seabed_scene(**spec['seabed'])

# Names on the command line pick what to render: a game code (its tile), BG_<CODE> / LOGO_<CODE>, or BG / LOGO /
# TILES for all of a kind. Nothing renders everything.
for code, spec in TILES.items():
    if not ONLY or code in ONLY or 'TILES' in ONLY: tile(code, spec)
    if not ONLY or f'BG_{code}' in ONLY or 'BG' in ONLY: scene_bg(code, spec)
    if not ONLY or f'LOGO_{code}' in ONLY or 'LOGO' in ONLY: scene_logo(code, spec)
for name, (w, h, pieces) in INTROS.items():
    if not ONLY or name in ONLY: intro(name, w, h, pieces)
