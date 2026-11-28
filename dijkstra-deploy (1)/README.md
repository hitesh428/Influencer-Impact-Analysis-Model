# Smart Route Visualizer & Pathfinding Simulator

Pure HTML5 / CSS3 / ES6 single-page app. No libraries, no build step: open `index.html` in a browser.

## Status: COMPLETE (all requested features implemented, new Stitch UI integrated)

| Area | Status |
|---|---|
| Dark UI, header controls, side metrics panel | Done |
| Responsive full-screen canvas (HiDPI aware) | Done |
| `Graph` class (nodes Map + adjList Map) | Done |
| Click = add node (A, B, C...), drag node-to-node = edge + weight prompt | Done |
| Select Source (blue) / Select Target (red) | Done |
| Dijkstra with custom Min-Heap | Done |
| BFS and DFS | Done |
| Async step animation (yellow pulse, cyan visited, neon-green path) | Done |
| Metrics: source/target, distance, visited count, execution ms | Done |
| Load Sample City Map (8 nodes), Random Preset Graph, Clear Graph | Done |

## How to use
1. Open `index.html`. Click **Load Sample City Map** for an instant demo.
2. Click **Select Source**, then a node. Click **Select Target**, then a node.
3. Choose an algorithm and speed, then **Run Pathfinding**.
4. To build your own graph: click empty canvas to add nodes; drag from one node to another to add an edge (enter its weight).

## How it works
- `Graph` stores undirected weighted edges in an adjacency list.
- Each algorithm runs first as a pure computation (timed with `performance.now()`) and returns the visit order plus predecessor map. The animation then replays that order with `async/await` + `setTimeout`, so the reported time excludes animation delay.
- Note: BFS/DFS ignore weights when searching; the path they find is still summed by weight, which is what makes the comparison with Dijkstra interesting.

## Ideas for extension
Directed edges, A* search, node dragging/deleting, editable edge weights, save/load graph as JSON.

## UI integration (Stitch design)
The layout, colours and components from the Stitch export (`stitch_smart_route_visualizer.zip`) were ported into `style.css` and `index.html` without Tailwind or icon libraries, so the project stays three plain files and works offline (Google Fonts are optional; system fonts are the fallback).
- Header: brand, status ribbon (algorithm, node/edge count, Ready/Running/Complete), Graph Presets menu, Project Guide modal.
- Sidebar: algorithm card with description and optimality tag, canvas tool card, speed card, Run / Instant Solution / Clear Path / Clear Graph, legend.
- Workspace: four metric cards, gridded canvas frame with an empty-state "Load Sample City Map" button, console bar with complexity.
- Grid-only features of the Stitch mock (walls, weight tiles, mazes, A*, diagonal movement, zoom) were not copied, because this project is a node-and-edge graph. Source and target stay blue and red as in the original spec.

## Real map mode (Leaflet + OpenStreetMap data)
Use the **Abstract Graph / Real Map** switch in the header.
- Real Map mode shows a dark-styled map (standard OpenStreetMap tiles darkened with a CSS filter; CARTO tiles now require an API key, so they are not used). The same canvas, algorithms, animation and metrics are drawn on top, and pins stay locked to their latitude/longitude when you pan or zoom.
- It auto-loads a sample network of 7 places in Dehradun (coordinates approximate). Click the map to drop pins, drag from pin to pin to link them, and use Select Source / Select Target as usual. Drag empty map to pan, scroll to zoom.
- Edge weights are real distances in km: the straight-line distance appears first, then it is replaced by the real driving distance and road shape from the public OSRM routing server as each response arrives (one request at a time). If you are offline or the server is busy, straight-line km is kept.
- Needs internet for the Leaflet library, map tiles and OSRM. Without it, the Real Map button shows a warning and the abstract mode keeps working.
- Tested here with a mocked map library and mocked routing responses (no internet in my sandbox). Please open it once online to check the real tiles and roads before presenting.

The app now **opens in Real Map mode by default**. If the map library cannot load (offline), it stays in Abstract Graph mode.

## City selector (India)
In Real Map mode a **City (India)** card appears at the top of the sidebar.
- Dropdown: Dehradun, Delhi, Mumbai, Bengaluru, Kolkata, Chennai, Hyderabad, Pune, Jaipur, Ahmedabad, Varanasi, Lucknow. Each loads 6-7 well-known places (approximate coordinates), links every place to its nearest neighbours so there are alternative routes, and picks the farthest place from A as the target.
- Search box: type any Indian city or place and press Enter/Go. The map jumps there (OpenStreetMap Nominatim) and you drop your own pins.
- To add a city, add one line to the `CITIES` object in `script.js`.

## Leaflet (bundled in `lib/`)
This project ships Leaflet 2.0.0-beta.5 in `lib/`. `index.html` loads `lib/leaflet.css` and the global build `lib/leaflet-global.js` (not `lib/leaflet.js`, which is an ES module). If those files are missing it falls back to Leaflet 1.9.4 from the CDN. `script.js` uses `new L.Map`, `new L.TileLayer` and `new L.Point`, which work on both versions, and listens to `pointerdown` as well as `mousedown` because Leaflet 2 uses Pointer Events.
The `lib/` folder is already trimmed to the files the page needs (`leaflet-global.js`, `leaflet.css`, `LICENSE`).

## Multi-city (intercity) network
The City dropdown now starts with **India: Intercity Network**: 17 major cities (Delhi, Dehradun, Chandigarh, Jaipur, Agra, Lucknow, Varanasi, Patna, Kolkata, Ahmedabad, Mumbai, Pune, Bhopal, Nagpur, Hyderabad, Bengaluru, Chennai) joined by 25 highway links. Default route: Delhi (A) to Chennai (Q). Road distances load from OSRM one by one (about 10 seconds); long distances are shown in whole km. Four more city presets were added (Chandigarh, Amritsar, Kochi, Indore). Edit `CITIES` in `script.js` to change cities or links.

## Traffic-aware routing (Real Map mode)
The **Route Cost** card (sidebar, Real Map only) lets you choose what Dijkstra/BFS/DFS minimise: shortest distance (km), fastest time with no traffic (min), or fastest time with traffic (min). Traffic is the default.
- Distance and free-flow time come from real OSRM routes. Free map services have no live traffic, so the congestion level of each road is **simulated** (light / moderate / heavy, shown as green / amber / red). **New Traffic Pattern** re-rolls it. With traffic on, the fastest route can differ from the shortest one, which is a good demo point.
- The console shows km, free-flow minutes and minutes with traffic for the final route. For true live traffic you would need a paid API (Google Maps, TomTom, HERE or Mapbox).

## Fixes applied to the uploaded project
- `index.html` and `style.css` were older than `script.js` (no Route Cost card, no cost label), which made `script.js` crash on load. All three files now match.
- Leaflet paths now point to `lib/leaflet.css` and `lib/leaflet-global.js`.
- Code updated for Leaflet 2 (no lowercase factory functions, pointer events). Tested with the bundled Leaflet 2.0.0-beta.5: pins, edge dragging, map click and panning all work.
