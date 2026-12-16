# Driving stability review

Start at Meridian Junction with the camera behind the original coupe. Hold **W** to accelerate. Press **S** to brake. Holding it for another quarter of a second at rest requests reverse. **A/D** steer, **Space** applies the handbrake, **C** changes view and **R** recovers. **G** enters inspection and **V** returns to the car.

[Driving footage](driving.mp4) · [Production spawn](production.jpg) · [South Pass Highway](highway.jpg) · [Measurements](timings.csv)

The ten-second clip pairs five seconds of city acceleration, steering and braking with five seconds of highway driving across a chunk boundary. These are actual Three.js canvas frames sampled at 20 fps of simulation time. Playback shows motion continuity and does not measure real-time rendering throughput.

Both 100-frame sequences passed the motion checks. Wheel rotation advanced with travel, and the maximum difference between speed-predicted and measured displacement was 4.2 mm per sampled interval in the city and 1.2 mm on the pass. The highway run holds W without steering, so the car approaches the centre line as the road bends. The streaming boundary is at frame 80 of that sequence.

## What caused interruptions

- The old camera eased toward a moving position in world coordinates. That added a speed- and frame-dependent distance behind the car. In the second half of a two-second acceleration run starting at 30 m/s, horizontal offset ranged from 6.22 to 6.27 m at 30 Hz and 6.58 to 6.65 m at 144 Hz. The new camera translates with the interpolated car, then damps heading, grade and zoom. An obstruction shortens the arm immediately, with a gradual return. The unobstructed default arm measures 5.25 m from the raised anchor.
- The simulation already used a 60 Hz step. The shadow sampled current wheel contacts while the chassis displayed an earlier interpolated pose. Chassis, wheel travel, suspension contacts, shadow and camera now use the same displayed state. A stall can consume six ticks at most. Hidden tabs do not accumulate wall time.
- A failed collision step discarded up to 21 cm of approach, allowing repeated relaunches on held throttle. Bisection now reaches the last safe contact. Only accepted movement turns the wheels. Finer prop bins reduce repeated checks along the car perimeter.
- Brake dive used to affect gravity and a held brake could engage reverse one tick after stopping. The car now uses measured road grade, ramps pedal pressure and pauses before a direction change. Suspension damping accounts for the speed up or down the road. At the South Pass crest near z = 1024 m, the largest single-tick pitch change fell from 0.01041 to 0.008 radians.
- Existing roadside cells are prepared individually before crossings and stay outside the active scene until needed. The car checks a 7 m margin for missing nearby terrain, road surfaces, posts and forest records. If data is exceptionally late, motion pauses while streaming continues. Location, population, forest quality and the vehicle GLB remain unchanged.

## Matched Chromium runs

The baseline was 51cc3b4. The comparison was 659e5a4, before the final angular rate limit at the crest. Both used Chromium with ANGLE SwiftShader, medium quality and a 640 × 360 drawing buffer. The starting points were the same lane near Meridian Junction and the same forested section of South Pass. Each run used ten simulated seconds of throttle, with 600 physics steps and 25 sampled WebGL frames per route after warm-up. Travel changed from 208.39 to 208.46 m in town and 200.89 to 200.84 m on the highway. Neither run recorded an unintended impact.

### Rendered frame times

Each sampled frame includes a one-pixel WebGL readback to wait for software rasterization. The FPS column is 1,000 divided by the median frame time in milliseconds. These numbers describe fenced samples on this host. They cannot predict physical GPU performance or demonstrate 60 FPS. Nearest-rank p99 is the maximum with only 25 samples. The worst city frame increased by 17.6 ms despite lower median and p95 times.

| Route | Revision | FPS | Median ms | p95 ms | p99 ms | Worst ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Basin Boulevard | Before | 1.21 | 827.0 | 937.4 | 938.8 | 938.8 |
| Basin Boulevard | After | 1.35 | 742.1 | 895.9 | 956.4 | 956.4 |
| South Pass | Before | 0.89 | 1129.0 | 1386.1 | 1584.8 | 1584.8 |
| South Pass | After | 0.96 | 1045.4 | 1360.3 | 1388.3 | 1388.3 |

### Main thread costs

All times below are in ms. Physics includes collision work. The first four rows are medians of 24-tick averages. The other rows measure a sampled frame. Submission is CPU time inside the renderer. Streaming covers the terrain, road, forest and place updates, excluding background worker time and separate async callbacks. Costs overlap.

| Measurement | City before | City after | Pass before | Pass after |
| --- | ---: | ---: | ---: | ---: |
| Physics | 0.346 | 0.183 | 0.150 | 0.100 |
| Collision | 0.342 | 0.175 | 0.146 | 0.096 |
| Camera | 0.225 | 0.179 | 0.104 | 0.104 |
| Wheel and chassis transforms | 0.004 | 0.004 | 0.004 | 0.004 |
| Median render submission | 6.7 | 5.5 | 6.7 | 5.2 |
| Median streaming | 0.5 | 0.5 | 1.2 | 1.3 |
| Streaming on the tile crossing | 9.0 | 6.8 | 10.0 | 6.9 |
| Total CPU frame median | 8.0 | 6.7 | 8.4 | 7.0 |
| Total CPU frame p95 | 22.8 | 15.3 | 18.8 | 13.5 |
| Total CPU frame maximum | 33.9 | 26.8 | 20.6 | 14.4 |

The [CSV](timings.csv) includes per-frame draw calls, triangles, speed in m/s and distance in metres. The gap column is camera distance from the chassis origin, which is below the camera anchor. A closer follow distance can change visibility and draw counts. One run per route cannot isolate all sources of frame variation.

## Reproduce

- Run `npm test` and `npm run build`. The route tests simulate 752 m on Basin Boulevard and 1,284 m on South Pass using the encoded road tiles, grade changes, intersections and post collisions. They steer through the fixed simulation without repositioning the car. There is no separate bridge road class in the current layout.
- Run `npm run test:gameplay` with Chromium installed. The shipping build checks direct startup and acceleration. The instrumented run checks steering, coasting, forward braking, reverse, wheel rotation, handbrake, reset, a building impact, atlas travel via Alder Vale, the forested highway, inspection and return. It advances the real simulation between rendered checks. The highway crossing reached 31.92 m/s with no unexpected impacts or missing data.
- Run `node scripts/drive-trace.js` for the two current driving traces. Set `CHROME_PATH` for an alternate Chromium executable and `AIRP_SOFTWARE_GL=1` for SwiftShader. Set `TRACE_DIR` to change the output directory. The earlier build needed its vehicle entry sequence before the matched routes began.
- Use `VIDEO=1` to save 100 canvas frames per route at 20 samples per simulated second. Set `ROUTE=city` or `ROUTE=pass` to isolate one route. Video mode tests motion separately from timing. It omits the DOM instruments.
