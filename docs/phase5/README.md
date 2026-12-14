# Phase 5 playtest

[Watch the drive](drive.mp4) · [Controls](../../README.md#phase-5-playtest) · [Gameplay verification](../../scripts/gameplay-browser-check.js)

The clip follows Maya on foot to the coupe, into the central seat, across Meridian Junction and back onto the road on foot. It uses 149 Chromium WebGL canvas frames at 768 × 432, sampled once per five 60 Hz simulation ticks and encoded at 12 fps. The DOM overlays appear in the screenshots. The clip shows simulation time and cannot establish real-time device performance.

![Maya on Basin Boulevard beside the coupe](spawn.jpg)

| On foot | In the coupe |
| --- | --- |
| [Walking](walk.jpg) · [Running](run.jpg) | [Door and seated transition](entering.jpg) |
| [Jump](jump.jpg) · [Landing](land.jpg) | [Front steering in reverse](steering.jpg) |
| [Interaction prompt](beside.jpg) | [City chase view](city.jpg) · [Alder Vale](alder.jpg) |
| [Stepping out](exiting.jpg) · [Back on foot](exit.jpg) | [South Pass Highway](highway.jpg) |

![Driving through the South Pass forests](highway.jpg)

## Implementation notes

- Innerscene’s [CC0 Maya](../../public/assets/player/CREDITS.txt) retains four recorded performances. Takeoff, airborne movement and landing are newly timed sections of the existing run and sit/stand tracks. Ankle targets follow the calf bones during the jump and the seated correction.
- The [CC BY 4.0 Car Concept](../../public/assets/vehicles/CREDITS.txt) keeps the source doors, wheel pivots, cabin and wheel parts. Each front wheel steers by a different angle. The rotors and tyres roll from signed travel while the calipers remain fixed relative to the steering arms.
- Both controllers simulate at 60 Hz with a bounded catch-up and render interpolation. The car uses a bicycle steering model with speed-sensitive lock, grip limits, drag, grade forces, body damping and four ground samples. The collision system uses a vertical player capsule and overlapping vehicle probes. Contact stops the car at the last clear pose. It does not simulate damage or rollover.
- The player and car query the resident road and terrain surfaces. Buildings use oriented footprints. Nearby solid yard props, road posts and tree trunks use collision proxies. Ocean swimming and driving underwater are outside this phase.
- Both actors share a small contact shadow texture. Only the car uses a local reflection map. Switching modes retains the same loaded models. The main world and forest populations are unchanged.
- For offline GLB reimports, install the locked tool versions from [the import toolchain](../../scripts/trees/package.json) in the gameplay scripts directory. Run either import script with the original source GLB and a destination path. Runtime builds use the checked-in GLBs and require no import tools.
