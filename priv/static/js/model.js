// The diagram format, and what each kind of node and edge is.
//
//   {version: 1, type, name,
//    nodes: [{id, kind, x, y, w?, h?, name?, stereotype?, attributes?, methods?,
//             abstract?, text?, shape?}],
//    edges: [{id, kind, from, to, label?, fromLabel?, toLabel?, points?: [[x, y]],
//             y?: number (sequence messages only)}]}
//
// w and h, when set, are a minimum size: a node is never smaller than its text.

export const GRID = 16
export const FONT_SIZE = 13
export const LINE = 18
export const FONT_FAMILY = `Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`

export const NODE_KINDS = {
  class: {label: "Class", fields: ["name", "stereotype", "abstract", "attributes", "methods"], defaults: {name: "Class", attributes: ["- id: UUID"], methods: []}},
  interface: {label: "Interface", fields: ["name", "attributes", "methods"], defaults: {name: "Interface", attributes: [], methods: ["+ run(): void"]}},
  enum: {label: "Enum", fields: ["name", "attributes"], defaults: {name: "Enum", attributes: ["VALUE_A", "VALUE_B"]}, attributesLabel: "Values"},
  package: {label: "Package", fields: ["name"], frame: true, defaults: {name: "package", w: 320, h: 224}},
  note: {label: "Note", fields: ["text"], defaults: {text: "Note", w: 192, h: 64}},
  actor: {label: "Actor", fields: ["name"], defaults: {name: "Actor"}, fixed: true},
  usecase: {label: "Use case", fields: ["name"], shape: "ellipse", defaults: {name: "Use case"}},
  boundary: {label: "System", fields: ["name"], frame: true, defaults: {name: "System", w: 384, h: 320}},
  component: {label: "Component", fields: ["name", "stereotype"], defaults: {name: "Component"}},
  iface: {label: "Provided interface", fields: ["name"], shape: "circle", fixed: true, defaults: {name: "Interface"}},
  node: {label: "Node", fields: ["name", "stereotype"], defaults: {name: "Node"}},
  database: {label: "Database", fields: ["name"], defaults: {name: "Database"}},
  state: {label: "State", fields: ["name", "attributes"], defaults: {name: "State", attributes: []}, attributesLabel: "Activities (entry / do / exit)"},
  action: {label: "Action", fields: ["name"], defaults: {name: "Action"}},
  initial: {label: "Start", fields: [], shape: "circle", fixed: true, defaults: {}},
  final: {label: "End", fields: [], shape: "circle", fixed: true, defaults: {}},
  flowfinal: {label: "Flow end", fields: [], shape: "circle", fixed: true, defaults: {}},
  choice: {label: "Choice", fields: ["name"], shape: "diamond", fixed: true, defaults: {}},
  decision: {label: "Decision", fields: ["name"], shape: "diamond", fixed: true, defaults: {}},
  fork: {label: "Fork / join", fields: [], defaults: {w: 128, h: 8}},
  partition: {label: "Partition", fields: ["name"], frame: true, defaults: {name: "Partition", w: 288, h: 480}},
  lifeline: {label: "Participant", fields: ["name", "shape"], defaults: {name: "Participant", shape: "box"}},
  fragment: {label: "Fragment", fields: ["name", "text"], frame: true, defaults: {name: "alt", text: "[condition]", w: 384, h: 160}},
}

export const FRAGMENT_OPERATORS = ["alt", "opt", "loop", "par", "break", "critical", "ref", "neg", "seq", "strict"]
export const LIFELINE_SHAPES = ["box", "actor", "database"]

// start/end: none, open (arrow), triangle (hollow), filled (solid arrow), diamond,
// diamondFilled. text: a fixed stereotype shown on the line.
export const EDGE_KINDS = {
  association: {label: "Association", start: "none", end: "none"},
  directed: {label: "Directed association", start: "none", end: "open"},
  inheritance: {label: "Generalization", start: "none", end: "triangle"},
  realization: {label: "Realization", start: "none", end: "triangle", dash: true},
  dependency: {label: "Dependency", start: "none", end: "open", dash: true},
  aggregation: {label: "Aggregation", start: "diamond", end: "none"},
  composition: {label: "Composition", start: "diamondFilled", end: "none"},
  include: {label: "Include", start: "none", end: "open", dash: true, text: "«include»"},
  extend: {label: "Extend", start: "none", end: "open", dash: true, text: "«extend»"},
  transition: {label: "Transition", start: "none", end: "open"},
  sync: {label: "Synchronous", start: "none", end: "filled"},
  async: {label: "Asynchronous", start: "none", end: "open"},
  reply: {label: "Reply", start: "none", end: "open", dash: true},
  create: {label: "Create", start: "none", end: "open", dash: true, text: "«create»"},
}

export const TYPES = {
  class: {label: "Class diagram", nodes: ["class", "interface", "enum", "package", "note"], edges: ["association", "directed", "inheritance", "realization", "dependency", "aggregation", "composition"]},
  usecase: {label: "Use case diagram", nodes: ["actor", "usecase", "boundary", "note"], edges: ["association", "include", "extend", "inheritance", "dependency"]},
  component: {label: "Component diagram", nodes: ["component", "iface", "node", "database", "package", "note"], edges: ["dependency", "association", "directed", "realization"]},
  state: {label: "State machine", nodes: ["initial", "state", "choice", "fork", "final", "note"], edges: ["transition"]},
  activity: {label: "Activity diagram", nodes: ["initial", "action", "decision", "fork", "partition", "final", "flowfinal", "note"], edges: ["transition"]},
  sequence: {label: "Sequence diagram", nodes: ["lifeline", "fragment", "note"], edges: ["sync", "async", "reply", "create"]},
}

export const typeOf = doc => TYPES[doc.type] || TYPES.class

// Kinds that can be placed on any free-form diagram (not on a sequence diagram).
export const FREE_KINDS = Object.keys(NODE_KINDS).filter(k => !["lifeline", "fragment"].includes(k))

export function uid(doc, prefix = "n") {
  const taken = new Set([...doc.nodes, ...doc.edges].map(x => x.id))
  for (;;) {
    const id = prefix + Math.random().toString(36).slice(2, 8)
    if (!taken.has(id)) return id
  }
}

export const snap = (v, on = true) => (on ? Math.round(v / GRID) * GRID : Math.round(v))
const up = v => Math.ceil(v / GRID) * GRID

// --- Text measurement --------------------------------------------------------------

const ctx = document.createElement("canvas").getContext("2d")
const widths = new Map()

export function textWidth(text, weight = 400, size = FONT_SIZE, style = "normal") {
  const key = `${weight}|${size}|${style}|${text}`
  let w = widths.get(key)
  if (w === undefined) {
    ctx.font = `${style} ${weight} ${size}px ${FONT_FAMILY}`
    w = ctx.measureText(text).width
    if (widths.size > 5000) widths.clear()
    widths.set(key, w)
  }
  return w
}

const linesOf = s => String(s ?? "").split("\n")

// A note's lines: once it has a width (n.w), its text wraps to it, at spaces where it
// can and inside a word where it must.
export function noteLines(n) {
  const lines = linesOf(n.text)
  if (!n.w) return lines
  const room = n.w - 24
  const out = []
  for (const line of lines) {
    let cur = ""
    for (const word of line.split(/(?<= )/)) {
      if (textWidth(cur + word) <= room || cur === "") cur += word
      else out.push(cur.trimEnd()), (cur = word)
      // A word wider than the note on its own.
      while (textWidth(cur.trimEnd()) > room && cur.length > 1) {
        let i = cur.length - 1
        while (i > 1 && textWidth(cur.slice(0, i)) > room) i--
        out.push(cur.slice(0, i))
        cur = cur.slice(i)
      }
    }
    out.push(cur.trimEnd())
  }
  return out
}
const widest = (lines, weight, size) => Math.max(0, ...lines.map(l => textWidth(l, weight, size)))

// One attribute or operation line, as drawn: without its {static} / {abstract} markers,
// which underline and italicise it instead. A leading "static " also underlines.
export function member(line) {
  const st = /\{static\}/.test(line) || /^\s*static\s/.test(line)
  const ab = /\{abstract\}/.test(line)
  const text = line.replace(/\s*\{(static|abstract)\}\s*/g, " ").trim()
  return {text, st, ab}
}

export function stereotypeOf(n) {
  if (n.kind === "interface") return "«interface»"
  if (n.kind === "enum") return "«enumeration»"
  return n.stereotype ? `«${n.stereotype.replace(/^«|»$/g, "")}»` : ""
}

// --- Sizes -----------------------------------------------------------------------
//
// The layout of a classifier box: a header (stereotype, name), then compartments.
export function classLayout(n) {
  const st = stereotypeOf(n)
  const name = linesOf(n.name)
  const header = 10 + (st ? LINE - 2 : 0) + name.length * LINE + 8
  const compartments = []
  const attrs = n.attributes || []
  const methods = n.methods || []
  if (n.kind === "class" || attrs.length) compartments.push({part: "attributes", lines: attrs})
  if (n.kind === "class" || n.kind === "interface" || methods.length) compartments.push({part: "methods", lines: methods})
  let y = header
  for (const c of compartments) {
    c.y = y
    c.h = Math.max(14, c.lines.length * LINE + 10)
    y += c.h
  }
  const textW = Math.max(
    widest(name, 700) ,
    st ? textWidth(st, 400, 12) : 0,
    ...compartments.map(c => widest(c.lines.map(l => member(l).text), 400))
  )
  return {st, name, header, compartments, w: textW + 28, h: y}
}

// The size of a node, before its own minimum (w, h) is applied.
function contentSize(n) {
  switch (n.kind) {
    case "class":
    case "interface":
    case "enum": {
      const l = classLayout(n)
      return {w: Math.max(160, up(l.w)), h: up(l.h)}
    }
    case "note": {
      const lines = noteLines(n)
      if (n.w) return {w: n.w, h: Math.max(48, up(lines.length * LINE + 18))}
      return {w: Math.max(128, up(widest(lines, 400) + 36)), h: Math.max(48, up(lines.length * LINE + 18))}
    }
    case "package":
    case "boundary":
    case "partition":
      return {w: Math.max(160, up(textWidth(n.name || "", 700) + 48)), h: 96}
    case "fragment":
      return {w: Math.max(192, up(textWidth(n.name || "", 700) + textWidth(n.text || "") + 64)), h: 96}
    case "actor":
      return {w: Math.max(48, up(widest(linesOf(n.name), 400) + 8)), h: 64 + linesOf(n.name).length * LINE}
    case "usecase": {
      const lines = linesOf(n.name)
      return {w: Math.max(144, up(widest(lines, 400) * 1.25 + 40)), h: Math.max(64, up(lines.length * LINE + 34))}
    }
    case "component":
    case "node":
    case "database": {
      const lines = linesOf(n.name)
      const st = n.stereotype ? 1 : 0
      const extra = n.kind === "database" ? 24 : n.kind === "node" ? 12 : 0
      return {w: Math.max(144, up(Math.max(widest(lines, 700), st ? textWidth(stereotypeOf(n), 400, 12) : 0) + 56)), h: up((lines.length + st) * LINE + 36 + extra)}
    }
    case "state": {
      const name = linesOf(n.name)
      const acts = n.attributes || []
      const h = name.length * LINE + 22 + (acts.length ? acts.length * LINE + 12 : 0)
      return {w: Math.max(128, up(Math.max(widest(name, 700), widest(acts, 400)) + 40)), h: Math.max(48, up(h))}
    }
    case "action": {
      const lines = linesOf(n.name)
      return {w: Math.max(128, up(widest(lines, 400) + 40)), h: Math.max(48, up(lines.length * LINE + 22))}
    }
    case "iface":
      return {w: 24, h: 24}
    case "initial":
      return {w: 24, h: 24}
    case "final":
    case "flowfinal":
      return {w: 32, h: 32}
    case "choice":
    case "decision":
      return {w: 32, h: 32}
    case "fork":
      return {w: 8, h: 8}
    case "lifeline": {
      const lines = linesOf(n.name)
      if (n.shape === "actor") return {w: Math.max(80, up(widest(lines, 400) + 16)), h: 64 + lines.length * LINE}
      const extra = n.shape === "database" ? 16 : 0
      return {w: Math.max(112, up(widest(lines, 700) + 32)), h: up(lines.length * LINE + 22 + extra)}
    }
    default:
      return {w: 128, h: 48}
  }
}

export function sizeOf(n) {
  const c = contentSize(n)
  const kind = NODE_KINDS[n.kind]
  if (kind?.fixed) return c
  return {w: Math.max(c.w, n.w || 0), h: Math.max(c.h, n.h || 0)}
}

export const isFrame = n => !!NODE_KINDS[n.kind]?.frame
export const shapeOf = n => NODE_KINDS[n.kind]?.shape || "rect"

export function boxOf(n) {
  const {w, h} = sizeOf(n)
  return {x: n.x, y: n.y, w, h}
}

export function newNode(doc, kind, x, y) {
  const n = {id: uid(doc, kind.slice(0, 1)), kind, x: snap(x), y: snap(y), ...structuredClone(NODE_KINDS[kind].defaults)}
  return n
}

// A blank or broken file still opens.
export function normalize(doc) {
  doc = doc && typeof doc === "object" ? doc : {}
  doc.version ??= 1
  doc.type = TYPES[doc.type] ? doc.type : "class"
  doc.name ??= "Untitled"
  doc.nodes = Array.isArray(doc.nodes) ? doc.nodes.filter(n => n && n.id && NODE_KINDS[n.kind]) : []
  doc.edges = Array.isArray(doc.edges) ? doc.edges.filter(e => e && e.id && EDGE_KINDS[e.kind]) : []
  // A format without positions (Mermaid, …) leaves x and y out: such nodes are laid
  // out below what has a place already, by how they're connected: each group of
  // connected nodes from its first node outwards, one row per step, so connectors run
  // between rows. Lifelines of a sequence diagram go side by side.
  const placed = doc.nodes.filter(n => Number.isFinite(n.x) && Number.isFinite(n.y))
  const loose = doc.nodes.filter(n => !placed.includes(n))
  if (loose.length) {
    const size = n => sizeOf({...n, x: 0, y: 0})
    let top = placed.length ? Math.max(...placed.map(n => n.y + size(n).h)) + GRID * 4 : GRID * 4
    if (doc.type === "sequence") {
      let x = GRID * 4
      for (const n of loose) {
        n.x = x
        n.y = n.kind === "lifeline" ? GRID * 3 : top
        x = snap(x + size(n).w + GRID * 6)
      }
    } else {
      const ids = new Set(loose.map(n => n.id))
      const next = new Map(loose.map(n => [n.id, []]))
      for (const e of doc.edges) {
        if (ids.has(e.from) && ids.has(e.to) && e.from !== e.to) next.get(e.from).push(e.to), next.get(e.to).push(e.from)
      }
      const byId = new Map(loose.map(n => [n.id, n]))
      const seen = new Set()
      for (const first of loose) {
        if (seen.has(first.id)) continue
        // One group: rows by distance from its first node.
        const rows = []
        let level = [first.id]
        seen.add(first.id)
        while (level.length) {
          rows.push(level)
          const below = []
          for (const id of level) for (const m of next.get(id)) if (!seen.has(m)) seen.add(m), below.push(m)
          level = below
        }
        for (const row of rows) {
          const nodes = row.map(id => byId.get(id))
          const widths = nodes.map(n => size(n).w)
          const total = widths.reduce((a, b) => a + b, 0) + GRID * 4 * (nodes.length - 1)
          let x = snap(GRID * 4 + Math.max(0, (GRID * 60 - total) / 2))
          nodes.forEach((n, i) => {
            n.x = x
            n.y = top
            x = snap(x + widths[i] + GRID * 4)
          })
          top = snap(top + Math.max(...nodes.map(n => size(n).h)) + GRID * 5)
        }
      }
    }
  }
  for (const n of doc.nodes) {
    n.x = Number(n.x) || 0
    n.y = Number(n.y) || 0
  }
  return doc
}
