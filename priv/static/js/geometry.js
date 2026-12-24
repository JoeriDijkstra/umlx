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

// Without bend points.
function autoRoute(a, b) {
  const ox1 = Math.max(a.x, b.x)
  const ox2 = Math.min(a.x + a.w, b.x + b.w)
  const oy1 = Math.max(a.y, b.y)
  const oy2 = Math.min(a.y + a.h, b.y + b.h)

  // A straight line meets a round shape through its middle, or not at all.
  const okX = [a, b].every(s => !round(s) || (cx(s) >= ox1 && cx(s) <= ox2))
  const okY = [a, b].every(s => !round(s) || (cy(s) >= oy1 && cy(s) <= oy2))

  // Above one another: one straight vertical line where they overlap.
  if (okX && ox2 - ox1 >= 12 && (b.y >= a.y + a.h || a.y >= b.y + b.h)) {
    const x = round(a) && cx(a) >= ox1 && cx(a) <= ox2 ? cx(a) : round(b) && cx(b) >= ox1 && cx(b) <= ox2 ? cx(b) : snapMid(mid(ox1, ox2))
    const down = b.y > a.y ? 1 : -1
    return [edgePoint(a, "v", down, x), edgePoint(b, "v", -down, x)]
  }
  // Side by side: one straight horizontal line.
  if (okY && oy2 - oy1 >= 12 && (b.x >= a.x + a.w || a.x >= b.x + b.w)) {
    const y = round(a) && cy(a) >= oy1 && cy(a) <= oy2 ? cy(a) : round(b) && cy(b) >= oy1 && cy(b) <= oy2 ? cy(b) : snapMid(mid(oy1, oy2))
    const right = b.x > a.x ? 1 : -1
    return [edgePoint(a, "h", right, y), edgePoint(b, "h", -right, y)]
  }
  const dx = cx(b) - cx(a)
  const dy = cy(b) - cy(a)
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  if (gapX >= gapY && gapX > 0) {
    // A Z: out sideways, across, in sideways.
    const s = edgePoint(a, "h", Math.sign(dx), cy(a))
    const e = edgePoint(b, "h", -Math.sign(dx), cy(b))
    const mx = snapMid(mid(s.x, e.x))
    return [s, {x: mx, y: s.y}, {x: mx, y: e.y}, e]
  }
  if (gapY > 0) {
    const s = edgePoint(a, "v", Math.sign(dy), cx(a))
    const e = edgePoint(b, "v", -Math.sign(dy), cx(b))
    const my = snapMid(mid(s.y, e.y))
    return [s, {x: s.x, y: my}, {x: e.x, y: my}, e]
  }
  // Overlapping: an L from the side of one to the top or bottom of the other.
  const s = edgePoint(a, "h", Math.sign(dx) || 1, cy(a))
  const e = edgePoint(b, "v", cy(b) > s.y ? -1 : 1, cx(b))
  return [s, {x: e.x, y: s.y}, e]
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

export function route(edge, a, b) {
  a = {...a, shape: a.shape || "rect"}
  b = {...b, shape: b.shape || "rect"}
  if (edge.from === edge.to) return selfLoop(a)
  const pts = edge.points?.length ? viaRoute(a, b, edge.points) : autoRoute(a, b)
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
