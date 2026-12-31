"""Renders the film behind the app's sign-in screen: a six-second loop of our own casino pieces, with no start or end.

    /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/render-login.py -- <out dir> [first last [step]]

The roulette wheel turns with its ball running the other way, gold coins rain past it, and chips, dice and aces tumble
in the light. Everything sits at the left: the sign-in form is drawn over the darker right side. Frames go to
<out dir>/LOGIN_0001.png and on; naming a first and last frame renders only those (LOGIN_PX sets the width, LOGIN_SAMPLES
the quality), and the frames are then put together as assets/intro/login.mp4 and its still, LOGIN_POSTER.jpg:

    ffmpeg -framerate 24 -i LOGIN_%04d.png -an -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 23 -preset slow -movflags +faststart login.mp4
"""
import math, os, random, sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
_tiles = open(os.path.join(HERE, 'render-tiles.py')).read()
exec(_tiles[:_tiles.index("\n# Money Monsoon's reel symbols")], globals())

FRAMES, FPS = 144, 24
PX, SAMPLES = int(os.environ.get('LOGIN_PX', 1440)), int(os.environ.get('LOGIN_SAMPLES', 32))
TAU = math.tau
W_, H_ = 16.0, 9.0


def animate(o, path, value):
    """Keys {value(t)} on every frame (t runs 0 to 1 over the loop, a little past both ends so motion blur loops too)."""
    for f in range(0, FRAMES + 3):
        setattr(o, path, value((f - 1) / FRAMES)); o.keyframe_insert(path, frame=f)


def straight(o):
    """Plain lines between the keys, one frame apart; a piece going back to the top jumps, or its blur would draw a streak."""
    action = o.animation_data.action
    curves = action.fcurves if hasattr(action, 'fcurves') else action.layers[0].strips[0].channelbags[0].fcurves
    for curve in curves:
        keys = curve.keyframe_points
        for i, key in enumerate(keys):
            jump = curve.data_path == 'location' and i + 1 < len(keys) and abs(keys[i + 1].co.y - key.co.y) > 4
            key.interpolation = 'CONSTANT' if jump else 'LINEAR'


def empty(name, parent=None):
    o = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(o); o.parent = parent
    return o


def made_by(build):
    before = set(bpy.context.scene.objects); build()
    return [o for o in bpy.context.scene.objects if o not in before]


def wheel(loc, size, tilt):
    """The roulette wheel: the wooden bowl stands still, everything inside its gold rim turns once, the ball twice back."""
    parts = made_by(roulette_parts)
    still, ball = parts[:2], parts[-1]
    lean, turn, run = empty('Lean'), empty('Turn'), empty('Run')
    turn.parent = run.parent = lean
    for o in parts:
        if o.parent is None: o.parent = lean if o in still else run if o is ball else turn
    lean.location = loc; lean.scale = (size / 3.04,) * 3; lean.rotation_euler = tuple(math.radians(a) for a in tilt)
    animate(turn, 'rotation_euler', lambda t: (0, 0, TAU * t)); animate(run, 'rotation_euler', lambda t: (0, 0, -TAU * 2 * t))
    straight(turn); straight(run)


def two_sided_coin():
    gold, dark = mat('CoinGold', (1, .66, .16), metallic=.85, rough=.22), mat('CoinRim', (.9, .5, .1), metallic=.9, rough=.25)
    ink = mat('CoinMark', (.32, .12, .01), metallic=.4, rough=.4)
    bpy.ops.mesh.primitive_cylinder_add(vertices=72, radius=.4, depth=.07); body = bpy.context.object
    b = body.modifiers.new('Bevel', 'BEVEL'); b.width = .014; b.segments = 2; bpy.ops.object.shade_smooth(); add(body, gold)
    for side in (1, -1):
        bpy.ops.mesh.primitive_torus_add(major_radius=.33, minor_radius=.016, major_segments=64, minor_segments=8, location=(0, 0, .036 * side)); add(bpy.context.object, dark)
        mark = text('$', .5, .02, .004, ink, loc=(0, -.01, .042 * side))
        if side < 0: mark.rotation_euler = (math.pi, 0, 0)


def two_sided_chip(base):
    """The chip with its 7 and gold ring on the back too: here it is seen from every side."""
    chip((0, 0, 0), (0, 0, 0), base)
    pivot = next(o for o in reversed(bpy.context.scene.objects[:]) if o.name.startswith('Chip'))
    bpy.ops.mesh.primitive_torus_add(major_radius=.42, minor_radius=.018, location=(0, 0, -.072)); ring = add(bpy.context.object, GOLD()) or bpy.context.object
    seven_ = text('7', .42, .01, .004, base(), loc=(0, .02, -.074)); seven_.rotation_euler = (math.pi, 0, 0)
    ring.parent = seven_.parent = pivot


def tumbler(source, loc, scale, turns, tilt, phase=0., drop=0, bob=.0, sway=.0):
    """A copy of {source}'s parts that turns {turns} (whole numbers, so it loops) and either falls {drop} times or bobs."""
    pivot = empty('Tumbler')
    copies = {}
    for o in source:
        c = o.copy(); bpy.context.scene.collection.objects.link(c); copies[o] = c; c.hide_render = False
    for o, c in copies.items(): c.parent = copies.get(o.parent, pivot) if o.parent else pivot
    pivot.scale = (scale,) * 3
    x, y, z = loc
    # A falling piece leaves below the picture and comes back above it; the jump happens out of sight.
    top = 7.2 - z * .35
    if drop: animate(pivot, 'location', lambda t: (x + sway * math.sin(TAU * (t + phase)), top - ((t * drop + phase) % 1) * top * 2, z))
    else: animate(pivot, 'location', lambda t: (x + sway * math.cos(TAU * (t + phase)), y + bob * math.sin(TAU * (t + phase)), z))
    animate(pivot, 'rotation_euler', lambda t: tuple(math.radians(a) + TAU * n * t for a, n in zip(tilt, turns)))
    straight(pivot)
    return pivot


def rock(pivot, tilt, swing, phase=0.):
    """Swings a piece gently instead of turning it over."""
    animate(pivot, 'rotation_euler', lambda t: tuple(math.radians(a + s * math.sin(TAU * (t + phase))) for a, s in zip(tilt, swing)))
    straight(pivot)


def template(build):
    parts = made_by(build)
    for o in parts: o.hide_render = True
    return parts


def film():
    stage(W_, H_, PX)
    scene = bpy.context.scene
    scene.cycles.samples = SAMPLES; scene.render.use_persistent_data = True
    scene.frame_start, scene.frame_end, scene.render.fps = 1, FRAMES, FPS
    scene.render.use_motion_blur = True; scene.render.motion_blur_shutter = .4
    scene.render.motion_blur_position = 'START'   # from each key onward, so a jump between two keys is never blurred
    bloom(.4)
    centre = (-3.4, -.2)
    # The wall of light turns by exactly one ray each loop.
    rays = 20
    backdrop((.95, .3, .06), (.17, .008, .1), (.006, .0, .016), rays=rays, ray_strength=.5, centre=(0, 0), reach=5.6)
    wall = next(o for o in scene.objects if o.type == 'MESH' and o.active_material and o.active_material.name.startswith('Backdrop'))
    wall.scale = (2, 2, 1); wall.location = (*centre, -4.5)
    animate(wall, 'rotation_euler', lambda t: (0, 0, TAU / rays * t)); straight(wall)

    rng = random.Random(21)
    # Casino lights far behind, out of focus, breathing in turn.
    for i in range(34):
        r = rng.uniform(.25, .8); colour = ((1, .55, .15), (1, .15, .55), (.45, .2, 1), (1, .8, .4))[i % 4]; phase = rng.random()
        bpy.ops.mesh.primitive_circle_add(vertices=40, radius=r, fill_type='NGON', location=(rng.uniform(-10, 10), rng.uniform(-5.4, 5.4), -4.2 + i * .01)); o = bpy.context.object
        add(o, soft_glow(colour, rng.uniform(.5, 1.1)))
        animate(o, 'scale', lambda t, p=phase: (.8 + .3 * math.sin(TAU * (t + p)),) * 2 + (1,)); straight(o)
    # Gold dust rising.
    dust = GLOW((1, .8, .4), 7)
    for i in range(70):
        r = rng.uniform(.012, .035); x, z, phase = rng.uniform(-9, 8), rng.uniform(-3, 1.5), rng.random()
        o = sphere((0, 0, 0), (r, r, r), dust, 8)
        animate(o, 'location', lambda t, x=x, z=z, p=phase: (x + .25 * math.sin(TAU * (t + p)), -5.8 + ((t + p) % 1) * 11.6, z)); straight(o)

    wheel((-3.5, -1.0, -.6), 7.4, (-52, 0, 10))

    coin = template(two_sided_coin)
    red, black = template(lambda: two_sided_chip(RED)), template(lambda: two_sided_chip(BLACK))
    purple = template(lambda: two_sided_chip(lambda: mat('Purple', (.32, .02, .5), rough=.25, coat=1)))
    red_die, blue_die = template(lambda: die((0, 0, 0), (0, 0, 0), (.75, .02, .04))), template(lambda: die((0, 0, 0), (0, 0, 0), (.02, .12, .55)))
    hearts, spades = template(lambda: card((0, 0, 0), (0, 0, 0), 'A', True)), template(lambda: card((0, 0, 0), (0, 0, 0), 'A', False))

    spades[3].location.y += .13   # the stem meets the spade
    # Playing cards are paper: matt, so the lamps don't wipe out a face as it sways.
    for o in hearts + spades:
        for slot in o.material_slots:
            shader = slot.material.node_tree.nodes['Principled BSDF']
            shader.inputs['Roughness'].default_value = .9; shader.inputs['Coat Weight'].default_value = 0; shader.inputs['Specular IOR Level'].default_value = .1

    # The rain of coins: most pass behind or beside the wheel, a few close to the camera and out of focus.
    for i in range(30):
        near = i % 10 == 0
        x = rng.uniform(-8.6, 2.6) if not near else rng.choice((-7.6, -6.4, 1.2))
        z = rng.uniform(5.5, 7) if near else rng.uniform(-3.2, 1.8)
        tumbler(coin, (x, 0, z), rng.uniform(1.0, 1.5), (rng.choice((1, 2, -2, -1)), rng.choice((1, -1, 2)), 0), (rng.uniform(0, 360), rng.uniform(0, 360), rng.uniform(0, 360)),
                phase=i / 30 + rng.uniform(0, .02), drop=1 if i % 3 else 2, sway=rng.uniform(0, .3))
    # The pieces that float round the wheel.
    for source, loc, size, turns, tilt, phase in (
            (red, (-7.0, 1.5, 1.2), 1.35, (1, 0, 1), (60, 10, 0), 0), (black, (-.2, -3.3, 2.0), 1.3, (-1, 0, 1), (50, -20, 0), .3),
            (purple, (1.0, 1.0, .4), 1.25, (1, 1, 0), (70, 20, 0), .6), (red_die, (-6.4, -2.9, 2.2), 1.15, (1, 1, 0), (28, -18, 22), .2),
            (blue_die, (-1.1, 2.6, .8), 1.0, (-1, 1, 0), (-20, 35, -15), .7)):
        tumbler(source, loc, size, turns, tilt, phase, bob=.28, sway=.12)
    for source, loc, size, tilt, phase in ((hearts, (-5.0, 2.55, .9), 1.35, (-14, 22, 16), .1), (spades, (-3.4, 2.75, .5), 1.35, (-14, -14, -8), .35)):
        piece = tumbler(source, loc, size, (0, 0, 0), tilt, phase, bob=.18, sway=.1)
        rock(piece, tilt, (8, 26, 5), phase)

    light('Warm', (-3.5, 1, 7), 260, (1, .72, .42), 4)
    # The studio's lamps are set for symbols on their own; here they would wash the pieces out.
    for o in scene.objects:
        if o.type == 'LIGHT' and o.name != 'Warm': o.data.energy *= .5
    for node in scene.world.node_tree.nodes:
        if node.type == 'BACKGROUND': node.inputs['Strength'].default_value *= .6
    cam = scene.camera.data
    cam.dof.use_dof = True; cam.dof.focus_distance = scene.camera.location.z - .8; cam.dof.aperture_fstop = .9


film()
scene = bpy.context.scene
picked = [int(a) for a in ARGS[1:]]
first, last, step = (picked + [1, FRAMES, 1][len(picked):])[:3]
for frame in range(first, last + 1, step):
    scene.frame_set(frame); scene.render.filepath = os.path.join(OUT, f'LOGIN_{frame:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', frame, flush=True)
