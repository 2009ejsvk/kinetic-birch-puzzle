# Radial Seven

Run `python -B puzzles_src/biplane/release.py --rebuild` from the project root. Use `--rebuild --final-only` to preserve the first two rounds and rebuild the release. With neither flag, the command rechecks the existing serialized cartridge, regenerates the sheet and writes a report. Visual approval still requires inspecting the rendered views.

Python dependencies are manifold3d, Shapely, NumPy, SciPy, Numba, NetworkX, OpenCV and Pillow. The renderer uses Blender 5.1 and the project’s Three.js and playwright-core dependencies with installed Chrome. The WebGL harness intercepts requests locally. It uses the host cartridge adapter, extrusion routine, material shader and stage renderer.

## Assembly

All profiles are flat 2 mm stock. The surface normals use local +Z. The ground plane is XZ, the radial engine faces world +Z and its shaft passes through (0,134). The SVG contains a 332 × 124 mm player tray in its upper left corner. Blue paths represent engraving and red paths represent through cuts. Cut sizes are nominal, with no machine-specific kerf compensation.

| Slot | Insert axis | Travel | Prerequisites | Mechanical function |
| --- | --- | ---: | --- | --- |
| 1 | −Y | 64 mm | None | Captures eight X-frame fingers. The rim, binding, cambered ribs and spars travel as one upper wing. |
| 2 | −Z | 46 mm | 1 | Keys the six-spoke driver onto the lower input journal. Unlocks drive. |
| 3 | −Z | 46 mm | 1, 2 | Meshes the pinion, seats its bore on the nose journal and adds the thrust collar and square spindle extension. Unlocks pinion. |
| 4 | −Z | 46 mm | 1, 2, 3 | The single square propeller bore captures the spindle. Unlocks prop. |

The host associates preassembled stock with the player handle using `requiresSlot`. The four handles alone have `role: "player"`. The flight surfaces are a structural prerequisite. Torque comes from the lower journal and goes through the 15-tooth drive, 10-tooth pinion and 6 × 6 mm square key to the propeller. The gears share the plane at Z = 103 mm, with their forward faces 2 mm behind the cowl lip. Their center distance is 2.2 × (15 + 10) / 2 = 27.5 mm. Both gears use a 20° pressure angle and shortened addenda. The drive makes two turns per cycle and the pinion and propeller each make three turns in the opposite direction. Every driver applies a relative rotation around its bearing, with identity at phase zero.

## Evidence and scope

- Round 1 recorded the structural skeleton, interlocking lap cuts, involute gears, collision phases and contact graph.
- Round 2 added cooling fins, cloud scrolls, trusses, surface marks, an offline atlas and registered reference overlays. Front and side review identified the need for lateral axle bracing, side bracing across the wing bays and a dorsal lattice.
- Round 3 added those braces and a slotted lower perimeter, adjusted the rudder and cockpit, and recessed the gear train. The eight Cycles and eight WebGL views include both sides, the rear and the wing joint. The reference poses differ from the assembled model at the propeller angle and cloud outline.
- The falsifier uses the serialized loops. It caches invariant CSG pairs, tests continuously swept insertion volumes including companions, and checks plinth connectivity at 0.12 mm. The gear check holds the pinion fixed for a one-degree input perturbation at 361 flank positions. Removing a gear or the propeller breaks the mechanical graph. A separate runtime check removes each of the four installed slots.
- Minimum structural web is the first topology change under inward offset, capped at stock thickness. The atlas stores visibility in red, distance-based unburnt fraction in green and zero in blue. Every back tile is followed by a two-pixel gutter and a front tile.

No physical specimen has been cut. Fit, journal wear, retention by friction, glue strength, material variation and laser kerf remain untested.
