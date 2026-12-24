// Draws a diagram as SVG markup. The same markup is the editor's canvas and, without
// the editing furniture (`exporting`), the exported image. Colours come from CSS
// variables with light fallbacks: the editor themes them, an export is on white.

import {EDGE_KINDS, FONT_FAMILY, LINE, NODE_KINDS, classLayout, isFrame, member, noteLines, sizeOf, stereotypeOf, textWidth} from "./model.js"
import {along, boxWithShape, length, r, route, toPath} from "./geometry.js"

export const DIAGRAM_CSS = `
.t{font-family:${FONT_FAMILY};font-size:13px;fill:var(--d-text,#22262d)}
.t.b{font-weight:600}.t.i{font-style:italic}.t.s{font-size:12px;fill:var(--d-muted,#5f6670)}
.t.m{text-anchor:middle}.t.e{text-anchor:end}
.shape{fill:var(--d-fill,#fff);stroke:var(--d-stroke,#8b929c);stroke-width:1.25}
.frame{fill:none;stroke:var(--d-stroke,#8b929c);stroke-width:1.25}
.frame-head{fill:var(--d-header,#f2f3f5);stroke:var(--d-stroke,#8b929c);stroke-width:1.25}
.divider{stroke:var(--d-stroke,#8b929c);stroke-width:1}
.ink{fill:var(--d-line,#3a3f47)}
.note{fill:var(--d-note,#fbf5dd);stroke:var(--d-note-stroke,#c8b36f);stroke-width:1.25}
.line{fill:none;stroke:var(--d-line,#3a3f47);stroke-width:1.25;stroke-linejoin:round}
.dash{stroke-dasharray:6 4}
.lifeline-line{stroke-dasharray:5 5;stroke:var(--d-stroke,#8b929c)}
.deco-open{fill:none;stroke:var(--d-line,#3a3f47);stroke-width:1.25;stroke-linejoin:round;stroke-linecap:round}
.deco-fill{fill:var(--d-line,#3a3f47);stroke:var(--d-line,#3a3f47);stroke-width:1.25;stroke-linejoin:round}
.deco-hollow{fill:var(--d-fill,#fff);stroke:var(--d-line,#3a3f47);stroke-width:1.25;stroke-linejoin:round}
.lbl{paint-order:stroke;stroke:var(--d-bg,#fff);stroke-width:4px;stroke-linejoin:round}
.hit{fill:transparent;stroke:none}
`

export const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c])

const lines = s => String(s ?? "").split("\n")

function text(x, y, s, cls = "", attrs = "") {
  return `<text class="t ${cls}" x="${r(x)}" y="${r(y)}"${attrs}>${esc(s)}</text>`
}

// Lines centred around y (the middle of the block).
function block(x, y, ls, cls) {
  const top = y - (ls.length * LINE) / 2
  return ls.map((l, i) => text(x, top + i * LINE + 13, l, cls)).join("")
}

const hit = (part, x, y, w, h) => `<rect class="hit" data-part="${part}" x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}"/>`
// One line of a list (an attribute, an operation, an activity), to edit on its own.
const rowHit = (part, i, x, y, w) => `<rect class="hit row" data-part="${part}" data-row="${i}" x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${LINE}"/>`

function stick(cx, top) {
  return `<circle class="shape" cx="${cx}" cy="${top + 9}" r="8"/>
    <path class="line" d="M${cx},${top + 17} V${top + 40} M${cx - 15},${top + 25} H${cx + 15} M${cx - 13},${top + 57} L${cx},${top + 40} L${cx + 13},${top + 57}"/>`
}

function cylinder(w, h, ry = 9) {
  return `<path class="shape" d="M0,${ry} A${w / 2},${ry} 0 0 1 ${w},${ry} V${h - ry} A${w / 2},${ry} 0 0 1 0,${h - ry} Z"/>
    <path class="shape" style="fill:none" d="M0,${ry} A${w / 2},${ry} 0 0 0 ${w},${ry}"/>`
}

// One node, at 0,0 (the caller translates it).
export function nodeShape(n, {w, h}) {
  switch (n.kind) {
    case "class":
    case "interface":
    case "enum": {
      const L = classLayout(n)
      let out = `<rect class="shape" width="${w}" height="${h}" rx="5"/>`
      let y = 10
      if (L.st) {
        out += text(w / 2, y + 11, L.st, "s m")
        y += 16
      }
      for (const l of L.name) {
        out += text(w / 2, y + 13, l, `b m${n.abstract ? " i" : ""}`)
        y += LINE
      }
      out += hit("name", 0, 0, w, L.header)
      L.compartments.forEach((c, i) => {
        const ch = i === L.compartments.length - 1 ? h - c.y : c.h
        out += `<line class="divider" x1="0" x2="${w}" y1="${c.y}" y2="${c.y}"/>`
        c.lines.forEach((l, j) => {
          const m = member(l)
          out += text(12, c.y + 5 + j * LINE + 13, m.text, m.ab ? "i" : "", m.st ? ` text-decoration="underline"` : "")
        })
        out += hit(c.part, 0, c.y, w, ch)
        c.lines.forEach((_, j) => (out += rowHit(c.part, j, 4, c.y + 5 + j * LINE + 1, w - 8)))
      })
      return out
    }
    case "note":
      return `<path class="note" d="M0,0 H${w - 14} L${w},14 V${h} H0 Z"/><path class="note" style="fill:none" d="M${w - 14},0 V14 H${w}"/>
        ${noteLines(n).map((l, i) => text(12, 9 + i * LINE + 13, l)).join("")}${hit("text", 0, 0, w, h)}`
    case "package": {
      const tw = Math.min(w, textWidth(n.name || "", 600) + 28)
      return `<rect class="frame-head" width="${r(tw)}" height="24" rx="2"/><rect class="frame" y="24" width="${w}" height="${h - 24}"/>
        ${text(12, 17, n.name, "b")}${hit("name", 0, 0, tw, 24)}`
    }
    case "boundary":
      return `<rect class="frame" width="${w}" height="${h}" rx="4"/>${text(w / 2, 22, n.name, "b m")}${hit("name", 0, 0, w, 32)}`
    case "partition":
      return `<rect class="frame" width="${w}" height="${h}"/><rect class="frame-head" width="${w}" height="32"/>
        ${text(w / 2, 21, n.name, "b m")}${hit("name", 0, 0, w, 32)}`
    case "fragment": {
      const op = n.name || "alt"
      const tw = textWidth(op, 600) + 26
      return `<rect class="frame" width="${w}" height="${h}"/><path class="frame-head" d="M0,0 H${r(tw)} V14 L${r(tw - 8)},22 H0 Z"/>
        ${text(9, 16, op, "b")}${hit("name", 0, 0, tw, 22)}
        ${text(tw + 10, 16, n.text || "", "s")}${hit("text", tw, 0, Math.max(40, w - tw), 22)}`
    }
    case "actor":
      return `${hit("name", 0, 0, w, h)}${stick(w / 2, 0)}${lines(n.name).map((l, i) => text(w / 2, 64 + i * LINE + 12, l, "m")).join("")}`
    case "usecase":
      return `<ellipse class="shape" cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>${block(w / 2, h / 2, lines(n.name), "m")}${hit("name", w * 0.1, h * 0.15, w * 0.8, h * 0.7)}`
    case "component":
    case "node":
    case "database": {
      let out
      let top = 0
      let right = w
      if (n.kind === "component") {
        out = `<rect class="shape" width="${w}" height="${h}" rx="4"/>
          <rect class="shape" x="${w - 26}" y="8" width="16" height="20" rx="1"/>
          <rect class="shape" x="${w - 30}" y="11" width="8" height="5"/><rect class="shape" x="${w - 30}" y="20" width="8" height="5"/>`
      } else if (n.kind === "node") {
        const d = 12
        out = `<path class="shape" d="M0,${d} L${d},0 H${w} V${h - d} L${w - d},${h} H0 Z"/>
          <path class="shape" style="fill:none" d="M0,${d} H${w - d} L${w},0 M${w - d},${d} V${h}"/>
          <rect class="hit" width="${w}" height="${h}"/>`
        top = d
        right = w - d
      } else {
        out = cylinder(w, h, 10)
        top = 16
      }
      const st = n.kind !== "database" && n.stereotype ? [stereotypeOf(n)] : []
      const ls = lines(n.name)
      const y0 = top + (h - top) / 2 - ((ls.length + st.length) * LINE) / 2
      st.forEach((s, i) => (out += text(right / 2, y0 + i * LINE + 13, s, "s m")))
      ls.forEach((l, i) => (out += text(right / 2, y0 + (st.length + i) * LINE + 13, l, "b m")))
      return out + hit("name", 0, top, right, h - top)
    }
    case "iface":
      return `<circle class="shape" cx="12" cy="12" r="11"/>${text(12, 42, n.name, "m")}${hit("name", -30, 26, 84, 22)}`
    case "state": {
      const name = lines(n.name)
      const acts = n.attributes || []
      let out = `<rect class="shape" width="${w}" height="${h}" rx="14"/>`
      const nameH = name.length * LINE + 14
      const y0 = acts.length ? 8 : h / 2 - (name.length * LINE) / 2 - 1
      name.forEach((l, i) => (out += text(w / 2, y0 + i * LINE + 13, l, "b m")))
      if (acts.length) {
        out += `<line class="divider" x1="0" x2="${w}" y1="${nameH}" y2="${nameH}"/>`
        acts.forEach((l, i) => (out += text(14, nameH + 6 + i * LINE + 13, l)))
        out += hit("name", 0, 0, w, nameH) + hit("attributes", 0, nameH, w, h - nameH)
        acts.forEach((_, i) => (out += rowHit("attributes", i, 6, nameH + 6 + i * LINE + 1, w - 12)))
      } else out += hit("name", 0, 0, w, h)
      return out
    }
    case "action":
      return `<rect class="shape" width="${w}" height="${h}" rx="16"/>${block(w / 2, h / 2, lines(n.name), "m")}${hit("name", 0, 0, w, h)}`
    case "initial":
      return `<circle class="ink" cx="12" cy="12" r="11"/>`
    case "final":
      return `<circle class="shape" cx="16" cy="16" r="15"/><circle class="ink" cx="16" cy="16" r="9"/>`
    case "flowfinal":
      return `<circle class="shape" cx="16" cy="16" r="15"/><path class="line" d="M5.4,5.4 L26.6,26.6 M26.6,5.4 L5.4,26.6"/>`
    case "choice":
    case "decision":
      return `<path class="shape" d="M16,0 L32,16 L16,32 L0,16 Z"/>${n.name ? text(36, -2, n.name, "s") : ""}`
    case "fork":
      return `<rect class="ink" width="${w}" height="${h}" rx="2"/><rect class="hit" x="-4" y="-4" width="${w + 8}" height="${h + 8}"/>`
    case "lifeline": {
      const ls = lines(n.name)
      if (n.shape === "actor") return `${hit("name", 0, 0, w, h)}${stick(w / 2, 0)}${ls.map((l, i) => text(w / 2, 64 + i * LINE + 12, l, "m")).join("")}`
      const body = n.shape === "database" ? cylinder(w, h, 8) : `<rect class="shape" width="${w}" height="${h}" rx="4"/>`
      const top = n.shape === "database" ? 8 : 0
      return body + block(w / 2, top + (h - top) / 2, ls, "b m") + hit("name", 0, 0, w, h)
    }
    default:
      return `<rect class="shape" width="${w}" height="${h}"/>`
  }
}

// --- Edges --------------------------------------------------------------------------

function decoration(kind, tip, from) {
  if (kind === "none") return ""
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1
  const ux = (tip.x - from.x) / len
  const uy = (tip.y - from.y) / len
  const px = -uy
  const py = ux
  const at = (back, side) => `${r(tip.x - ux * back + px * side)},${r(tip.y - uy * back + py * side)}`
  const t = `${r(tip.x)},${r(tip.y)}`
  switch (kind) {
    case "open":
      return `<path class="deco-open" d="M${at(11, 6)} L${t} L${at(11, -6)}"/>`
    case "filled":
      return `<path class="deco-fill" d="M${at(11, 5)} L${t} L${at(11, -5)} Z"/>`
    case "triangle":
      return `<path class="deco-hollow" d="M${at(14, 8)} L${t} L${at(14, -8)} Z"/>`
    case "diamond":
      return `<path class="deco-hollow" d="M${t} L${at(10, 6)} L${at(20, 0)} L${at(10, -6)} Z"/>`
    case "diamondFilled":
      return `<path class="deco-fill" d="M${t} L${at(10, 6)} L${at(20, 0)} L${at(10, -6)} Z"/>`
  }
  return ""
}

// A line's end, moved back so an open arrowhead or a diamond doesn't overlap it.
function trimmed(pts, deco, atEnd) {
  const back = {triangle: 14, diamond: 20, diamondFilled: 20, filled: 10}[deco] || 0
  if (!back || pts.length < 2) return pts
  pts = pts.map(p => ({...p}))
  const [a, b] = atEnd ? [pts[pts.length - 1], pts[pts.length - 2]] : [pts[0], pts[1]]
  const l = Math.hypot(a.x - b.x, a.y - b.y)
  if (l > back) {
    a.x += ((b.x - a.x) / l) * back
    a.y += ((b.y - a.y) / l) * back
  }
  return pts
}

function edgeLabels(e, pts, kind) {
  let out = ""
  const total = length(pts)
  const main = [kind.text, e.label].filter(Boolean).join(" ")
  if (main) {
    const p = along(pts, total / 2)
    out += p.horizontal
      ? text(p.x, p.y - 7, main, "m lbl", ` data-part="label"`)
      : text(p.x + 7, p.y + 4, main, "lbl", ` data-part="label"`)
  }
  for (const [key, d] of [["fromLabel", Math.min(16, total / 3)], ["toLabel", Math.max(total - 16, (total * 2) / 3)]]) {
    if (!e[key]) continue
    const p = along(pts, d)
    out += p.horizontal ? text(p.x, p.y - 7, e[key], "s m lbl", ` data-part="${key}"`) : text(p.x + 7, p.y + 4, e[key], "s lbl", ` data-part="${key}"`)
  }
  return out
}

function edgeMarkup(e, pts, cls, exporting) {
  const kind = EDGE_KINDS[e.kind] || EDGE_KINDS.association
  const n = pts.length
  const line = trimmed(trimmed(pts, kind.start, false), kind.end, true)
  const d = toPath(line)
  return `<g class="edge ${cls}" data-edge="${esc(e.id)}">
    ${exporting ? "" : `<path class="edge-hit" d="${toPath(pts)}"/>`}
    <path class="line${kind.dash ? " dash" : ""}" d="${d}"/>
    ${decoration(kind.start, pts[0], pts[1])}${decoration(kind.end, pts[n - 1], pts[n - 2])}
    ${edgeLabels(e, pts, kind)}
  </g>`
}

// --- Scene --------------------------------------------------------------------------

// Everything needed to draw and hit-test: each node's box, each edge's route.
export function layout(doc) {
  const boxes = new Map()
  for (const n of doc.nodes) {
    const s = sizeOf(n)
    boxes.set(n.id, boxWithShape(n, {x: n.x, y: n.y, w: s.w, h: s.h}))
  }
  const routes = new Map()
  if (doc.type === "sequence") {
    const seq = sequenceLayout(doc, boxes)
    for (const e of doc.edges) {
      const pts = messageRoute(e, boxes)
      if (pts) routes.set(e.id, pts)
    }
    return {boxes, routes, seq}
  }
  // Lines go around shapes, not frames: those hold the shapes they'd go around.
  const obstacles = doc.nodes.filter(n => !isFrame(n)).map(n => boxes.get(n.id))
  for (const e of doc.edges) {
    const a = boxes.get(e.from)
    const b = boxes.get(e.to)
    if (a && b) routes.set(e.id, route(e, a, b, obstacles))
  }
  return {boxes, routes, obstacles}
}

// Lifelines run from under their head to below the last message.
function sequenceLayout(doc, boxes) {
  let bottom = 0
  for (const n of doc.nodes) {
    const b = boxes.get(n.id)
    if (n.kind === "lifeline") bottom = Math.max(bottom, b.y + b.h + 240)
    else bottom = Math.max(bottom, b.y + b.h + 32)
  }
  for (const e of doc.edges) bottom = Math.max(bottom, (e.y || 0) + (e.from === e.to ? 72 : 48))
  return {bottom}
}

export const lifelineX = b => b.x + b.w / 2

function messageRoute(e, boxes) {
  const a = boxes.get(e.from)
  const b = boxes.get(e.to)
  if (!a || !b) return null
  const y = e.y || a.y + a.h + 32
  const x1 = lifelineX(a)
  if (e.from === e.to) return [{x: x1, y}, {x: x1 + 44, y}, {x: x1 + 44, y: y + 28}, {x: x1, y: y + 28}]
  const x2 = lifelineX(b)
  return [{x: x1, y}, {x: x2, y}]
}

// The whole diagram. `sel`: the selected ids; `exporting`: no editing furniture.
export function renderScene(doc, L, opts = {}) {
  return sceneLayers(doc, L, opts)
    .map(({cls, items}) => `<g class="${cls}">${items.map(i => i[1]).join("")}</g>`)
    .join("")
}

// The scene as layers of keyed parts, one element each, so the editor can replace only
// the parts that changed (a big diagram's whole scene is slow to replace on every frame).
export function sceneLayers(doc, L, {sel = new Set(), exporting = false} = {}) {
  const frames = []
  const nodes = []
  const order = [...doc.nodes].sort((a, b) => {
    const fa = isFrame(a)
    const fb = isFrame(b)
    if (fa !== fb) return fa ? -1 : 1
    if (fa) {
      const A = L.boxes.get(a.id)
      const B = L.boxes.get(b.id)
      return B.w * B.h - A.w * A.h
    }
    return 0
  })
  const seq = doc.type === "sequence"
  const lifelines = []
  const grips = []

  for (const n of order) {
    const b = L.boxes.get(n.id)
    const cls = `node k-${n.kind}${isFrame(n) ? " is-frame" : ""}${sel.has(n.id) ? " sel" : ""}`
    const ports = exporting || seq || !NODE_KINDS[n.kind] ? "" : portsOf(n, b)
    const g = `<g class="${cls}" data-node="${esc(n.id)}" transform="translate(${r(b.x)},${r(b.y)})">${nodeShape(n, b)}${ports}</g>`
    if (!exporting) grips.push([n.id, `<g class="grip${sel.has(n.id) ? " sel" : ""}" data-node="${esc(n.id)}" transform="translate(${r(b.x)},${r(b.y)})">${GRIP}</g>`])
    ;(isFrame(n) ? frames : nodes).push([n.id, g])
    if (seq && n.kind === "lifeline") {
      const x = r(lifelineX(b))
      const hit = exporting
        ? ""
        : `<rect class="lifeline-hit" data-lifeline="${esc(n.id)}" x="${x - 9}" y="${r(b.y + b.h)}" width="18" height="${r(L.seq.bottom - b.y - b.h)}"/>`
      lifelines.push([n.id, `<g><line class="line lifeline-line" x1="${x}" x2="${x}" y1="${r(b.y + b.h)}" y2="${r(L.seq.bottom)}"/>${hit}</g>`])
    }
  }

  const edges = doc.edges
    .filter(e => L.routes.has(e.id))
    .map(e => [e.id, edgeMarkup(e, L.routes.get(e.id), sel.has(e.id) ? "sel" : "", exporting)])

  const layers = [
    {cls: "layer-frames", items: frames},
    {cls: "layer-nodes", items: nodes},
    {cls: "layer-edges", items: edges},
    {cls: "layer-grips", items: grips},
  ]
  return seq ? [{cls: "layer-lifelines", items: lifelines}, ...layers] : layers
}

// The four connection points of a node, shown on hover: drag one to another node.
// A handle above a shape's top-left corner, on hover and when selected: to drag and
// right-click any shape, also one whose inside lets clicks through (a fragment) or
// that is small (a start dot). Drawn above the connectors; the editor shows it for the
// shape under the pointer. Its hit area reaches down to the shape.
const GRIP = `<rect class="grip-hit" x="-8" y="-30" width="40" height="32"/><rect class="grip-pill" x="-4" y="-26" width="26" height="12" rx="4"/>${[0, 1, 2]
  .flatMap(i => [0, 1].map(j => `<circle class="grip-dot" cx="${4 + i * 5}" cy="${-22.5 + j * 5}" r="1.1"/>`))
  .join("")}`

function portsOf(n, b) {
  if (n.kind === "note") return ""
  const pts = [
    [b.w / 2, 0],
    [b.w, b.h / 2],
    [b.w / 2, b.h],
    [0, b.h / 2],
  ]
  return `<g class="ports">${pts.map(([x, y]) => `<circle class="port" data-port="${esc(n.id)}" cx="${r(x)}" cy="${r(y)}" r="5"/>`).join("")}</g>`
}

// A small picture of one kind of node, for the palette.
export function kindPreview(kind) {
  const n = {id: "p", kind, x: 0, y: 0, ...structuredClone(NODE_KINDS[kind].defaults)}
  if (kind === "class") n.methods = ["+ run()"]
  if (["package", "boundary", "partition", "fragment"].includes(kind)) Object.assign(n, {w: 200, h: 130})
  if (kind === "fork") Object.assign(n, {w: 120, h: 10})
  const s = sizeOf(n)
  const pad = 8
  const extra = kind === "iface" ? 30 : 0
  const ex = kind === "iface" ? 36 : 0
  return `<svg viewBox="${-pad - ex} ${-pad} ${s.w + pad * 2 + ex * 2} ${s.h + pad * 2 + extra}" preserveAspectRatio="xMidYMid meet"><style>${DIAGRAM_CSS}</style>${nodeShape(n, s)}</svg>`
}

// A small picture of a kind of connector, for menus and the toolbar.
export function edgePreview(kindName) {
  const kind = EDGE_KINDS[kindName] || EDGE_KINDS.association
  const pts = [{x: 4, y: 8}, {x: 52, y: 8}]
  const line = trimmed(trimmed(pts, kind.start, false), kind.end, true)
  return `<svg viewBox="0 0 56 16" class="edge-preview"><style>${DIAGRAM_CSS}</style>
    <path class="line${kind.dash ? " dash" : ""}" style="stroke:currentColor" d="${toPath(line)}"/>
    ${decoration(kind.start, pts[0], pts[1]).replace(/class="(deco-\w+)"/, 'class="$1" style="stroke:currentColor;' + (kind.start === "diamondFilled" ? "fill:currentColor" : "") + '"')}
    ${decoration(kind.end, pts[1], pts[0]).replace(/class="(deco-\w+)"/, 'class="$1" style="stroke:currentColor;' + (kind.end === "filled" ? "fill:currentColor" : "") + '"')}
  </svg>`
}
