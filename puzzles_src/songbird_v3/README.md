# Songbird v3

The local cartridge uses millimetres and 2 mm stock. World Y is up and positive Z faces the viewer. In the side elevations, the first local coordinate is minus Z. Slots 1, 2 and 3 are the crank handle, port spindle key and starboard spindle key.

## Drive

Two 16-tooth involute gears on 32 mm centres reverse rotation. The eccentric has a 5 mm offset. Its pin slides horizontally in the bottom slot of the reed. The upper slot drives a 13 mm rocker attached to the transverse shaft. For crank angle t the reed displacement is 5 sin(t) and the rocker angle is −asin(5 sin(t) / 13). The wing drivers inherit the shaft transform and have no additional local rotation. Each requires its matching key. The crank removal stops both outputs. Key removal stops only that side.

The solver records rigid displacements at 72 equally spaced phases. This is an ideal kinematic model. The graph checks that coupled parts have a contact path. It does not solve forces, play, friction, internal stresses or the assembly sequence of all pre-mounted parts. The three player insertions have independent swept-volume checks. The laser file contains cut contours. Surface linework remains in the blueprint. There is no stock-specific kerf correction.

## Rebuild and verify

Run from the project root in PowerShell. The first two prototypes are frozen as original blueprint snapshots in their round directories. Their early lighting tests are in the original subdirectories. Round 3 regenerates from the source modules and the GPT front orthographic reference.

```powershell
$d = 'qa/songbird_v3/round3'
python -B puzzles_src/songbird_v3/build.py 3
& 'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe' -b --factory-startup -t 8 -P puzzles_src/songbird_v3/render.py -- "$d/blueprint.json" $d
python -B puzzles_src/songbird_v3/registration.py 3
node puzzles_src/songbird_v3/webgl.mjs
python -B puzzles_src/songbird_v3/verify.py 3 --publish
```

The final command copies the three cartridge artifacts into the project, runs the shared falsifier and calls the independent audit for this cartridge only. Review the images again if geometry changes. The review in round3 describes the inspected version. The report records its blueprint hash. F5 and F6 in the shared code check evidence and inspection. Read the separate visual verdict before deciding whether to release.

## Evidence

The WebGL test renders the installed model through the project studio and cartridge adapter on phone and foldable viewports. The test loads local files in memory. It does not simulate a complete gameplay session. WebGL uses the baked contact atlas. Cycles uses ray-traced ambient occlusion and its own daylight rig.

The 50% overlays compare the front crops of both 02 proof sheets and the front and side elevations of both 03 sheets. The perspective hero images are not orthographic. Overlay panels run from GPT to NB3, with the orthographic view first for each source. A contour threshold can miss shaded wood. The two concepts also disagree on tail orientation, beak, pedestal and proportions. No numeric overlap threshold substitutes for visual inspection.

