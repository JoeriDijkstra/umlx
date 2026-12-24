// Orthogonal routing: every connector is a polyline of horizontal and vertical
// segments from the border of one node to the border of another. Without bend points
// (`edge.points`) the route is worked out from where the two nodes are; with them, it
// goes through each in turn, adding corners where two points don't line up.

import {GRID, shapeOf} from "./model.js"

const EPS = 0.5
const mid = (a, b) => (a + b) / 2
const snapMid = v => Math.round(v / (GRID / 2)) * (GRID / 2)

// b: {x, y, w, h, shape}
const cx = b => b.x + b.w / 2
const cy = b => b.y + b.h / 2

// Where a horizontal (dir "h") or vertical line at `at` leaves the shape on `side`
// (-1: left/top, 1: right/bottom).
function edgePoint(b, dir, side, at) {
  const a = b.w / 2
  const c = b.h / 2
  if (dir === "h") {
    const dy = Math.min(1, Math.abs(at - cy(b)) / c)
    let dx = a
    if (b.shape === "ellipse" || b.shape === "circle") dx = a * Math.sqrt(Math.max(0, 1 - dy * dy))
    else if (b.shape === "diamond") dx = a * (1 - dy)
    return {x: cx(b) + side * dx, y: at}
  }
  const dxr = Math.min(1, Math.abs(at - cx(b)) / a)
  let dy = c
  if (b.shape === "ellipse" || b.shape === "circle") dy = c * Math.sqrt(Math.max(0, 1 - dxr * dxr))
  else if (b.shape === "diamond") dy = c * (1 - dxr)
  return {x: at, y: cy(b) + side * dy}
}

// Round shapes are left from their middle, where the line meets them square on.
const round = b => b.shape !== "rect"

// The point on b's border towards p, and the direction of the first segment.
function anchor(b, p) {
  const inX = p.x > b.x + 4 && p.x < b.x + b.w - 4
  const inY = p.y > b.y + 4 && p.y < b.y + b.h - 4
  if (inX && !(inY && Math.abs(p.x - cx(b)) / b.w > Math.abs(p.y - cy(b)) / b.h)) {
    const x = round(b) ? cx(b) : p.x
    return {...edgePoint(b, "v", p.y < cy(b) ? -1 : 1, x), dir: "v"}
  }
  if (inY) {
    const y = round(b) ? cy(b) : p.y
    return {...edgePoint(b, "h", p.x < cx(b) ? -1 : 1, y), dir: "h"}
  }
  const dx = p.x - cx(b)
  const dy = p.y - cy(b)
  if (Math.abs(dx) / b.w >= Math.abs(dy) / b.h) return {...edgePoint(b, "h", Math.sign(dx) || 1, cy(b)), dir: "h"}
  return {...edgePoint(b, "v", Math.sign(dy) || 1, cx(b)), dir: "v"}
}

// How many of `boxes` the polyline passes through (touching an edge doesn't count).
function crossings(pts, boxes) {
  let n = 0
  for (const o of boxes) {
    const x1 = o.x + 2
    const x2 = o.x + o.w - 2
    const y1 = o.y + 2
    const y2 = o.y + o.h - 2
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]
      const q = pts[i]
      const hit =
        Math.abs(p.y - q.y) < EPS
          ? p.y > y1 && p.y < y2 && Math.max(p.x, q.x) > x1 && Math.min(p.x, q.x) < x2
          : p.x > x1 && p.x < x2 && Math.max(p.y, q.y) > y1 && Math.min(p.y, q.y) < y2
      if (hit) {
        n++
        break
      }
    }
  }
  return n
}

// Without bend points: the ways a line could go, in order of preference, and the first
// that crosses the fewest other shapes (`obstacles`) wins.
function autoRoute(a, b, obstacles = []) {
  const ox1 = Math.max(a.x, b.x)
  const ox2 = Math.min(a.x + a.w, b.x + b.w)
  const oy1 = Math.max(a.y, b.y)
  const oy2 = Math.min(a.y + a.h, b.y + b.h)
  const dx = cx(b) - cx(a)
  const dy = cy(b) - cy(a)
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))

  // A straight line meets a round shape through its middle, or not at all.
  const okX = [a, b].every(s => !round(s) || (cx(s) >= ox1 && cx(s) <= ox2))
  const okY = [a, b].every(s => !round(s) || (cy(s) >= oy1 && cy(s) <= oy2))

  const ways = []
  // Above one another: one straight vertical line where they overlap.
  if (okX && ox2 - ox1 >= 12 && gapY > 0) {
    const x = round(a) && cx(a) >= ox1 && cx(a) <= ox2 ? cx(a) : round(b) && cx(b) >= ox1 && cx(b) <= ox2 ? cx(b) : snapMid(mid(ox1, ox2))
    const down = Math.sign(dy) || 1
    ways.push([edgePoint(a, "v", down, x), edgePoint(b, "v", -down, x)])
  }
  // Side by side: one straight horizontal line.
  if (okY && oy2 - oy1 >= 12 && gapX > 0) {
    const y = round(a) && cy(a) >= oy1 && cy(a) <= oy2 ? cy(a) : round(b) && cy(b) >= oy1 && cy(b) <= oy2 ? cy(b) : snapMid(mid(oy1, oy2))
    const right = Math.sign(dx) || 1
    ways.push([edgePoint(a, "h", right, y), edgePoint(b, "h", -right, y)])
  }
  // Zs: out sideways, across, in sideways; or out the bottom, across, in the top.
  const zH = () => {
    const s = edgePoint(a, "h", Math.sign(dx), cy(a))
    const e = edgePoint(b, "h", -Math.sign(dx), cy(b))
    const mx = snapMid(mid(s.x, e.x))
    return [s, {x: mx, y: s.y}, {x: mx, y: e.y}, e]
  }
  const zV = () => {
    const s = edgePoint(a, "v", Math.sign(dy), cx(a))
    const e = edgePoint(b, "v", -Math.sign(dy), cx(b))
    const my = snapMid(mid(s.y, e.y))
    return [s, {x: s.x, y: my}, {x: e.x, y: my}, e]
  }
  const zs = []
  if (gapX > 0 && dx) zs.push([gapX, zH])
  if (gapY > 0 && dy) zs.push([gapY, zV])
  zs.sort((p, q) => q[0] - p[0]).forEach(([, z]) => ways.push(z()))
  // Ls: out sideways and in the top or bottom, or the other way round.
  if (dx && dy && (cx(b) < a.x || cx(b) > a.x + a.w) && (cy(a) < b.y || cy(a) > b.y + b.h)) {
    const s = edgePoint(a, "h", Math.sign(dx), cy(a))
    const e = edgePoint(b, "v", -Math.sign(dy), cx(b))
    ways.push([s, {x: e.x, y: s.y}, e])
  }
  if (dx && dy && (cy(b) < a.y || cy(b) > a.y + a.h) && (cx(a) < b.x || cx(a) > b.x + b.w)) {
    const s = edgePoint(a, "v", Math.sign(dy), cx(a))
    const e = edgePoint(b, "h", -Math.sign(dx), cy(b))
    ways.push([s, {x: s.x, y: e.y}, e])
  }
  // Overlapping: an L from the side of one to the top or bottom of the other.
  if (!ways.length) {
    const s = edgePoint(a, "h", Math.sign(dx) || 1, cy(a))
    const e = edgePoint(b, "v", cy(b) > s.y ? -1 : 1, cx(b))
    ways.push([s, {x: e.x, y: s.y}, e])
  }
  if (ways.length === 1 || !obstacles.length) return ways[0]
  const others = obstacles.filter(o => o !== a && o !== b && !(o.x === a.x && o.y === a.y) && !(o.x === b.x && o.y === b.y))
  let best = ways[0]
  let fewest = Infinity
  for (const w of ways) {
    const n = crossings(w, others)
    if (n < fewest) (best = w), (fewest = n)
    if (!n) break
  }
  return best
}

function viaRoute(a, b, points) {
  const W = points.map(([x, y]) => ({x, y}))
  const s = anchor(a, W[0])
  const e = anchor(b, W[W.length - 1])
  const out = [{x: s.x, y: s.y}]
  let cur = out[0]
  let dir = s.dir
  for (const t of W) {
    if (Math.abs(cur.y - t.y) < EPS) dir = "h"
    else if (Math.abs(cur.x - t.x) < EPS) dir = "v"
    else {
      out.push(dir === "h" ? {x: t.x, y: cur.y} : {x: cur.x, y: t.y})
      dir = dir === "h" ? "v" : "h"
    }
    out.push(t)
    cur = t
  }
  const along = e.dir === "h" ? Math.abs(cur.y - e.y) < EPS : Math.abs(cur.x - e.x) < EPS
  if (!along) out.push(e.dir === "h" ? {x: cur.x, y: e.y} : {x: e.x, y: cur.y})
  out.push({x: e.x, y: e.y})
  return out
}

// A connector from a node to itself: a loop over its top right corner.
function selfLoop(a) {
  const r = a.x + a.w
  const t = a.y
  const k = Math.min(24, a.h / 3)
  if (a.shape !== "rect") {
    const s = edgePoint(a, "h", 1, cy(a))
    const e = edgePoint(a, "v", -1, cx(a))
    return [s, {x: r + 24, y: s.y}, {x: r + 24, y: t - 24}, {x: e.x, y: t - 24}, e]
  }
  return [{x: r, y: t + k}, {x: r + 24, y: t + k}, {x: r + 24, y: t - 24}, {x: r - k * 2, y: t - 24}, {x: r - k * 2, y: t}]
}

export function simplify(pts) {
  const out = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.x - p.x) < EPS && Math.abs(last.y - p.y) < EPS) continue
    out.push({x: p.x, y: p.y})
    while (out.length >= 3) {
      const [p1, p2, p3] = out.slice(-3)
      const straight =
        (Math.abs(p1.x - p2.x) < EPS && Math.abs(p2.x - p3.x) < EPS) || (Math.abs(p1.y - p2.y) < EPS && Math.abs(p2.y - p3.y) < EPS)
      if (straight) out.splice(out.length - 2, 1)
      else break
    }
  }
  return out
}

// `obstacles`: the boxes of the other shapes, which a line without bend points avoids
// when it can.
export function route(edge, a, b, obstacles = []) {
  a = {...a, shape: a.shape || "rect"}
  b = {...b, shape: b.shape || "rect"}
  if (edge.from === edge.to) return selfLoop(a)
  const pts = edge.points?.length ? viaRoute(a, b, edge.points) : autoRoute(a, b, obstacles)
  return simplify(pts)
}

export function boxWithShape(node, box) {
  return {...box, shape: shapeOf(node)}
}

export function length(pts) {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y)
  return l
}

// The point at distance d along the polyline, and the direction of its segment.
export function along(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]
    const q = pts[i]
    const l = Math.abs(q.x - p.x) + Math.abs(q.y - p.y)
    if (d <= l || i === pts.length - 1) {
      const t = l ? Math.min(1, d / l) : 0
      return {x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, horizontal: Math.abs(q.y - p.y) < EPS}
    }
    d -= l
  }
  return {...pts[0], horizontal: true}
}

export function toPath(pts) {
  return pts.map((p, i) => `${i ? "L" : "M"}${r(p.x)},${r(p.y)}`).join(" ")
}

export const r = v => Math.round(v * 10) / 10

export function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function contains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}
