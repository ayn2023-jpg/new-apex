# Grand Touring: 1:1 (GT 1:1)

A real-scale 1:1 open-world 3D driving, flight, and boating simulator by **Narayan Yadav and contributors**.

Explore a live-streaming **United States** open world with stitched real-world elevation, detailed road networks, moving ocean and harbor water, climate-aware foliage, and city skylines — or jump directly into five-borough **New York City** and surveyed **Japan** regions with unobstructed vehicle cockpits, Pacejka driving dynamics, and intelligent traffic.

[Quick Start](#quick-start) · [Highlights](#highlights) · [Map Atlas](#map-atlas) · [Controls](#controls) · [Project Structure](#project-structure) · [Desktop Downloads](#desktop-downloads)

---

## Highlights

- **Live 1:1 United States Open World**: Streams elevation, aerial imagery, vector roads with multi-lane dashed markings, double-yellow centerlines, crosswalks, curbs, sidewalks, street furniture, moving water bodies, and extended-distance 3D city skylines across iconic US destinations (Midtown, San Francisco Bay, Miami Beach, Las Vegas Strip, Chicago, Seattle, Grand Canyon, JFK, LaGuardia, LAX, Anchorage, Honolulu) and anywhere else via the interactive Live Atlas (**M**).
- **Pacejka Tire Physics & Ackermann Steering**: Progressive lateral tire forces, load-sensitive grip, speed-sensitive steering with pneumatic-trail self-aligning recovery, damped wheel suspension, and true inner/outer Ackermann front-wheel turning.
- **Intelligent Traffic Fleet**: Clearcoat-painted NPC vehicles with smooth IDM car-following, passing around stopped vehicles, intersection anti-deadlock, dynamic high-mount brake lights, and smoothly interpolated front-wheel turning.
- **Unobstructed Cockpits & Living Water**: Clean, wide forward cockpit sightlines paired with moving multi-swell ocean/river water with directional currents, depth scattering, shoreline surf, and sun glints from both street level and aerial views.
- **Optional 10x Photoreal Renderer**: Press **F10**, toggle **Settings → Display → 10x Photoreal**, or run `/gfx 10x` for enhanced sky, reflections, wet-road shading, and exposure adaptation.

---

## Quick Start

Requires **Node.js 22+** and a modern browser with WebGL 2.

```bash
npm start
```

Open `http://localhost:3000` in your browser.

### Scripts

| Command | Description |
|---|---|
| `npm start` / `npm run dev` | Start the local game server on port `3000` |
| `npm run build` | Validate JavaScript syntax across `dist/` and `tools/` |
| `npm test` | Run pure physics & world-logic unit tests (`node --test`) |

---

## Map Atlas

| Region | Coverage | Highlights |
|---|---|---|
| **United States (Live 1:1)** | Coast-to-coast streaming USA | Stitched elevation, multi-lane roads, crosswalks, sidewalks, climate-aware trees, moving water, and Live Atlas (**M**). |
| **New York City** | Manhattan, Brooklyn, Queens, Bronx, Staten Island | Five-borough street grid, architectural surveys, bridges, elevated rail, animated harbor waterways, JFK & LaGuardia airports. |
| **Japan** | Sapporo, Muroran, Sarabetsu, Mutsu, Ajigasawa, Morioka, Miyako | Bundled offline urban, coastal, and rural surveys. |

---

## Controls

| Action | Key |
|---|---|
| Accelerate / Brake / Steer | `W` `S` `A` `D` or Arrow keys |
| Handbrake / Parking brake | `Space` / `P` |
| Cycle camera (Chase · Cockpit · Hood) | `C` (Right-drag to orbit, `Home` to recenter) |
| Open Live Atlas / City Map | `M` |
| Adaptive Cruise / Route Autopilot | Tap `N` / Hold `N` (3s with waypoint) |
| Center Console (Media · GPS · Vehicle · Audio) | `Y` |
| Headlights / High beams / Turn signals | `H` / `L` / `Z` `X` `K` |
| Board Aircraft / Autoland | `G` / `I` |
| Boat Garage / Refuel | `T` / `F` |
| Reset Vehicle / Session Menu | `R` / `Esc` |
| Toggle 10x Photoreal | `F10` |

Full gamepad support is included across menus, driving, flight, and boating. See [`docs/platforms.md`](docs/platforms.md) for controller and console details.

---

## Project Structure

```text
grand-touring-1-1/
├── dist/                   # Playable web build, shaders, world streamers, vehicles, and assets
│   ├── worldStreamer.js    # Live US tile streaming, stitched DEM terrain, and US destinations
│   ├── world-elevation.js  # Pure elevation decoding, road grade smoothing, and semantic grids
│   ├── world-vector.js     # Multi-lane vector roads, crosswalks, curbs, sidewalks & 3D buildings
│   ├── proximityRealism.js # Animated water, climate-aware foliage, street furniture & building shaders
│   ├── vehicle-dynamics.js # Pure Pacejka tire math, steering feel, IDM car-following & wheel angles
│   ├── physics.js          # Core vehicle dynamics, weight transfer, and transmission simulation
│   ├── wheel-contact.js    # Ackermann steering geometry and damped wheel contact rig
│   ├── manhattan.js        # Five-borough New York City map and animated harbor waterways
│   ├── cars.js             # Vehicle models, clearcoat paint, and cockpit camera framing
│   ├── vehicle-cockpits.js # Interactive cockpit interiors, steering wheel, and gauges
│   ├── traffic.js          # Smart NPC traffic AI, clearcoat fleet, and Ackermann front wheels
│   └── sim.js              # Core 3D rendering loop, cameras, weather, and session manager
├── desktop/                # Electron desktop wrapper and installer config
├── tools/                  # Local dev server, build validator, unit tests, and asset pipelines
└── docs/                   # Platform compatibility and controller guide
```

---

## Desktop Downloads

Prebuilt installers and release checksums are published on GitHub Releases:

- **Windows x64**: Windows installer
- **macOS (Apple Silicon & Intel)**: `.app` ZIP archives
- **Linux x64**: `.deb` and `AppImage`

---

## License & Attribution

**Copyright © 2026 Narayan Yadav and contributors.**

Source code is licensed under the [Apache License 2.0](LICENSE). Third-party datasets, models, and imagery retain their respective licenses; see [`NOTICE`](NOTICE) and [`dist/assets/credits.txt`](dist/assets/credits.txt).
