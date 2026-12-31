"""
Renders European roulette's wheel in 3D with Blender (Cycles), looking straight down so the games can turn it:

    blender --background --python scripts/render-roulette.py -- <out-dir>

Three layers, all at one scale (an orthographic camera {SCALE} units across, {SIZE} pixels) so they line up when
stacked:
  RL_ROTOR  the turning part: 37 pockets in European order (0 at the top, then clockwise 32, 15, 19, ...), the
            numbered ring outside them, the wooden cone and the gold turret. The pocket centres sit at ROTOR_POCKET.
  RL_BOWL   the fixed part: the sloped ball track, the eight diamond deflectors and the wooden rim, clear in the middle.
  RL_BALL   the ivory ball, its own small render.
The games keep these radii (as fractions of the image) in step: the ball runs at TRACK and comes to rest at POCKET.
"""
import bpy, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
_source = open(os.path.join(HERE, 'render-symbols.py')).read()
exec(_source[:_source.index('\nfor name, build in list(SYMBOLS')], globals())

ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
REDS = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
SCALE, SIZE = 3.4, 1024
STEP = 2 * math.pi / 37
POCKET_IN, POCKET_OUT, NUM_OUT = .80, 1.06, 1.24       # the pockets, then the numbered ring
TRACK_IN, TRACK_OUT, RIM_OUT = 1.27, 1.52, 1.68        # the ball track, then the rim

WOOD = lambda: mat('Wood', (.11, .04, .015), rough=.3, coat=1, bump=.05, bump_scale=40)
DARK_WOOD = lambda: mat('DarkWood', (.08, .03, .01), rough=.3, coat=1, bump=.05, bump_scale=40)
TRACK = lambda: mat('Track', (.09, .05, .03), rough=.22, coat=1)
POCKET_RED = lambda: mat('PocketRed', (.5, .02, .04), rough=.25, coat=.8)
POCKET_BLACK = lambda: mat('PocketBlack', (.02, .02, .025), rough=.25, coat=.8)
POCKET_GREEN = lambda: mat('PocketGreen', (.0, .3, .12), rough=.25, coat=.8)
INK = lambda: mat('Ink', (1, .96, .86), rough=.3)
IVORY = lambda: mat('Ivory', (.96, .94, .88), rough=.08, coat=1)

def top_camera():
    """An orthographic camera straight down, so a turn of the image is a turn of the wheel."""
    cam = bpy.context.scene.camera
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = SCALE
    cam.location = (0, 0, 10); cam.rotation_euler = (0, 0, 0)

def ring_sector(r0, r1, a0, a1, depth, z, material, steps=6):
    """A flat annular sector between radii r0 and r1, angles a0 to a1 (clockwise from the top)."""
    pts = [(r1 * math.sin(a0 + (a1 - a0) * k / steps), r1 * math.cos(a0 + (a1 - a0) * k / steps)) for k in range(steps + 1)]
    pts += [(r0 * math.sin(a1 - (a1 - a0) * k / steps), r0 * math.cos(a1 - (a1 - a0) * k / steps)) for k in range(steps + 1)]
    return prism(pts, depth, z, material)

def rotor():
    for i, n in enumerate(ORDER):
        a0, a1 = i * STEP - STEP / 2, i * STEP + STEP / 2
        colour = POCKET_GREEN if n == 0 else POCKET_RED if n in REDS else POCKET_BLACK
        ring_sector(POCKET_IN, POCKET_OUT, a0, a1, .06, .0, colour())                # the pocket floor, sunk
        ring_sector(POCKET_OUT, NUM_OUT, a0, a1, .04, .12, colour())                 # the numbered ring, raised
        # The fret between this pocket and the next: a gold wall from the cone out to the numbered ring.
        f0, f1 = a1 - .012, a1 + .012
        ring_sector(POCKET_IN - .02, POCKET_OUT, f0, f1, .16, .14, GOLD(), steps=1)
        t = text(str(n), .13, .006, .002, INK(), loc=(((POCKET_OUT + NUM_OUT) / 2) * math.sin(i * STEP), ((POCKET_OUT + NUM_OUT) / 2) * math.cos(i * STEP), .135))
        t.rotation_euler = (0, 0, -i * STEP)
    lathe([(NUM_OUT, .12), (NUM_OUT + .03, .1)], GOLD(), 148, .02)
    lathe([(POCKET_OUT, .13), (POCKET_OUT, .1)], GOLD(), 148, .015)
    # The cone rising from the pockets to the turret, and the turret's four arms.
    lathe([(POCKET_IN - .02, .1), (.55, .22), (.32, .3)], WOOD(), 148, .03)
    lathe([(.34, .3), (.18, .36), (.0, .4)], GOLD(), 96, .03)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.05, depth=.35, location=(0, 0, .55)); add(bpy.context.object, GOLD())
    sphere((0, 0, .74), (.08, .08, .08), GOLD())
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        arm = sphere((.17 * math.sin(a), .17 * math.cos(a), .48), (.035, .2, .035), GOLD()); arm.rotation_euler = (0, 0, -a)
        sphere((.36 * math.sin(a), .36 * math.cos(a), .48), (.05, .05, .05), GOLD())

def bowl():
    # The ball track sloping down to the rotor, the rim around it, and the eight diamonds on the track.
    lathe([(TRACK_IN, .05), (TRACK_OUT, .2)], TRACK(), 160, .03)
    lathe([(TRACK_OUT, .2), (TRACK_OUT + .02, .32), (RIM_OUT, .3), (RIM_OUT, .1)], DARK_WOOD(), 160, .04)
    lathe([(TRACK_OUT + .01, .33), (TRACK_OUT + .05, .34)], GOLD(), 160, .02)
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8; r = (TRACK_IN + TRACK_OUT) / 2 - .03
        d = prism([(0, .07), (.025, 0), (0, -.07), (-.025, 0)], .04, .2, GOLD(), .006)
        d.location = (r * math.sin(a), r * math.cos(a), 0); d.rotation_euler = (0, 0, -a)

def ball():
    sphere((0, 0, 0), (1, 1, 1), IVORY(), 64)

for name, build, scale in (('RL_ROTOR', rotor, SCALE), ('RL_BOWL', bowl, SCALE), ('RL_BALL', ball, 2.4)):
    if ONLY and name not in ONLY: continue
    reset(); build(); top_camera(); bpy.context.scene.camera.data.ortho_scale = scale
    bpy.context.scene.render.resolution_x = bpy.context.scene.render.resolution_y = SIZE if name != 'RL_BALL' else 128
    bpy.context.scene.render.filepath = os.path.join(OUT, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('rendered', name)
