# Apex Motorworld

An open-world 3D driving, flight, and boating simulator by **Narayan Yadav and contributors**.

Explore a live-streaming **United States** open world with stitched real-world elevation, coastlines, highways, and city skylines, or jump directly into five-borough **New York City** with realistic water, weather, detailed vehicle interiors, and dynamic traffic.

[Quick Start](#quick-start) · [Highlights](#highlights) · [Map Atlas](#map-atlas) · [Controls](#controls) · [Project Structure](#project-structure) · [Desktop Downloads](#desktop-downloads)

---

## Highlights

- **Live United States Open World**: Streams elevation, aerial imagery, vector roads, water bodies, and 3D buildings across iconic US destinations (Midtown, San Francisco Bay, Miami Beach, Las Vegas Strip, Chicago, Seattle, Grand Canyon, JFK, LaGuardia, LAX, Anchorage, Honolulu) and anywhere else via the interactive Live Atlas (**M**).
- **Smooth Elevation & Clean Collisions**: Bilinear Terrarium DEM sampling with cross-chunk edge stitching removes jagged terrain cliffs, while independent semantic layers prevent phantom invisible barriers on roads, bridges, and shorelines.
- **Realistic Water & Atmosphere**: Multi-octave Fresnel water reflections, Beer-Lambert depth absorption, dual-lobe solar specular glints, smooth shoreline foam, and dynamic Rayleigh/Mie sky scattering across daylight, golden hour, and night.
- **Architectural Detail**: Multi-tier skyscraper setbacks, rooftop spires, water towers, HVAC penthouses, gabled/hipped residential roofs, retail awnings, and deep parallax interior windows.
- **Detailed Vehicle Interiors & Traffic**: Interactive cockpits with shift paddles, steering column stalks, sculpted dash binnacles, ambient trim, live mirrors, and grounded NPC traffic that adapts cleanly as chunks stream.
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
| `npm test` | Run pure world-logic unit tests (`node --test`) |

---

## Map Atlas

| Region | Coverage | Highlights |
|---|---|---|
| **United States (Live)** | Coast-to-coast streaming USA | Live elevation, highways, coastlines, marinas, iconic US starting cities, and interactive Live Atlas (**M**). |
| **New York City** | Manhattan, Brooklyn, Queens, Bronx, Staten Island | Detailed 5-borough street grid, building surveys, bridges, elevated rail, harbor waterways, JFK & LaGuardia airports. |
| **Japan Regions** | Sapporo, Muroran, Sarabetsu, Mutsu, Ajigasawa, Morioka, Miyako | Bundled offline urban, coastal, and rural surveys. |
| **Circuits** | Alpine Pass, Redline Canyon, Midnight Coast | Closed courses for Free Drive and Time Trials. |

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
apex-motorworld/
├── dist/                   # Playable web build, shaders, world streamers, vehicles, and assets
│   ├── worldStreamer.js    # Live US tile streaming, stitched DEM terrain, and US destinations
│   ├── world-elevation.js  # Pure elevation decoding, semantic grid composition, and road graphs
│   ├── world-vector.js     # Vector road geometry, smoothed elevations, and 3D building generation
│   ├── proximityRealism.js # Physically-inspired water, building, and road shaders
│   ├── manhattan.js        # Five-borough New York City map and harbor waterways
│   ├── cars.js             # Vehicle models, clearcoat paint, and cabin trim
│   ├── vehicle-cockpits.js # Interactive cockpit interiors, steering wheel, and gauges
│   ├── traffic.js          # Grounded NPC traffic, shadows, and pursuit logic
│   └── sim.js              # Core 3D rendering loop, cameras, weather, and session manager
├── desktop/                # Electron desktop wrapper and installer config
├── tools/                  # Local dev server, build validator, unit tests, and asset pipelines
└── docs/                   # Platform compatibility and controller guide
```

---

## Desktop Downloads

Prebuilt installers and release checksums are published on [GitHub Releases](https://github.com/ayn2023-jpg/apex-motorworld/releases/latest):

- **Windows x64**: `ApexMotorworld-Setup.exe`
- **macOS (Apple Silicon & Intel)**: `.app` ZIP archives
- **Linux x64**: `.deb` and `AppImage`

---

## License & Attribution

**Copyright © 2026 Narayan Yadav and contributors.**

Source code is licensed under the [Apache License 2.0](LICENSE). Third-party datasets, models, and imagery retain their respective licenses; see [`NOTICE`](NOTICE) and [`dist/assets/credits.txt`](dist/assets/credits.txt).
