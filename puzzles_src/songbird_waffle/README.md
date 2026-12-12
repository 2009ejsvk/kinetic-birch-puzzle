# Dawn chorus • waffle trial

Run from the repository root in PowerShell with Blender 5.1, the repository's Python CAD dependencies, rtree, Playwright Core and Chrome installed.

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe'
& $blender -b --factory-startup -P puzzles_src/songbird_waffle/sculpt.py
python -B -m puzzles_src.songbird_waffle.build 3
& $blender -b --factory-startup -P cad_engine/blender_render.py -- public/puzzles/songbird_waffle/blueprint.json qa/songbird_waffle/round3
node puzzles_src/songbird_waffle/webgl.mjs
python -B -m puzzles_src.songbird_waffle.alignment
python -B -m puzzles_src.songbird_waffle.evidence
```

Inspect the two overlays, the eight Cycles views, and all mobile and fold captures before updating round3/review.json. Then run `python -B -m puzzles_src.songbird_waffle.evidence record`. A passing independent inventory only confirms that the image files decode.

## Geometry and drive

The two Catmull–Clark control cages produce dense, closed triangle meshes. Transverse stations narrow toward the loft ends. Trimesh plane sections supply each convex outer contour. A negative offset leaves a 6.6 mm annulus and a 7 mm longitudinal shell. For each separated top or bottom intersection, the compiler splits the Manifold overlap at its mid-height and cuts opposing open slots. The machined stock is tested over 72 phases. Static relative poses are invariant.

The plumage solver casts each footprint against installed plates in the direction of the sampled triangle normal, with a rake correction on the breast. The resulting seat can be a point or edge contact. A connected proximity graph does not guarantee sufficient glue area. The web test excludes pointed tips. The SVG holds through-cut paths. Optional surface marks are carried in the blueprint and UV atlas.

The eccentric's 4 mm throw lifts the guided shoe. The 16 mm rocker and horizontal yoke slot yield an angular excursion of asin(4/16) either side of rest. Two independently gated player wings each have a square through-key and two retained cover layers. Tests measure output loss and clearances. Gravity return, friction, tolerances, glue and final assembly sequencing of the factory frame have not been physically tested.

## Iteration history

Round 1 tested the cage and linkage, exposing two narrow webs. Round 2 resampled the rib stations and introduced the initial tangent plumage and facial discs. The side views exposed excessive overhang and the front showed separate facial islands. Round 3 uses overlapping cheek fans, a single brow bridge, a raised two-piece singing bill, a reoriented breast and a keyed leading-edge cover. The round folders retain the actual intermediate geometry and evidence. Rebuilding an earlier stage with the current shared helpers can include later corrections.
