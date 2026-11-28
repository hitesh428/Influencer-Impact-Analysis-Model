"use strict";
/* =========================================================
   Smart Route Visualizer & Pathfinding Simulator
   ========================================================= */

/* ---------- Data structures ---------- */

/** Undirected weighted graph stored as an adjacency list. */
class Graph {
  constructor() { this.nodes = new Map(); this.adjList = new Map(); }
  addNode(id, x, y) { this.nodes.set(id, { id, x, y }); this.adjList.set(id, []); }
  hasEdge(a, b) { return this.adjList.get(a).some(e => e.to === b); }
  addEdge(a, b, w) {
    if (a === b || this.hasEdge(a, b)) return false;
    this.adjList.get(a).push({ to: b, w });
    this.adjList.get(b).push({ to: a, w });
    if (this.onAdd) this.onAdd(a, b, w);                 // hook: lets the map layer attach traffic data
    return true;
  }
  setWeight(a, b, w) { for (const [x, y] of [[a, b], [b, a]]) this.adjList.get(x).find(e => e.to === y).w = w; }
  weight(a, b) { return this.adjList.get(a).find(e => e.to === b).w; }
  edges() { // unique edge list
    const out = [];
    for (const [a, list] of this.adjList)
      for (const { to, w } of list) if (a < to) out.push({ a, b: to, w });
    return out;
  }
  clear() { this.nodes.clear(); this.adjList.clear(); }
}

/** Binary min-heap priority queue keyed on `d`. */
class MinHeap {
  constructor() { this.h = []; }
  get size() { return this.h.length; }
  push(item) {
    const h = this.h; h.push(item);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p].d <= h[i].d) break;
      [h[p], h[i]] = [h[i], h[p]]; i = p;
    }
  }
  pop() {
    const h = this.h, top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last; let i = 0;
      for (;;) {
        let l = 2 * i + 1, r = l + 1, m = i;
        if (l < h.length && h[l].d < h[m].d) m = l;
        if (r < h.length && h[r].d < h[m].d) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]]; i = m;
      }
    }
    return top;
  }
}

/* ---------- Algorithms (pure; return visit order + predecessors) ---------- */

function dijkstra(g, src, dst) {
  const dist = new Map([...g.nodes.keys()].map(k => [k, Infinity]));
  const prev = new Map(), order = [], done = new Set(), pq = new MinHeap();
  dist.set(src, 0); pq.push({ id: src, d: 0 });
  while (pq.size) {
    const { id, d } = pq.pop();
    if (done.has(id)) continue;           // stale heap entry
    done.add(id); order.push(id);
    if (id === dst) break;
    for (const { to, w } of g.adjList.get(id)) {
      if (d + w < dist.get(to)) { dist.set(to, d + w); prev.set(to, id); pq.push({ id: to, d: d + w }); }
    }
  }
  return { order, prev };
}

function bfs(g, src, dst) {
  const seen = new Set([src]), prev = new Map(), order = [], q = [src];
  for (let i = 0; i < q.length; i++) {
    const id = q[i]; order.push(id);
    if (id === dst) break;
    for (const { to } of g.adjList.get(id))
      if (!seen.has(to)) { seen.add(to); prev.set(to, id); q.push(to); }
  }
  return { order, prev };
}

function dfs(g, src, dst) {
  const seen = new Set(), prev = new Map(), order = [], stack = [[src, null]];
  while (stack.length) {
    const [id, from] = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id); order.push(id);
    if (from !== null) prev.set(id, from);
    if (id === dst) break;
    for (const { to } of [...g.adjList.get(id)].reverse())
      if (!seen.has(to)) stack.push([to, id]);
  }
  return { order, prev };
}
const ALGOS = { dijkstra, bfs, dfs };

/* ---------- App state ---------- */

const graph = new Graph();
graph.onAdd = (a, b, w) => { if (mapMode) createMeta(a, b, w); };
const canvas = document.getElementById("canvas"), ctx = canvas.getContext("2d");
const $ = id => document.getElementById(id);
const R = 20;                                   // node radius
let mode = null, source = null, target = null;  // mode: 'source' | 'target' | null
let running = false, runToken = 0, nodeCounter = 0;
let nodeState = new Map();                      // id -> 'visiting' | 'visited'
let pathNodes = new Set(), pathEdges = new Set();
let dragFrom = null, mouse = { x: 0, y: 0 };
let map = null, mapMode = false, gen = 0, downOnNode = false;   // real-map state
let routeBy = "traffic";                                         // "km" | "time" | "traffic"
const edgeMeta = new Map();                                      // edgeKey -> { km, min (free-flow), f (traffic factor) }
const roadGeo = new Map(), roadQueue = [];                      // edgeKey -> [[lat,lng],...] road geometry
let roadBusy = false;
const edgeKey = (a, b) => (a < b ? a + "|" + b : b + "|" + a);
const SPEEDS = [{ n: "Fast", ms: 60 }, { n: "Medium", ms: 250 }, { n: "Slow", ms: 650 }];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** A, B, ... Z, A1, B1, ... */
function nextLabel() {
  const i = nodeCounter++, l = String.fromCharCode(65 + (i % 26)), n = Math.floor(i / 26);
  return n ? l + n : l;
}

/* ---------- Canvas sizing & rendering ---------- */

function resize() {
  const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (map) map.invalidateSize();
}
window.addEventListener("resize", resize);

function draw(t) {
  if (mapMode && map) for (const n of graph.nodes.values()) { const q = map.latLngToContainerPoint([n.lat, n.lng]); n.x = q.x; n.y = q.y; }
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  let edgeCount = 0; for (const l of graph.adjList.values()) edgeCount += l.length; edgeCount /= 2;
  const label = `${graph.nodes.size} nodes · ${edgeCount} edges`;
  if ($("badgeGraph").textContent !== label) $("badgeGraph").textContent = label;
  $("emptyState").classList.toggle("hidden", graph.nodes.size > 0);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";

  // Edges
  for (const { a, b, w: wt } of graph.edges()) {
    const A = graph.nodes.get(a), B = graph.nodes.get(b), onPath = pathEdges.has(edgeKey(a, b));
    ctx.save();
    ctx.lineWidth = onPath ? 5 : (mapMode ? 3 : 2);
    let col = mapMode ? "rgba(148,163,184,.9)" : "#475569";
    if (mapMode && routeBy === "traffic") {                  // congestion colours: green / amber / red
      const m = edgeMeta.get(edgeKey(a, b));
      if (m) col = m.f < 1.3 ? "#22c55e" : m.f < 1.8 ? "#fbbf24" : "#f43f5e";
    }
    ctx.strokeStyle = onPath ? "#39ff14" : col;
    if (onPath) { ctx.shadowColor = "#39ff14"; ctx.shadowBlur = 16; }
    ctx.beginPath();
    const geo = mapMode && roadGeo.get(edgeKey(a, b));       // real road shape when available
    if (geo) geo.forEach(([la, ln], i) => { const q = map.latLngToContainerPoint([la, ln]); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    else { ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
    ctx.stroke();
    ctx.restore();
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;   // weight label with backing pill
    ctx.font = "12px system-ui";
    const pw = ctx.measureText(String(wt)).width + 10;       // pill grows with the number (e.g. 1750 km)
    ctx.fillStyle = "#0b1224"; ctx.fillRect(mx - pw / 2, my - 9, pw, 18);
    ctx.fillStyle = onPath ? "#39ff14" : "#cbd5e1";
    ctx.fillText(wt, mx, my);
  }

  // Rubber-band edge while dragging
  if (dragFrom) {
    const A = graph.nodes.get(dragFrom);
    ctx.setLineDash([6, 6]); ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Nodes
  for (const n of graph.nodes.values()) {
    const st = nodeState.get(n.id);
    let fill = "#64748b", glow = null, rad = R;           // slate grey default
    if (st === "visited") fill = "rgba(34,211,238,0.55)"; // semi-transparent cyan
    if (pathNodes.has(n.id)) { fill = "#39ff14"; glow = "#39ff14"; }
    if (st === "visiting") { // bright yellow + pulse
      fill = "#facc15"; glow = "#facc15"; rad = R + 3 * Math.sin(t / 120);
    }
    let ring = null;
    if (n.id === source) ring = "#3b82f6"; else if (n.id === target) ring = "#ef4444";
    if (n.id === source) fill = pathNodes.has(n.id) || st ? fill : "#3b82f6";
    if (n.id === target) fill = pathNodes.has(n.id) || st ? fill : "#ef4444";

    ctx.save();
    if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 20; }
    ctx.beginPath(); ctx.arc(n.x, n.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = "#060b1a"; ctx.fill();                 // opaque base so edges do not show through translucent fills
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = ring ? 4 : 2; ctx.strokeStyle = ring || "#1e293b"; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = pathNodes.has(n.id) || st === "visiting" ? "#05210a" : "#f8fafc";
    ctx.font = "bold 14px system-ui"; ctx.fillText(n.id, n.x, n.y);
    if (n.name) {                                           // place name under the pin (real map)
      ctx.font = "600 11px system-ui"; ctx.lineWidth = 3; ctx.strokeStyle = "#020617"; ctx.fillStyle = "#e2e8f0";
      ctx.strokeText(n.name, n.x, n.y + R + 12); ctx.fillText(n.name, n.x, n.y + R + 12);
    }
  }
  requestAnimationFrame(draw);
}

/* ---------- UI helpers ---------- */

function setHint(t) { $("consoleMsg").textContent = t; }          // console bar message
function setStatus(cls, text) { const b = $("badgeStatus"); b.className = "status " + cls; b.textContent = text; }
function setBusy(b) { $("btnRun").disabled = $("btnInstant").disabled = b; }
function resetVisuals() { nodeState = new Map(); pathNodes = new Set(); pathEdges = new Set(); }
function resetMetrics() {
  $("mDist").textContent = "–"; $("mPath").textContent = "no route yet";
  $("mVisited").textContent = "0"; $("mPct").textContent = "(0%)";
  $("mTime").textContent = "0.000"; $("mHops").textContent = "–";
}
function refreshSelection() { $("mSource").textContent = source ?? "–"; $("mTarget").textContent = target ?? "–"; }
function setMode(m) {
  mode = mode === m ? null : m;
  $("btnSource").classList.toggle("active", mode === "source");
  $("btnTarget").classList.toggle("active", mode === "target");
  setHint(mode ? `Click a node to set the ${mode}.` : "Click empty space to add a node · drag between nodes to add an edge.");
}
/** Any edit to the graph invalidates a previous run. */
function invalidate() { runToken++; running = false; setBusy(false); setStatus("ready", "● Ready"); resetVisuals(); resetMetrics(); }

function nodeAt(x, y) {
  for (const n of graph.nodes.values()) if (Math.hypot(n.x - x, n.y - y) <= R + 4) return n.id;
  return null;
}
function pos(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

/* ---------- Mouse interaction ---------- */

function handleDown(p, hit) {
  if (running) return;
  if (mode && hit) {                                   // pick source / target
    if (mode === "source") source = hit; else target = hit;
    refreshSelection(); invalidate(); setMode(mode); return;
  }
  if (hit) { dragFrom = hit; mouse = p; return; }      // begin edge drag
  if (!mode && !mapMode) { invalidate(); addNodeAt(nextLabel(), p.x, p.y); }   // (map mode adds pins via map click)
}
canvas.addEventListener("mousedown", e => { const p = pos(e); handleDown(p, nodeAt(p.x, p.y)); });
window.addEventListener("mousemove", e => { mouse = pos(e); });
// Map mode: grab mouse presses on a pin before Leaflet starts panning the map
["pointerdown", "mousedown"].forEach(type => document.getElementById("map").addEventListener(type, e => {
  if (!mapMode) return;
  const p = pos(e), hit = nodeAt(p.x, p.y);
  if (!hit) return;
  e.stopPropagation();                                   // keep Leaflet from starting a map pan
  if (!downOnNode) { downOnNode = true; handleDown(p, hit); }   // handle once (both event types fire)
}, true));
window.addEventListener("mouseup", e => {
  setTimeout(() => { downOnNode = false; }, 0);          // lets the map's own click event be ignored first
  if (!dragFrom) return;
  const p = pos(e), hit = nodeAt(p.x, p.y), from = dragFrom;
  dragFrom = null;
  if (hit && hit !== from && !graph.hasEdge(from, hit)) {
        const def = defaultWeight(from, hit);
    let w = def;
    if (!mapMode) {                                      // abstract graph: ask for the distance
      const input = prompt(`Distance for edge ${from} – ${hit}:`, def);
      if (input === null) return;
      w = Math.max(1, Math.round(Number(input)) || def);
    }
    invalidate(); graph.addEdge(from, hit, w);
    if (mapMode) queueRoad(from, hit);                   // fetch real road distance + shape
  }
});

/* ---------- Run + animate ---------- */

async function run(instant = false) {
  if (running) return;
  if (!source || !target) { setHint("⚠ Select both a source and a target node first."); setStatus("fail", "● Select nodes"); return; }
  invalidate(); running = true; setBusy(true); setStatus("running", "● Running");
  const token = runToken, name = $("algo").selectedOptions[0].text;
  const delay = instant ? 0 : SPEEDS[$("speed").value - 1].ms;
  const finish = (cls, text, msg) => { running = false; setBusy(false); setStatus(cls, text); setHint(msg); };
  setHint(`Running ${name} from ${source} to ${target}...`);

  // 1) Execute the algorithm (timed, no animation overhead)
  const t0 = performance.now();
  const { order, prev } = ALGOS[$("algo").value](graph, source, target);
  const elapsed = performance.now() - t0;
  $("mTime").textContent = elapsed.toFixed(3);

  // 2) Replay the visit order step by step (skipped in instant mode)
  for (let i = 0; i < order.length; i++) {
    nodeState.set(order[i], "visiting");
    $("mVisited").textContent = i + 1;
    $("mPct").textContent = `(${Math.round(100 * (i + 1) / graph.nodes.size)}%)`;
    if (delay) {
      await sleep(delay);
      if (token !== runToken) return;                   // graph changed / cleared mid-run
    }
    nodeState.set(order[i], "visited");
  }

  // 3) Reconstruct and highlight the path
  if (!order.includes(target)) {
    $("mDist").textContent = "No path";
    return finish("fail", "● No path", `${name}: no route exists between ${source} and ${target}.`);
  }
  const path = [target];
  while (path[0] !== source) path.unshift(prev.get(path[0]));
  let total = 0;
  for (let i = 0; i < path.length; i++) {
    pathNodes.add(path[i]);
    if (i) { pathEdges.add(edgeKey(path[i - 1], path[i])); total += graph.weight(path[i - 1], path[i]); }
    if (delay) { await sleep(delay / 2); if (token !== runToken) return; }
  }
  $("mDist").textContent = +total.toFixed(1);
  $("mHops").textContent = path.length - 1;
  $("mPath").textContent = path.join(" → ");
  let extra = "";
  if (mapMode) {                                          // real-map summary: distance and both travel times
    let km = 0, mn = 0, tr = 0;
    for (let i = 1; i < path.length; i++) { const m = edgeMeta.get(edgeKey(path[i - 1], path[i])); if (m) { km += m.km; mn += m.min; tr += m.min * m.f; } }
    extra = ` | ${Math.round(km)} km · ${Math.round(mn)} min free-flow · ${Math.round(tr)} min with traffic`;
  }
  finish("done", "● Complete", `${name} finished: ${path.join(" → ")} | cost ${+total.toFixed(1)}${extra} | ${order.length} nodes visited | ${elapsed.toFixed(3)} ms`);
}

/* ---------- Real map helpers (Leaflet + OSRM) ---------- */

/** Great-circle distance in km between two nodes that carry lat/lng. */
/** Distances under 100 km keep one decimal; longer highway distances are rounded to whole km. */
const kmRound = k => (k >= 100 ? Math.round(k) : Math.max(0.1, +k.toFixed(1)));
function haversine(a, b) {
  const rad = Math.PI / 180, dLa = (b.lat - a.lat) * rad, dLn = (b.lng - a.lng) * rad;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** Default edge weight: km on the real map, scaled pixels on the abstract canvas. */
function defaultWeight(a, b) {
  const A = graph.nodes.get(a), B = graph.nodes.get(b);
  return mapMode ? kmRound(haversine(A, B)) : Math.max(1, Math.round(Math.hypot(A.x - B.x, A.y - B.y) / 10));
}
/** Create a node; in map mode also store its geographic position. */
function addNodeAt(id, x, y, latlng) {
  graph.addNode(id, x, y);
  if (mapMode) { const ll = latlng || map.containerPointToLatLng(new L.Point(x, y)); Object.assign(graph.nodes.get(id), { lat: ll.lat, lng: ll.lng }); }
}
/** Upgrade an edge to the real driving distance and road shape (OSRM public demo server, one request at a time). */
function queueRoad(a, b) { roadQueue.push([a, b, gen]); if (!roadBusy) pumpRoads(); }
async function pumpRoads() {
  roadBusy = true;
  while (roadQueue.length) {
    const [a, b, g] = roadQueue.shift();
    const A = graph.nodes.get(a), B = graph.nodes.get(b);
    if (g !== gen || !A || !B || !graph.hasEdge(a, b)) continue;
    try {
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${A.lng},${A.lat};${B.lng},${B.lat}?overview=full&geometries=geojson`);
      const rt = (await r.json()).routes[0];
      if (g === gen && graph.hasEdge(a, b)) {
        const m = edgeMeta.get(edgeKey(a, b));
        if (m) { m.km = rt.distance / 1000; m.min = rt.duration / 60; graph.setWeight(a, b, effW(m)); }
        roadGeo.set(edgeKey(a, b), rt.geometry.coordinates.map(([ln, la]) => [la, ln]));
        if (!running) setHint(`Road distance ${a}–${b}: ${(rt.distance / 1000).toFixed(1)} km`);
      }
    } catch (err) { /* offline or rate-limited: keep the straight-line distance */ }
    await sleep(300);                                    // be polite to the free routing server
  }
  roadBusy = false;
}
/* ---------- Traffic-aware weights (simulated congestion) ---------- */

/** Random congestion multiplier: ~55% light, 30% moderate, 15% heavy. */
function rollTraffic() { const r = Math.random(); return r < .55 ? 1 + Math.random() * .2 : r < .85 ? 1.3 + Math.random() * .4 : 1.8 + Math.random() * .8; }
/** Rough free-flow time (min) until OSRM gives the real one: 30 km/h in town, 60 km/h on highways. */
const estMin = km => (km >= 100 ? km : km * 2);
function createMeta(a, b, km) {
  const m = { km, min: estMin(km), f: rollTraffic() };
  edgeMeta.set(edgeKey(a, b), m); graph.setWeight(a, b, effW(m));
}
/** The weight the algorithms use for an edge, depending on the chosen "route by" mode. */
function effW(m) { return kmRound(routeBy === "km" ? m.km : routeBy === "time" ? m.min : m.min * m.f); }
function applyWeights() {
  for (const [k, m] of edgeMeta) { const [a, b] = k.split("|"); if (graph.adjList.has(a) && graph.hasEdge(a, b)) graph.setWeight(a, b, effW(m)); }
}
function updateCostUnit() {
  const dist = !mapMode || routeBy === "km";
  $("distUnit").textContent = !mapMode ? "units" : dist ? "km" : "min";
  $("costLabel").textContent = dist ? "Total Distance" : "Total Travel Time";
}

function initMap() {
  if (map) return;
  map = new L.Map("map").setView([30.3165, 78.0322], 13);   // `new` works on Leaflet 1.x and 2.x (L.map() was removed in 2.0)
  new L.TileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",     // free OSM tiles, no API key
    { maxZoom: 19, attribution: "&copy; <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a> contributors" }).addTo(map);
  map.on("click", e => {                                 // click empty map = drop a pin
    if (downOnNode || running || mode || nodeAt(e.containerPoint.x, e.containerPoint.y)) return;
    invalidate(); addNodeAt(nextLabel(), e.containerPoint.x, e.containerPoint.y, e.latlng);
  });
}
/** Preset Indian cities: [place name, lat, lng]. Coordinates are approximate. */
const CITIES = {
  // Intercity network: each pin is a city; 3rd item lists the highway links between them
  india: ["India: Intercity Network", [["Delhi",28.6139,77.2090],["Dehradun",30.3165,78.0322],["Chandigarh",30.7333,76.7794],["Jaipur",26.9124,75.7873],["Agra",27.1767,78.0081],
    ["Lucknow",26.8467,80.9462],["Varanasi",25.3176,82.9739],["Patna",25.5941,85.1376],["Kolkata",22.5726,88.3639],["Ahmedabad",23.0225,72.5714],["Mumbai",19.0760,72.8777],
    ["Pune",18.5204,73.8567],["Bhopal",23.2599,77.4126],["Nagpur",21.1458,79.0882],["Hyderabad",17.3850,78.4867],["Bengaluru",12.9716,77.5946],["Chennai",13.0827,80.2707]],
    [["Delhi","Dehradun"],["Delhi","Chandigarh"],["Dehradun","Chandigarh"],["Delhi","Jaipur"],["Delhi","Agra"],["Delhi","Lucknow"],["Agra","Lucknow"],["Agra","Jaipur"],["Agra","Bhopal"],
     ["Lucknow","Varanasi"],["Varanasi","Patna"],["Patna","Kolkata"],["Varanasi","Nagpur"],["Jaipur","Ahmedabad"],["Ahmedabad","Mumbai"],["Ahmedabad","Bhopal"],["Mumbai","Pune"],
     ["Pune","Hyderabad"],["Pune","Bengaluru"],["Bhopal","Nagpur"],["Nagpur","Hyderabad"],["Nagpur","Kolkata"],["Hyderabad","Bengaluru"],["Hyderabad","Chennai"],["Bengaluru","Chennai"]]],
  dehradun: ["Dehradun", [["Railway Station",30.3156,78.0322],["Clock Tower",30.3244,78.0420],["ISBT",30.2893,77.9964],["Forest Research Inst.",30.3418,77.9978],["Tapkeshwar Temple",30.3363,78.0041],["Robber's Cave",30.3957,78.0653],["Sahastradhara",30.3767,78.1343]]],
  delhi: ["Delhi", [["India Gate",28.6129,77.2295],["Red Fort",28.6562,77.2410],["Connaught Place",28.6315,77.2167],["Qutub Minar",28.5245,77.1855],["Lotus Temple",28.5535,77.2588],["New Delhi Station",28.6430,77.2197],["IGI Airport",28.5562,77.1000]]],
  mumbai: ["Mumbai", [["Gateway of India",18.9220,72.8347],["CSMT Station",18.9398,72.8355],["Marine Drive",18.9430,72.8230],["Siddhivinayak",19.0170,72.8302],["Bandra Station",19.0544,72.8402],["Juhu Beach",19.0988,72.8267],["Mumbai Airport",19.0896,72.8656]]],
  bengaluru: ["Bengaluru", [["Vidhana Soudha",12.9796,77.5906],["Lalbagh",12.9507,77.5848],["MG Road",12.9756,77.6063],["Majestic (KSR)",12.9783,77.5694],["Whitefield",12.9698,77.7500],["Electronic City",12.8456,77.6603],["Kempegowda Airport",13.1986,77.7066]]],
  kolkata: ["Kolkata", [["Howrah Station",22.5839,88.3428],["Victoria Memorial",22.5448,88.3426],["Park Street",22.5529,88.3520],["New Market",22.5603,88.3515],["Salt Lake Stadium",22.5697,88.4095],["Dakshineswar",22.6550,88.3573],["Kolkata Airport",22.6547,88.4467]]],
  chennai: ["Chennai", [["Marina Beach",13.0500,80.2824],["Chennai Central",13.0827,80.2757],["Kapaleeshwarar Temple",13.0337,80.2697],["T Nagar",13.0418,80.2341],["Guindy",13.0067,80.2206],["Chennai Airport",12.9941,80.1709]]],
  hyderabad: ["Hyderabad", [["Charminar",17.3616,78.4747],["Hussain Sagar",17.4239,78.4738],["Golconda Fort",17.3833,78.4011],["Secunderabad Station",17.4337,78.5013],["HITEC City",17.4435,78.3772],["RGI Airport",17.2403,78.4294]]],
  pune: ["Pune", [["Shaniwar Wada",18.5195,73.8553],["Pune Station",18.5286,73.8744],["Koregaon Park",18.5362,73.8938],["Aga Khan Palace",18.5524,73.9012],["Pune Airport",18.5822,73.9197],["Hinjewadi",18.5912,73.7389],["Sinhagad Fort",18.3663,73.7558]]],
  jaipur: ["Jaipur", [["Hawa Mahal",26.9239,75.8267],["Amber Fort",26.9855,75.8513],["Jaipur Junction",26.9197,75.7873],["Albert Hall",26.9115,75.8195],["Nahargarh Fort",26.9373,75.8153],["Birla Mandir",26.8923,75.8157],["Jaipur Airport",26.8242,75.8122]]],
  ahmedabad: ["Ahmedabad", [["Sabarmati Ashram",23.0607,72.5801],["Kankaria Lake",23.0063,72.6013],["Ahmedabad Junction",23.0258,72.6010],["Law Garden",23.0258,72.5602],["Narendra Modi Stadium",23.0915,72.5975],["SVPI Airport",23.0772,72.6347],["Sarkhej Roza",22.9818,72.5086]]],
  varanasi: ["Varanasi", [["Kashi Vishwanath",25.3109,83.0107],["Assi Ghat",25.2887,83.0058],["BHU",25.2677,82.9913],["Varanasi Junction",25.3270,82.9870],["Sarnath",25.3811,83.0245],["Varanasi Airport",25.4524,82.8593]]],
  chandigarh: ["Chandigarh", [["Rock Garden",30.7525,76.8101],["Sukhna Lake",30.7421,76.8188],["Sector 17 Plaza",30.7410,76.7840],["Capitol Complex",30.7587,76.8044],["Rose Garden",30.7463,76.7869],["Elante Mall",30.7056,76.8013],["Chandigarh Airport",30.6735,76.7885]]],
  amritsar: ["Amritsar", [["Golden Temple",31.6200,74.8765],["Jallianwala Bagh",31.6206,74.8803],["Amritsar Station",31.6330,74.8650],["Wagah Border",31.6040,74.5730],["Amritsar Airport",31.7096,74.7973]]],
  kochi: ["Kochi", [["Fort Kochi",9.9658,76.2421],["Mattancherry Palace",9.9577,76.2594],["Marine Drive",9.9816,76.2758],["Ernakulam Junction",9.9696,76.2907],["Lulu Mall",10.0261,76.3083],["Kochi Airport",10.1520,76.3919]]],
  indore: ["Indore", [["Rajwada",22.7178,75.8553],["Lalbagh Palace",22.7149,75.8424],["Indore Junction",22.7165,75.8680],["Treasure Island Mall",22.7239,75.8830],["Indore Airport",22.7218,75.8011]]],
  lucknow: ["Lucknow", [["Bara Imambara",26.8694,80.9137],["Hazratganj",26.8500,80.9400],["Charbagh Station",26.8312,80.9199],["Residency",26.8590,80.9189],["Ekana Stadium",26.8097,81.0211],["Lucknow Airport",26.7606,80.8893]]]
};
for (const [k, [name]] of Object.entries(CITIES)) $("citySel").add(new Option(name, k));
$("citySel").value = "dehradun";                           // default city

/** Link every pin to its nearest pin, then to its nearest unlinked pin, so there are alternative routes to compare. */
function autoConnect(ids) {
  const dist = (a, b) => haversine(graph.nodes.get(a), graph.nodes.get(b));
  const link = (a, b) => { if (graph.addEdge(a, b, defaultWeight(a, b))) queueRoad(a, b); };
  ids.forEach((a, i) => {
    if (i) link(a, ids.slice(0, i).sort((x, y) => dist(a, x) - dist(a, y))[0]);        // nearest earlier pin keeps it connected
  });
  ids.forEach(a => {                                                                  // extra link = a second route
    const other = ids.filter(b => b !== a && !graph.hasEdge(a, b)).sort((x, y) => dist(a, x) - dist(a, y))[0];
    if (other) link(a, other);
  });
}
/** Load the landmark network of the city chosen in the dropdown. */
function loadMapSample() {
  resetAll();
  const [name, places, links] = CITIES[$("citySel").value];
  const ids = places.map(([pn, la, ln]) => { const id = nextLabel(); addNodeAt(id, 0, 0, { lat: la, lng: ln }); graph.nodes.get(id).name = pn; return id; });
  map.fitBounds(places.map(p => [p[1], p[2]]), { padding: [70, 70] });
  if (links) {                                                                        // intercity: real highway links (x1.25 road factor until OSRM replies)
    const idOf = n => ids[places.findIndex(p => p[0] === n)];
    links.forEach(([x, y]) => { const a = idOf(x), b = idOf(y); if (graph.addEdge(a, b, kmRound(haversine(graph.nodes.get(a), graph.nodes.get(b)) * 1.25))) queueRoad(a, b); });
  } else autoConnect(ids);
  source = ids[0];                                                                    // target = the farthest pin from the source
  target = ids.slice(1).sort((x, y) => haversine(graph.nodes.get(source), graph.nodes.get(y)) - haversine(graph.nodes.get(source), graph.nodes.get(x)))[0];
  refreshSelection();
  setHint(`${name} loaded: straight-line km first, then real road distances as they arrive. Source ${source}, target ${target}.`);
}
/** Jump to any place in India (OpenStreetMap Nominatim search), then build your own pins there. */
async function searchCity() {
  const q = $("citySearch").value.trim();
  if (!q || !map) return;
  setHint(`Searching for "${q}"...`);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`);
    const hit = (await r.json())[0];
    if (!hit) { setHint(`No place named "${q}" found in India.`); return; }
    const bb = hit.boundingbox.map(Number);
    resetAll(); map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]]);
    setHint(`Showing ${hit.display_name.split(",").slice(0, 2).join(",")}. Click the map to drop pins, drag between pins to add roads.`);
  } catch (err) { setHint("Search failed. Check your internet connection."); }
}
function setView(real) {
  if (real && typeof L === "undefined") { setHint("⚠ Map library could not load. Check your internet connection."); return; }
  mapMode = real; resetAll();
  $("btnViewGraph").classList.toggle("active", !real); $("btnViewMap").classList.toggle("active", real);
  $("frame").classList.toggle("map-on", real); $("cityCard").classList.toggle("hidden", !real); $("trafficCard").classList.toggle("hidden", !real); updateCostUnit();
  if (real) { initMap(); map.invalidateSize(); loadMapSample(); }
  else setHint("Abstract graph mode: click to add nodes, drag between nodes to add edges.");
}

/* ---------- Presets ---------- */

function resetAll() {
  invalidate(); graph.clear(); nodeCounter = 0; source = target = null;
  gen++; roadGeo.clear(); roadQueue.length = 0; edgeMeta.clear();
  refreshSelection(); if (mode) setMode(mode);
}

/** Pre-built 8-node city network (coordinates are fractions of the canvas). */
function loadSample() {
  if (mapMode) return loadMapSample();
  resetAll();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const pts = [[.10,.50],[.28,.20],[.28,.78],[.50,.45],[.50,.88],[.72,.20],[.72,.65],[.90,.45]];
  pts.forEach(([fx, fy]) => graph.addNode(nextLabel(), fx * W, Math.max(40, Math.min(H - 40, fy * H))));
  const E = [["A","B",4],["A","C",3],["B","D",5],["C","D",6],["C","E",9],["D","F",7],["D","G",4],
             ["E","G",5],["F","H",6],["G","H",3],["B","F",14]];
  E.forEach(([a, b, w]) => graph.addEdge(a, b, w));
  source = "A"; target = "H"; refreshSelection();
}

/** Random connected graph: nodes with min spacing, MST-like links + a few extras. */
function loadRandom() {
  resetAll();
  const W = canvas.clientWidth, H = canvas.clientHeight, n = 8 + Math.floor(Math.random() * 4), pts = [];
  for (let tries = 0; pts.length < n && tries < 2000; tries++) {
    const x = 50 + Math.random() * (W - 100), y = 50 + Math.random() * (H - 100);
    if (pts.every(p => Math.hypot(p.x - x, p.y - y) > 90)) pts.push({ x, y });
  }
  const ids = pts.map(p => { const id = nextLabel(); addNodeAt(id, p.x, p.y); return id; });
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const wt = (a, b) => defaultWeight(ids[a], ids[b]);
  const link = (a, b) => { if (graph.addEdge(ids[a], ids[b], wt(a, b)) && mapMode) queueRoad(ids[a], ids[b]); };
  for (let i = 1; i < ids.length; i++) {               // connect each node to its nearest earlier node
    let best = 0; for (let j = 0; j < i; j++) if (d(i, j) < d(i, best)) best = j;
    link(i, best);
  }
  for (let k = 0; k < ids.length; k++) {               // extra edges create alternative routes
    const a = Math.floor(Math.random() * ids.length), b = Math.floor(Math.random() * ids.length);
    if (a !== b && d(a, b) < 280) link(a, b);
  }
}

/* ---------- Wiring ---------- */

const ALGO_INFO = {
  dijkstra: { short: "Dijkstra", tag: ["ok", "Optimal Guaranteed"], cx: "O((V + E) log V)",
    desc: "Guarantees the absolute shortest path on weighted graphs by always expanding the node with the lowest cumulative cost (min-heap priority queue)." },
  bfs: { short: "BFS", tag: ["warn", "Fewest Hops"], cx: "O(V + E)",
    desc: "Explores the graph level by level. Finds the path with the fewest edges, but ignores weights, so the route may not be the cheapest." },
  dfs: { short: "DFS", tag: ["bad", "Not Optimal"], cx: "O(V + E)",
    desc: "Dives down one branch before backtracking. Great for exploration, but the first path found is rarely the shortest." }
};
function updateAlgoInfo() {
  const i = ALGO_INFO[$("algo").value];
  $("algoDesc").textContent = i.desc; $("badgeAlgo").textContent = i.short; $("complexity").textContent = i.cx;
  $("algoTag").className = "tag " + i.tag[0]; $("algoTag").textContent = i.tag[1];
  if (!running) invalidate();                           // a different algorithm = a fresh run
}
function updateSpeed() { const s = SPEEDS[$("speed").value - 1]; $("speedLabel").textContent = `${s.n} (${s.ms}ms)`; }
const closeMenu = () => $("mapMenu").classList.add("hidden");
const sampleAction = () => { loadSample(); closeMenu(); setHint("Sample city map loaded (source A, target H). Press Run Pathfinding."); };

$("routeBy").onchange = () => { routeBy = $("routeBy").value; invalidate(); applyWeights(); updateCostUnit(); setHint("Routing by: " + $("routeBy").selectedOptions[0].text + ". Press Run Pathfinding."); };
$("btnTraffic").onclick = () => { edgeMeta.forEach(m => { m.f = rollTraffic(); }); invalidate(); applyWeights(); setHint("New simulated traffic pattern generated."); };
$("citySel").onchange = () => { if (mapMode) loadMapSample(); };
$("btnCityGo").onclick = searchCity;
$("citySearch").onkeydown = e => { if (e.key === "Enter") searchCity(); };
$("btnViewGraph").onclick = () => setView(false);
$("btnViewMap").onclick = () => setView(true);
$("btnSource").onclick = () => setMode("source");
$("btnTarget").onclick = () => setMode("target");
$("btnRun").onclick = () => run(false);
$("btnInstant").onclick = () => run(true);
$("btnClearPath").onclick = () => { invalidate(); setHint("Path cleared. Graph kept."); };
$("btnClear").onclick = () => { resetAll(); setHint("Graph cleared. Click the canvas to add nodes."); };
$("btnSample").onclick = sampleAction;
$("btnSampleEmpty").onclick = sampleAction;
$("btnRandom").onclick = () => { loadRandom(); closeMenu(); setHint("Random graph generated. Select a source and target."); };
$("btnMenu").onclick = e => { e.stopPropagation(); $("mapMenu").classList.toggle("hidden"); };
document.addEventListener("click", closeMenu);
$("btnGuide").onclick = () => $("modal").classList.remove("hidden");
$("btnCloseGuide").onclick = () => $("modal").classList.add("hidden");
$("modal").onclick = e => { if (e.target === $("modal")) $("modal").classList.add("hidden"); };
$("algo").onchange = updateAlgoInfo;
$("speed").oninput = updateSpeed;

updateAlgoInfo(); updateSpeed(); resize(); requestAnimationFrame(draw);
if (typeof L !== "undefined") setView(true);        // open on the real map by default (falls back to abstract graph if offline)
