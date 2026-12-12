# Celestial Moon-Hare Pendulum Theatre

Run from the project root with Python 3.12, NumPy, Shapely 2.1, OpenCV, scikit-image, manifold3d, networkx and Pillow. WebGL capture uses the workspace's Three.js and playwright-core with Chrome. The art source is the GPT screen sheet and the registration source is its orthographic sheet.

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe'
python -B puzzles_src/theatre/build.py 1
python -B puzzles_src/theatre/audit.py 1
python -B puzzles_src/theatre/build.py 2
python -B puzzles_src/theatre/audit.py 2
& $blender -b --factory-startup -t 8 --python-exit-code 1 -P puzzles_src/theatre/cycles.py -- 2 front_headon left hero_34 rear top *> qa/theatre/round2/cycles.log
python -B puzzles_src/theatre/overlay.py 2
python -B puzzles_src/theatre/build.py 3
python -B puzzles_src/theatre/audit.py 3
& $blender -b --factory-startup -t 8 --python-exit-code 1 -P puzzles_src/theatre/cycles.py -- 3 *> qa/theatre/round3/cycles.log
python -B puzzles_src/theatre/overlay.py 3
node puzzles_src/theatre/webgl.mjs
python -B puzzles_src/theatre/verify.py
```

The retained rounds are snapshots of the actual iterations. The current generator includes shared geometry fixes from later rounds. Inspect changed render sets and update the review before treating a new build as accepted. The verifier records hashes of the inspected views. The independent workspace audit can also read the published files.

## Assembly and motion

The laser sheet uses millimetres. Blue paths engrave and red paths cut. The first region contains seven player parts. Separate bearing buttons, crank pin disks, hanging pin disks and the hook retainer are assigned to their installation steps with `requiresSlot`. Each bearing button attaches to the journal end and must remain free of the wheel. The pendulum's hook can slide over the peg along the assembly axis before the finial is attached.

A 2.5 mm module and a 20 degree pressure angle give 55 mm and 65 mm pitch distances. One turn of the 32-tooth crown corresponds to 4/3 turns at either drive and -8/5 turns at the idlers. The cam pin follows an 8 mm radius. The slotted rocker turns about a second journal 48 mm below the crown. The keyed moon swing follows the moving peg. Its angular response is prescribed, with no friction or dynamic load simulation.

The two input branches converge on a single wheel. The puzzle requires both paths before it enables the crown. Removal breaks the corresponding mechanical path, while the remaining branch could still drive an actual physical wheel. The light panels represent illuminated planar stock. The design has no tested electrical installation, kerf compensation, adhesive or bearing fit. Physical fabrication remains untested.

