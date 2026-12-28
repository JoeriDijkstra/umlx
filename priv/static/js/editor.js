// The canvas: a pannable, zoomable SVG of one diagram, after bedrock's Canvas hook.
//
//   drag the canvas / scroll       pan          ctrl+scroll, pinch      zoom at the pointer
//   shift+drag the canvas          select       drag a node's dots      connect
//   drag a connector's segment     bend it      double-click            edit text / add
//   touch: two fingers             pan and zoom   hold                  the context menu
//
// The editor owns the document while it is open; every change goes through
// `commit` (undo history, redraw, and `onchange`, which saves).

import {EDGE_KINDS, FREE_KINDS, GRID, LINE, NODE_KINDS, TYPES, boxOf, isFrame, newNode, normalize, sizeOf, snap, typeOf, uid} from "./model.js"
import {contains, intersects, r, route, simplify} from "./geometry.js"
import {DIAGRAM_CSS, esc, kindPreview, layout, lifelineX, sceneLayers} from "./render.js"
import {icon} from "./icons.js"
import {listKind, parse} from "./entries.js"

const LISTS = ["attributes", "methods"]

const MIN_K = 0.1
const MAX_K = 4
const HISTORY = 300
const MSG_GRID = GRID / 2
const HOLD = 500 // ms a finger rests before the context menu opens
const FLOATING = ".dock, .canvas-controls, #minimap"

// How far a pointer goes before a press is a drag: a fingertip is never quite still.
const slop = (e, px) => (e.pointerType === "touch" ? 10 : px)

const typing = el => el && (el.closest?.("input, textarea, select, [contenteditable]") || el.isContentEditable)

export class Editor {
  constructor(root, callbacks) {
    this.root = root
    this.svg = root.querySelector("#svg")
    this.viewport = root.querySelector("#viewport")
    this.scene = root.querySelector("#scene")
    this.overlay = root.querySelector("#overlay")
    this.palette = root.querySelector("#palette")
    this.grid = root.querySelector("#grid")
    this.cb = callbacks
    this.view = {x: 0, y: 0, k: 1}
    this.sel = new Set()
    this.undoStack = []
    this.redoStack = []
    this.doc = null
    this.minimap = localStorage.getItem("umlx.minimap") === "1"
    this.touches = new Map() // the fingers on the canvas: pointer id -> {x, y}
    this.coarse = matchMedia("(pointer: coarse)").matches // bigger handles: the last press was a finger
    root.querySelector("#diagram-css").textContent = DIAGRAM_CSS

    this.menu = document.getElementById("add-menu")
    this.ctxMenu = document.getElementById("context-menu")
    this.inline = document.getElementById("inline-editor")

    // First, whatever was pressed (a shape, the dock, the minimap): `track` follows it.
    root.addEventListener("pointerdown", e => (this.pressId = e.pointerId), true)
    root.addEventListener("pointerdown", e => this.down(e))
    this.setUpTouch()
    root.addEventListener("wheel", e => this.wheel(e), {passive: false})
    root.addEventListener("contextmenu", e => this.contextmenu(e))
    // The grip of the shape under the pointer (render.js): a rule, so it survives redraws.
    this.hoverStyle = document.head.appendChild(document.createElement("style"))
    root.addEventListener("pointermove", e => this.hoverAt(e))
    root.addEventListener("pointerleave", () => this.setHover(null))
    root.addEventListener("click", e => {
      const z = e.target.closest("[data-zoom]")?.dataset.zoom
      if (z) this.zoom(z)
      if (e.target.closest("#minimap-toggle")) this.toggleMinimap()
    })
    document.addEventListener("keydown", e => this.keydown(e))
    document.addEventListener("keyup", e => {
      if (e.key === " ") (this.space = false), this.root.classList.remove("panning")
    })
    document.addEventListener("copy", e => this.copy(e))
    document.addEventListener("cut", e => this.copy(e, true))
    document.addEventListener("paste", e => this.paste(e))
    new ResizeObserver(() => this.doc && (this.drawGrid(), this.drawMinimap())).observe(root)
    // The dots' colour is the theme's.
    new MutationObserver(() => this.doc && this.drawGrid()).observe(document.documentElement, {attributeFilter: ["data-theme"]})
    this.setUpMenus()
    this.setUpMinimap()
    this.setUpInline()
  }

  // --- Loading and state -----------------------------------------------------------

  // `keep`: the same diagram again (reloaded from disk): keep the view and selection.
  load(doc, {keep = false} = {}) {
    this.cancelInline()
    this.doc = normalize(doc)
    this.edgeKind = typeOf(this.doc).edges.includes(this.edgeKind) ? this.edgeKind : typeOf(this.doc).edges[0]
    if (!keep) {
      this.sel = new Set()
      this.undoStack = []
      this.redoStack = []
    } else {
      const ids = new Set([...this.doc.nodes, ...this.doc.edges].map(x => x.id))
      this.sel = new Set([...this.sel].filter(id => ids.has(id)))
    }
    this.buildPalette()
    this.root.querySelector("#hint").textContent =
      this.doc.type === "sequence"
        ? this.coarse
          ? "Drag between lifelines to send a message · Two fingers to move and zoom · Hold for the menu"
          : "Drag between lifelines to send a message · Shift+drag to select · Ctrl+scroll to zoom"
        : this.coarse
          ? "Drag to pan · Pinch to zoom · Double-tap to edit · Hold for the menu"
          : "Drag to pan · Shift+drag to select · Ctrl+scroll to zoom · Drag a shape's dots to connect"
    this.root.querySelector("#minimap").hidden = !this.minimap
    this.render()
    if (!keep) requestAnimationFrame(() => this.zoom("fit"))
    this.emitSelection()
    this.emitHistory()
  }

  get type() {
    return typeOf(this.doc)
  }

  node(id) {
    return this.doc.nodes.find(n => n.id === id)
  }

  edge(id) {
    return this.doc.edges.find(e => e.id === id)
  }

  snapshot() {
    return JSON.stringify(this.doc)
  }

  // Records the state before a change. `key`: changes with the same key in a row
  // (typing in a field, nudging) are one step.
  commit(before, key) {
    if (before === this.snapshot()) return this.render()
    const now = Date.now()
    if (!(key && this.lastKey === key && now - this.lastAt < 1500)) {
      this.undoStack.push(before)
      if (this.undoStack.length > HISTORY) this.undoStack.shift()
    }
    this.lastKey = key
    this.lastAt = now
    this.redoStack = []
    this.changed()
  }

  change(fn, key) {
    const before = this.snapshot()
    fn()
    this.commit(before, key)
  }

  changed() {
    this.render()
    this.emitSelection()
    this.emitHistory()
    this.cb.onchange?.(this.doc)
  }

  undo() {
    if (!this.undoStack.length) return
    this.redoStack.push(this.snapshot())
    this.restore(this.undoStack.pop())
  }

  redo() {
    if (!this.redoStack.length) return
    this.undoStack.push(this.snapshot())
    this.restore(this.redoStack.pop())
  }

  restore(json) {
    this.cancelInline()
    this.doc = JSON.parse(json)
    const ids = new Set([...this.doc.nodes, ...this.doc.edges].map(x => x.id))
    this.sel = new Set([...this.sel].filter(id => ids.has(id)))
    this.lastKey = null
    this.changed()
  }

  emitHistory() {
    this.cb.onhistory?.(this.undoStack.length > 0, this.redoStack.length > 0)
  }

  emitSelection() {
    this.cb.onselect?.([...this.sel])
    this.announce()
  }

  // What is selected, for screen readers (#announce is a live region).
  announce() {
    const el = document.getElementById("announce")
    if (!el || !this.doc) return
    const ids = [...this.sel]
    const n = ids.length === 1 && this.node(ids[0])
    const e = ids.length === 1 && this.edge(ids[0])
    el.textContent = n
      ? `${NODE_KINDS[n.kind].label}${n.name ? ` ${n.name}` : ""} selected`
      : e
        ? `${EDGE_KINDS[e.kind]?.label || "Connector"} from ${this.node(e.from)?.name || "?"} to ${this.node(e.to)?.name || "?"} selected`
        : ids.length
          ? `${ids.length} selected`
          : ""
  }

  // Tab and Shift+Tab: the next or previous shape, in reading order. False at either
  // end, so the focus can leave the canvas.
  tabTo(back) {
    const order = [...this.doc.nodes]
      .map(n => ({n, b: this.L.boxes.get(n.id)}))
      .filter(x => x.b)
      .sort((a, b) => a.b.y - b.b.y || a.b.x - b.b.x)
      .map(x => x.n.id)
    if (!order.length) return false
    const at = this.sel.size === 1 ? order.indexOf([...this.sel][0]) : -1
    const next = at === -1 ? (back ? order.length - 1 : 0) : at + (back ? -1 : 1)
    if (next < 0 || next >= order.length) return false
    this.select([order[next]])
    this.reveal(order[next])
    return true
  }

  // Pans so the shape is in view, if it isn't.
  reveal(id) {
    const b = this.L.boxes.get(id)
    if (!b) return
    const {k} = this.view
    const W = this.root.clientWidth
    const H = this.root.clientHeight
    const x = b.x * k + this.view.x
    const y = b.y * k + this.view.y
    if (x >= 40 && y >= 40 && x + b.w * k <= W - 40 && y + b.h * k <= H - 40) return
    this.view.x = W / 2 - (b.x + b.w / 2) * k
    this.view.y = H / 2 - (b.y + b.h / 2) * k
    this.applyView()
  }

  // How far the selection reaches under a panel of this width on the right (0: not).
  coveredBy(width) {
    const b = this.bounds(this.sel)
    if (!b) return 1 // just added, not laid out yet
    const dots = this.coarse ? 24 : 0 // the ones to connect from, beside the shape
    return Math.max(0, this.view.x + (b.x + b.w) * this.view.k + dots - (this.root.clientWidth - width))
  }

  // Pans the selection out from under such a panel, but not under the dock.
  makeRoom(width) {
    const over = this.coveredBy(width)
    const b = this.bounds(this.sel)
    if (!over || !b) return
    const room = this.view.x + b.x * this.view.k - (this.palette.offsetWidth + 24)
    this.view.x -= Math.max(0, Math.min(over, room))
    this.applyView()
  }

  select(ids, add = false) {
    this.sel = add ? new Set([...this.sel, ...ids]) : new Set(ids)
    this.render()
    this.emitSelection()
  }

  setEdgeKind(kind) {
    this.edgeKind = kind
    const edges = [...this.sel].map(id => this.edge(id)).filter(Boolean)
    if (edges.length) this.change(() => edges.forEach(e => (e.kind = kind)))
  }

  // --- Drawing -----------------------------------------------------------------------

  render() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = null
      this.draw()
    })
  }

  draw() {
    if (!this.doc) return
    this.L = layout(this.doc)
    this.patchScene()
    if (this.editing) this.hideEdited()
    this.drawOverlay()
    this.drawMinimap()
    this.root.querySelector("#canvas-empty").hidden = this.doc.nodes.length > 0
  }

  // Draws the scene, replacing only the parts whose markup changed since the last time:
  // dragging one shape in a big diagram then touches a few elements, not thousands.
  // `this.touched` names shapes changed in place (a name hidden while it's edited), which
  // are drawn again whatever their markup.
  patchScene() {
    const layers = sceneLayers(this.doc, this.L, {sel: this.sel})
    const prev = this.drawn
    const touched = this.touched || new Set()
    this.touched = new Set()
    const same = prev && prev.length === layers.length && prev.every((l, i) => l.cls === layers[i].cls && l.el.parentNode === this.scene)
    if (!same) {
      this.scene.innerHTML = layers.map(({cls, items}) => `<g class="${cls}">${items.map(i => i[1]).join("")}</g>`).join("")
      this.drawn = layers.map(({cls, items}, i) => ({cls, items, el: this.scene.children[i]}))
      return
    }
    const scratch = (this.scratch ||= document.createElementNS("http://www.w3.org/2000/svg", "g"))
    layers.forEach(({items}, li) => {
      const old = prev[li]
      const el = old.el
      const kids = el.children
      const inPlace = old.items.length === items.length && kids.length === items.length && items.every((it, i) => it[0] === old.items[i][0])
      if (!inPlace) el.innerHTML = items.map(i => i[1]).join("")
      else
        items.forEach(([key, html], i) => {
          if (html === old.items[i][1] && !touched.has(key)) return
          scratch.innerHTML = html
          const fresh = scratch.firstElementChild
          if (fresh) el.replaceChild(fresh, kids[i])
        })
      old.items = items
    })
  }

  // The dots behind the diagram. Drawn, not a repeating CSS background: Safari rounds the
  // size of its tiles to whole pixels, and the dots then drift away from the shapes. Once
  // per frame, however many fingers move.
  drawGrid() {
    this.gridFrame ??= requestAnimationFrame(() => {
      this.gridFrame = null
      this.paintGrid()
    })
  }

  // One row of dots, copied down the canvas: many times faster than drawing them all.
  paintGrid() {
    const el = this.grid
    const {x, y, k} = this.view
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(this.root.clientWidth * dpr)
    const h = Math.round(this.root.clientHeight * dpr)
    if (el.width !== w || el.height !== h) (el.width = w), (el.height = h)
    const ctx = el.getContext("2d")
    ctx.clearRect(0, 0, w, h)
    // Zoomed far out the dots crowd into a pattern: a plain background instead.
    if (k < 0.5 || !w || !h) return
    const step = GRID * k * dpr
    const first = v => ((((v * dpr + step / 2) % step) + step) % step) - step
    const size = Math.ceil(2 * dpr) + 2
    const row = (this.gridRow ||= document.createElement("canvas"))
    ;(row.width = w), (row.height = size) // also clears it
    const rc = row.getContext("2d")
    rc.strokeStyle = getComputedStyle(el).color
    rc.lineWidth = 2 * dpr
    rc.lineCap = "round"
    rc.setLineDash([0, step]) // round ends of no length: dots
    rc.beginPath()
    rc.moveTo(first(x), size / 2)
    rc.lineTo(w + step, size / 2)
    rc.stroke()
    for (let py = first(y); py < h + step; py += step) ctx.drawImage(row, 0, Math.round(py - size / 2))
  }

  applyView() {
    const {x, y, k} = this.view
    this.viewport.setAttribute("transform", `translate(${r(x)},${r(y)}) scale(${k})`)
    this.drawGrid()
    this.root.querySelector("#zoom-level").textContent = `${Math.round(k * 100)}%`
    this.drawOverlay()
    this.drawMinimap()
    if (!this.inline.hidden) this.placeInline()
  }

  // Selection outlines and handles, kept the same size on screen at any zoom.
  drawOverlay(extra = "") {
    if (!this.L) return
    const s = 1 / this.view.k
    const big = this.coarse ? 1.6 : 1
    // For a finger, a handle also has an invisible, wider area around it.
    const hit = (data, x, y) => (this.coarse ? `<circle class="handle-hit" ${data} cx="${r(x)}" cy="${r(y)}" r="${r(18 * s)}"/>` : "")
    let out = ""
    const selNodes = [...this.sel].map(id => this.node(id)).filter(Boolean)
    const selEdges = [...this.sel].map(id => this.edge(id)).filter(Boolean)
    for (const n of selNodes) {
      const b = this.L.boxes.get(n.id)
      if (!b) continue
      const p = 4 * s
      out += `<rect class="sel-box" x="${r(b.x - p)}" y="${r(b.y - p)}" width="${r(b.w + p * 2)}" height="${r(b.h + p * 2)}" vector-effect="non-scaling-stroke"/>`
      if (selNodes.length === 1 && !NODE_KINDS[n.kind].fixed && n.kind !== "lifeline") {
        const h = 9 * s * big
        out += hit(`data-handle="resize" data-id="${esc(n.id)}"`, b.x + b.w, b.y + b.h)
        out += `<rect class="handle handle-resize" data-handle="resize" data-id="${esc(n.id)}" x="${r(b.x + b.w - h / 2)}" y="${r(b.y + b.h - h / 2)}" width="${r(h)}" height="${r(h)}" rx="${r(2 * s)}" vector-effect="non-scaling-stroke"/>`
      }
      // The dots to connect from show on hover; a finger can't hover, so the selected
      // shape gets them, just outside it: a small shape can still be dragged.
      if (this.coarse && selNodes.length === 1 && this.doc.type !== "sequence" && n.kind !== "note") {
        const gap = 20 * s
        for (const [x, y] of [[b.x + b.w / 2, b.y - gap], [b.x + b.w + gap, b.y + b.h / 2], [b.x + b.w / 2, b.y + b.h + gap], [b.x - gap, b.y + b.h / 2]]) {
          out += hit(`data-port="${esc(n.id)}"`, x, y)
          out += `<circle class="port" data-port="${esc(n.id)}" cx="${r(x)}" cy="${r(y)}" r="${r(7 * s)}" vector-effect="non-scaling-stroke"/>`
        }
      }
    }
    if (selEdges.length === 1 && selNodes.length === 0) {
      const e = selEdges[0]
      const pts = this.L.routes.get(e.id)
      if (pts && this.doc.type !== "sequence") {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
          if (len < 20 * s || e.from === e.to) continue
          const horiz = Math.abs(a.y - b.y) < 0.5
          const [w, h] = (horiz ? [16, 7] : [7, 16]).map(v => v * s * big)
          out += hit(`data-handle="seg" data-id="${esc(e.id)}" data-i="${i}"`, (a.x + b.x) / 2, (a.y + b.y) / 2)
          out += `<rect class="handle handle-seg-${horiz ? "h" : "v"}" data-handle="seg" data-id="${esc(e.id)}" data-i="${i}" x="${r((a.x + b.x) / 2 - w / 2)}" y="${r((a.y + b.y) / 2 - h / 2)}" width="${r(w)}" height="${r(h)}" rx="${r(3 * s)}" vector-effect="non-scaling-stroke"/>`
        }
        for (const [end, p] of [["from", pts[0]], ["to", pts[pts.length - 1]]]) {
          out += hit(`data-handle="end" data-end="${end}" data-id="${esc(e.id)}"`, p.x, p.y)
          out += `<circle class="handle handle-end" data-handle="end" data-end="${end}" data-id="${esc(e.id)}" cx="${r(p.x)}" cy="${r(p.y)}" r="${r(4.5 * s * big)}" vector-effect="non-scaling-stroke"/>`
        }
      } else if (pts) {
        const m = {x: (pts[0].x + pts[pts.length - 1].x) / 2 + (e.from === e.to ? 44 : 0), y: pts[0].y}
        const w = 16 * s
        out += `<rect class="handle handle-msg" data-handle="msg" data-id="${esc(e.id)}" x="${r(m.x - w / 2)}" y="${r(m.y - 3.5 * s)}" width="${r(w)}" height="${r(7 * s)}" rx="${r(3 * s)}" vector-effect="non-scaling-stroke"/>`
      }
    }
    this.overlay.innerHTML = out + extra
  }

  // --- Coordinates and view ------------------------------------------------------------

  point(e) {
    const rect = this.root.getBoundingClientRect()
    return {x: (e.clientX - rect.left - this.view.x) / this.view.k, y: (e.clientY - rect.top - this.view.y) / this.view.k}
  }

  screen(p) {
    const rect = this.root.getBoundingClientRect()
    return {x: rect.left + this.view.x + p.x * this.view.k, y: rect.top + this.view.y + p.y * this.view.k}
  }

  center() {
    const {width, height} = this.root.getBoundingClientRect()
    return {x: (width / 2 - this.view.x) / this.view.k, y: (height / 2 - this.view.y) / this.view.k}
  }

  scale(k, px, py) {
    k = Math.min(MAX_K, Math.max(MIN_K, k))
    this.view.x = px - ((px - this.view.x) * k) / this.view.k
    this.view.y = py - ((py - this.view.y) * k) / this.view.k
    this.view.k = k
    this.applyView()
  }

  bounds(ids) {
    if (!this.L) this.L = layout(this.doc)
    const boxes = [...this.L.boxes.entries()].filter(([id]) => !ids || ids.has(id)).map(([, b]) => b)
    const pts = [...this.L.routes.entries()].filter(([id]) => !ids || ids.has(id)).flatMap(([, p]) => p)
    if (this.L.seq && !ids) pts.push({x: 0, y: this.L.seq.bottom})
    if (!boxes.length && !pts.length) return null
    const xs = [...boxes.flatMap(b => [b.x, b.x + b.w]), ...pts.map(p => p.x)]
    const ys = [...boxes.flatMap(b => [b.y, b.y + b.h]), ...pts.map(p => p.y)]
    const l = Math.min(...xs) - 24
    const t = Math.min(...ys) - 24
    return {x: l, y: t, w: Math.max(...xs) + 24 - l, h: Math.max(...ys) + 24 - t}
  }

  // in, out (around the middle), reset (100%), fit (everything), selection.
  zoom(how) {
    const {width: W, height: H} = this.root.getBoundingClientRect()
    if (how === "in" || how === "out" || how === "reset") {
      return this.scale(how === "reset" ? 1 : this.view.k * (how === "in" ? 1.25 : 0.8), W / 2, H / 2)
    }
    const b = this.bounds(how === "selection" && this.sel.size ? this.sel : null)
    if (!b) this.view = {x: W / 2 - 200, y: H / 2 - 150, k: 1}
    else {
      const left = this.palette.offsetWidth + 24
      const avail = W - left - 24
      const k = Math.min(how === "selection" ? 2 : 1, Math.max(MIN_K, Math.min(avail / b.w, (H - 72) / b.h)))
      this.view = {k, x: left + (avail - b.w * k) / 2 - b.x * k, y: (H - b.h * k) / 2 - b.y * k}
    }
    this.applyView()
  }

  wheel(e) {
    if (e.target.closest(".dock, .canvas-controls, #minimap")) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
    if (e.ctrlKey || e.metaKey) {
      const rect = this.root.getBoundingClientRect()
      // A wheel notch is ~100px, a pinch a few: both a comfortable step.
      const d = Math.max(-60, Math.min(60, e.deltaY * unit))
      this.scale(this.view.k * Math.exp(-d * 0.006), e.clientX - rect.left, e.clientY - rect.top)
    } else {
      // A mouse wheel with shift scrolls sideways.
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
      this.view.x -= dx * unit
      this.view.y -= dy * unit
      this.applyView()
    }
  }

  // --- Pointer ---------------------------------------------------------------------------

  track(move, up, cursor) {
    if (cursor) this.root.classList.add(cursor)
    // Only the pointer that was pressed: another finger is not this drag.
    const id = this.pressId
    const mv = e => e.pointerId === id && move(e)
    const stop = () => {
      window.removeEventListener("pointermove", mv)
      window.removeEventListener("pointerup", done)
      window.removeEventListener("pointercancel", done)
      if (cursor) this.root.classList.remove(cursor)
      this.dragging = null
      if (this.stopTracking === stop) this.stopTracking = null
    }
    const done = e => {
      if (e.pointerId !== id) return
      stop()
      up(e)
    }
    this.stopTracking = stop
    window.addEventListener("pointermove", mv)
    window.addEventListener("pointerup", done)
    window.addEventListener("pointercancel", done)
  }

  // Fingers: two of them pan and zoom, one held still opens the context menu. A single
  // finger otherwise does what a mouse does, through `down`.
  setUpTouch() {
    const root = this.root
    window.addEventListener("pointermove", e => {
      const t = this.touches.get(e.pointerId)
      if (!t) return
      t.x = e.clientX
      t.y = e.clientY
      if (this.pinch) return this.pinchMove()
      if (Math.hypot(t.x - this.press.x, t.y - this.press.y) > 10) {
        this.press.moved = true
        clearTimeout(this.holding)
      }
    })
    const up = e => {
      if (!this.touches.delete(e.pointerId)) return
      clearTimeout(this.holding)
      // One finger left of two: it goes on panning.
      if (this.pinch) this.pinch = this.touches.size ? this.pinchAt() : null
    }
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    // No click, zoom or focus change of the browser's own after a touch on the canvas.
    root.addEventListener("touchend", e => !e.target.closest?.(FLOATING) && e.cancelable && e.preventDefault(), {passive: false})
    // Safari's own pinch: from a trackpad it zooms the canvas; from fingers, `pinchMove` does.
    let from = 1
    root.addEventListener("gesturestart", e => (e.preventDefault(), (from = this.view.k)), {passive: false})
    root.addEventListener("gesturechange", e => {
      e.preventDefault()
      if (this.touches.size || !this.doc) return
      const rect = root.getBoundingClientRect()
      this.scale(from * e.scale, e.clientX - rect.left, e.clientY - rect.top)
    }, {passive: false})
  }

  // A finger lands. True when it's part of a gesture, and not a press of its own.
  touchDown(e) {
    if (e.isPrimary) this.touches.clear(), (this.pinch = null)
    this.touches.set(e.pointerId, {x: e.clientX, y: e.clientY})
    clearTimeout(this.holding)
    if (this.touches.size === 1) {
      if (!this.inline.hidden) this.commitInline()
      this.press = {x: e.clientX, y: e.clientY, at: e.timeStamp, moved: false, doc: this.snapshot(), sel: [...this.sel]}
      const {target, clientX, clientY} = e
      this.holding = setTimeout(() => {
        const at = document.elementFromPoint(clientX, clientY) || target
        at.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX, clientY}))
      }, HOLD)
      return false
    }
    if (!this.pinch) {
      // Well into dragging something: a second finger is a stray touch.
      if (this.stopTracking && this.press.moved && e.timeStamp - this.press.at > 300 && !this.root.classList.contains("panning")) return true
      this.abandon()
    }
    this.pinch = this.pinchAt()
    return true
  }

  // Drops what the first finger had begun: it turned out to be a pinch or a hold.
  abandon() {
    clearTimeout(this.holding)
    this.stopTracking?.()
    this.lastPress = null
    this.highlight(null)
    if (this.snapshot() !== this.press.doc) this.doc = JSON.parse(this.press.doc)
    this.sel = new Set(this.press.sel)
    this.draw()
    this.emitSelection()
  }

  // The middle of the fingers, and how far apart they are (0 for one).
  pinchAt() {
    const [a, b = a] = [...this.touches.values()]
    return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y)}
  }

  pinchMove() {
    const was = this.pinch
    const now = (this.pinch = this.pinchAt())
    const rect = this.root.getBoundingClientRect()
    this.view.x += now.x - was.x
    this.view.y += now.y - was.y
    this.scale(this.view.k * (was.d && now.d ? now.d / was.d : 1), now.x - rect.left, now.y - rect.top)
  }

  down(e) {
    if (!this.doc || e.target.closest(FLOATING)) return
    this.coarse = e.pointerType === "touch"
    if (e.pointerType !== "mouse") {
      // A press redraws the shape under it, and a finger's or pen's events go to the
      // element it landed on, also once that is gone: the canvas takes them instead.
      try {
        this.root.setPointerCapture(e.pointerId)
      } catch {}
    }
    if (this.coarse && this.touchDown(e)) return e.preventDefault()
    // A double-click, found from the presses themselves: a press redraws the shape under
    // the pointer, so the browser's click and dblclick events often don't come at all.
    const prev = this.lastPress
    this.lastPress = e.button === 0 ? {t: e.timeStamp, x: e.clientX, y: e.clientY} : null
    if (prev && !this.space && e.timeStamp - prev.t < 450 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < (this.coarse ? 24 : 6)) {
      this.lastPress = null
      if (!this.inline.hidden) this.commitInline()
      if (e.pointerType !== "mouse") {
        // On letting go: only then does a tablet bring up its keyboard.
        e.preventDefault()
        return this.track(() => {}, ev => ev.type === "pointerup" && this.dblclick(ev))
      }
      if (this.dblclick(e)) return e.preventDefault()
    }
    if (!this.inline.hidden) this.commitInline()
    this.hideMenus()
    this.root.focus({preventScroll: true})
    if (e.button === 1 || (e.button === 0 && this.space)) return this.pan(e)
    if (e.button !== 0) return
    const t = e.target
    const handle = t.closest("[data-handle]")
    if (handle) {
      const {id, i, end} = handle.dataset
      if (handle.dataset.handle === "resize") return this.resize(e, this.node(id))
      if (handle.dataset.handle === "seg") return this.segment(e, this.edge(id), Number(i))
      if (handle.dataset.handle === "end") return this.reconnect(e, this.edge(id), end)
      if (handle.dataset.handle === "msg") return this.moveMessage(e, this.edge(id))
    }
    const port = t.closest("[data-port]")
    if (port) return this.connect(e, port.dataset.port)
    const lifeline = t.closest("[data-lifeline]")
    if (lifeline) return this.message(e, lifeline.dataset.lifeline)
    const nodeEl = t.closest("[data-node]")
    if (nodeEl) return this.pressNode(e, nodeEl.dataset.node)
    const edgeEl = t.closest("[data-edge]")
    if (edgeEl) return this.pressEdge(e, edgeEl.dataset.edge)
    if (e.shiftKey || e.ctrlKey || e.metaKey) return this.marquee(e)
    this.pan(e, true)
  }

  pan(e, clickClears = false) {
    e.preventDefault()
    const start = {...this.view}
    let moved = false
    this.track(
      ev => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slop(e, 3)) return
        moved = true
        this.view.x = start.x + ev.clientX - e.clientX
        this.view.y = start.y + ev.clientY - e.clientY
        this.applyView()
      },
      () => {
        if (!moved && clickClears && this.sel.size) this.select([])
      },
      "panning"
    )
  }

  marquee(e) {
    e.preventDefault()
    const a = this.point(e)
    const base = new Set(this.sel)
    this.track(
      ev => {
        const b = this.point(ev)
        const box = {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y)}
        const ids = new Set(base)
        for (const n of this.doc.nodes) {
          const nb = this.L.boxes.get(n.id)
          if (isFrame(n) ? contains(box, nb) : intersects(box, nb)) ids.add(n.id)
        }
        for (const ed of this.doc.edges) {
          const pts = this.L.routes.get(ed.id)
          if (!pts) continue
          if (this.doc.type === "sequence" ? pts.some(p => intersects(box, {x: p.x, y: p.y, w: 1, h: 1})) : ids.has(ed.from) && ids.has(ed.to)) ids.add(ed.id)
        }
        this.sel = ids
        this.patchScene()
        this.drawOverlay(`<rect class="marquee" x="${r(box.x)}" y="${r(box.y)}" width="${r(box.w)}" height="${r(box.h)}" vector-effect="non-scaling-stroke"/>`)
      },
      () => {
        this.drawOverlay()
        this.emitSelection()
      }
    )
  }

  pressNode(e, id) {
    e.preventDefault()
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey
    const wasSelected = this.sel.has(id)
    if (toggle) {
      if (wasSelected) {
        this.sel.delete(id)
        return this.select([...this.sel])
      }
      this.sel.add(id)
    } else if (!wasSelected) this.sel = new Set([id])
    this.render()
    this.emitSelection()

    // What moves: the selected nodes, and what lies inside the selected frames.
    const moving = new Map()
    const L = this.L || layout(this.doc)
    for (const sid of this.sel) {
      const n = this.node(sid)
      if (!n) continue
      moving.set(n.id, n)
      if (isFrame(n)) {
        const fb = L.boxes.get(n.id)
        for (const m of this.doc.nodes) if (m !== n && contains(fb, L.boxes.get(m.id))) moving.set(m.id, m)
      }
    }
    const origin = new Map([...moving.values()].map(n => [n.id, {x: n.x, y: n.y}]))
    const bends = this.doc.edges
      .filter(ed => ed.points?.length && moving.has(ed.from) && moving.has(ed.to))
      .map(ed => [ed, ed.points.map(p => [...p])])
    const lead = this.node(id)
    const leadAt = {x: lead.x, y: lead.y}
    const before = this.snapshot()
    const seq = this.doc.type === "sequence"
    let moved = false

    this.track(
      ev => {
        const dxs = ev.clientX - e.clientX
        const dys = ev.clientY - e.clientY
        if (!moved && Math.hypot(dxs, dys) < slop(e, 4)) return
        moved = true
        this.dragging = true
        const free = ev.altKey
        const dx = snap(leadAt.x + dxs / this.view.k, !free) - leadAt.x
        const dy = snap(leadAt.y + dys / this.view.k, !free) - leadAt.y
        for (const n of moving.values()) {
          const o = origin.get(n.id)
          n.x = o.x + dx
          if (!(seq && n.kind === "lifeline")) n.y = o.y + dy
        }
        for (const [ed, pts] of bends) ed.points = pts.map(([x, y]) => [x + dx, y + dy])
        this.draw()
      },
      () => {
        if (moved) this.commit(before)
        else if (!toggle && wasSelected && this.sel.size > 1) this.select([id])
      },
      "dragging"
    )
  }

  pressEdge(e, id) {
    e.preventDefault()
    const ed = this.edge(id)
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id)
      return this.select([...this.sel])
    }
    if (!this.sel.has(id) || this.sel.size > 1) this.select([id])
    if (this.doc.type === "sequence") return this.moveMessage(e, ed)
    // Pressing a segment and dragging moves that segment.
    const pts = this.L?.routes.get(id)
    if (!pts || ed.from === ed.to) return
    const p = this.point(e)
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const d = Math.abs(a.y - b.y) < 0.5 ? Math.abs(p.y - a.y) + Math.max(0, Math.min(a.x, b.x) - p.x, p.x - Math.max(a.x, b.x)) : Math.abs(p.x - a.x) + Math.max(0, Math.min(a.y, b.y) - p.y, p.y - Math.max(a.y, b.y))
      if (d < bestD) (bestD = d), (best = i)
    }
    this.segment(e, ed, best)
  }

  // Moves segment i of a connector square to itself; the route keeps bend points.
  segment(e, ed, i) {
    e.preventDefault()
    const route0 = this.L.routes.get(ed.id).map(p => ({...p}))
    const F = route0.map(p => ({...p}))
    let a = i
    let b = i + 1
    if (a === 0) {
      F.unshift({...F[0]})
      a++
      b++
    }
    if (b === F.length - 1) F.push({...F[F.length - 1]})
    const horiz = Math.abs(F[a].y - F[b].y) < 0.5
    const start = horiz ? F[a].y : F[a].x
    const before = this.snapshot()
    let moved = false
    this.track(
      ev => {
        const d = horiz ? (ev.clientY - e.clientY) / this.view.k : (ev.clientX - e.clientX) / this.view.k
        if (!moved && Math.abs(d * this.view.k) < slop(e, 3)) return
        moved = true
        const v = snap(start + d, !ev.altKey)
        if (horiz) F[a].y = F[b].y = v
        else F[a].x = F[b].x = v
        ed.points = F.slice(1, -1).map(p => [p.x, p.y])
        this.draw()
      },
      () => {
        if (!moved) return
        this.tidyPoints(ed)
        this.commit(before)
      },
      "dragging"
    )
  }

  // Drops bend points that no longer bend anything.
  tidyPoints(ed) {
    const a = this.L.boxes.get(ed.from)
    const b = this.L.boxes.get(ed.to)
    if (!a || !b || !ed.points?.length) return
    const pts = simplify(route(ed, a, b, this.L.obstacles))
    ed.points = pts.slice(1, -1).map(p => [p.x, p.y])
    if (!ed.points.length) delete ed.points
  }

  resize(e, n) {
    e.preventDefault()
    const b = this.L.boxes.get(n.id)
    const before = this.snapshot()
    const orig = {w: b.w, h: b.h}
    this.track(
      ev => {
        n.w = Math.max(8, snap(orig.w + (ev.clientX - e.clientX) / this.view.k, !ev.altKey))
        n.h = Math.max(8, snap(orig.h + (ev.clientY - e.clientY) / this.view.k, !ev.altKey))
        this.draw()
      },
      () => {
        // Back to fitting its text when it's no bigger than that.
        const fit = sizeOf({...n, w: 0, h: 0})
        if (n.w <= fit.w) delete n.w
        if (n.h <= fit.h) delete n.h
        this.commit(before)
      },
      "dragging"
    )
  }

  nodeAt(ev) {
    const el = document.elementFromPoint(ev.clientX, ev.clientY)
    const id = el?.closest("[data-node]")?.dataset.node || el?.closest("[data-lifeline]")?.dataset.lifeline
    return {id, inCanvas: !!el && this.root.contains(el) && !el.closest(".dock, .canvas-controls, #minimap")}
  }

  // A new connector from a node's dot: let go on a node to connect, or on the canvas
  // to pick a new node to connect to.
  connect(e, from) {
    e.preventDefault()
    const fb = this.L.boxes.get(from)
    const start = {x: fb.x + fb.w / 2, y: fb.y + fb.h / 2}
    let target = null
    let moved = false
    this.track(
      ev => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slop(e, 0)) return
        moved = true
        const p = this.point(ev)
        const {id} = this.nodeAt(ev)
        target = id && (id !== from || Math.hypot(p.x - start.x, p.y - start.y) > 4) ? id : null
        this.highlight(target)
        const tmp = target && target !== from ? route({from, to: target}, fb, this.L.boxes.get(target), this.L.obstacles) : null
        const d = tmp ? tmp.map((q, i) => `${i ? "L" : "M"}${r(q.x)},${r(q.y)}`).join(" ") : `M${r(start.x)},${r(start.y)} L${r(p.x)},${r(p.y)}`
        this.drawOverlay(`<path class="temp-line" d="${d}" vector-effect="non-scaling-stroke"/>`)
      },
      ev => {
        this.highlight(null)
        this.drawOverlay()
        if (!moved) return
        const {id, inCanvas} = this.nodeAt(ev)
        if (id && this.node(id)) {
          this.addEdge(from, id)
        } else if (inCanvas) {
          this.openAddMenu(ev.clientX, ev.clientY, {from})
          this.drawOverlay(`<path class="temp-line" d="M${r(start.x)},${r(start.y)} L${r(this.point(ev).x)},${r(this.point(ev).y)}" vector-effect="non-scaling-stroke"/>`)
        }
      },
      "connecting"
    )
  }

  addEdge(from, to, extra = {}) {
    const ed = {id: uid(this.doc, "e"), kind: this.edgeKind, from, to, ...extra}
    this.change(() => this.doc.edges.push(ed))
    this.select([ed.id])
    return ed
  }

  highlight(id) {
    this.scene.querySelectorAll(".drop-target").forEach(el => el.classList.remove("drop-target"))
    if (id) this.scene.querySelector(`[data-node="${CSS.escape(id)}"]`)?.classList.add("drop-target")
  }

  // Moves one end of a connector to another node.
  reconnect(e, ed, end) {
    e.preventDefault()
    const pts = this.L.routes.get(ed.id)
    const fixed = end === "from" ? pts[pts.length - 1] : pts[0]
    this.track(
      ev => {
        const p = this.point(ev)
        const {id} = this.nodeAt(ev)
        this.highlight(id)
        this.drawOverlay(`<path class="temp-line" d="M${r(fixed.x)},${r(fixed.y)} L${r(p.x)},${r(p.y)}" vector-effect="non-scaling-stroke"/>`)
      },
      ev => {
        this.highlight(null)
        const {id} = this.nodeAt(ev)
        if (id && this.node(id) && id !== ed[end]) {
          this.change(() => {
            ed[end] = id
            delete ed.points
          })
        } else this.drawOverlay()
      },
      "connecting"
    )
  }

  // Sequence diagrams: drag from one lifeline to another to send a message.
  message(e, from) {
    e.preventDefault()
    const fb = this.L.boxes.get(from)
    const x1 = lifelineX(fb)
    const y = snap(this.point(e).y, true)
    const yy = Math.max(fb.y + fb.h + MSG_GRID, Math.round(this.point(e).y / MSG_GRID) * MSG_GRID)
    let moved = false
    this.track(
      ev => {
        const p = this.point(ev)
        if (!moved && Math.abs(p.x - x1) * this.view.k < 6) return
        moved = true
        const {id} = this.nodeAt(ev)
        this.highlight(id)
        this.drawOverlay(`<path class="temp-line" d="M${r(x1)},${r(yy)} L${r(p.x)},${r(yy)}" vector-effect="non-scaling-stroke"/>`)
      },
      ev => {
        this.highlight(null)
        this.drawOverlay()
        if (!moved) return this.select([from])
        const {id} = this.nodeAt(ev)
        const to = id && this.node(id)?.kind === "lifeline" ? id : null
        if (to) {
          const kind = this.type.edges.includes(this.edgeKind) ? this.edgeKind : "sync"
          this.addEdge(from, to, {kind, label: to === from ? "self" : "message()", y: yy})
          requestAnimationFrame(() => this.editEdge(this.doc.edges[this.doc.edges.length - 1].id))
        }
      },
      "connecting"
    )
    void y
  }

  moveMessage(e, ed) {
    e.preventDefault()
    const start = ed.y || 0
    const before = this.snapshot()
    let moved = false
    this.track(
      ev => {
        const d = (ev.clientY - e.clientY) / this.view.k
        if (!moved && Math.abs(d * this.view.k) < slop(e, 3)) return
        moved = true
        const a = this.L.boxes.get(ed.from)
        ed.y = Math.max(a ? a.y + a.h + MSG_GRID : 0, Math.round((start + d) / MSG_GRID) * MSG_GRID)
        this.draw()
      },
      () => moved && this.commit(before),
      "dragging"
    )
  }

  // --- Adding --------------------------------------------------------------------------

  addNode(kind, at, connectFrom) {
    const n = newNode(this.doc, kind, at.x, at.y)
    const s = sizeOf(n)
    // Placed with its middle where it was asked for.
    n.x = snap(at.x - s.w / 2)
    n.y = snap(at.y - (connectFrom ? 0 : s.h / 2))
    if (this.doc.type === "sequence" && kind === "lifeline") {
      const heads = this.doc.nodes.filter(m => m.kind === "lifeline")
      n.y = heads.length ? Math.min(...heads.map(m => m.y)) : 48
      n.name = `Participant ${heads.length + 1}`
    }
    const before = this.snapshot()
    this.doc.nodes.push(n)
    const ids = [n.id]
    if (connectFrom) {
      const ed = {id: uid(this.doc, "e"), kind: this.edgeKind, from: connectFrom, to: n.id}
      this.doc.edges.push(ed)
    }
    this.sel = new Set(ids)
    this.commit(before)
    return n
  }

  buildPalette() {
    const kinds = this.type.nodes
    this.palette.innerHTML =
      `<h3 class="heading">Shapes</h3>` +
      kinds
        .map(k => `<button class="tile" type="button" data-kind="${k}" title="${esc(NODE_KINDS[k].label)}: click to add, or drag onto the canvas">${kindPreview(k)}<span>${esc(NODE_KINDS[k].label)}</span></button>`)
        .join("")
    this.palette.onpointerdown = e => {
      const tile = e.target.closest("[data-kind]")
      if (!tile || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const kind = tile.dataset.kind
      let ghost = null
      this.track(
        ev => {
          if (!ghost && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slop(e, 5)) return
          if (!ghost) {
            ghost = document.createElement("div")
            ghost.className = "tile"
            ghost.style.cssText = "position:fixed;z-index:70;pointer-events:none;opacity:.85;background:var(--base-100);box-shadow:var(--shadow)"
            ghost.innerHTML = tile.innerHTML
            document.body.append(ghost)
          }
          ghost.style.left = `${ev.clientX - 36}px`
          ghost.style.top = `${ev.clientY - 24}px`
        },
        ev => {
          ghost?.remove()
          if (ev.type === "pointercancel") return // the finger scrolled the dock
          if (!ghost) return this.addNode(kind, this.center())
          const {inCanvas} = this.nodeAt(ev)
          if (inCanvas) this.addNode(kind, this.point(ev))
        }
      )
    }
  }

  // --- Menus -----------------------------------------------------------------------------

  setUpMenus() {
    const input = this.menu.querySelector("input")
    const items = () => [...this.menu.querySelectorAll("[data-add]")]
    const shown = () => items().filter(o => !o.hidden)
    const pick = o => items().forEach(x => x.setAttribute("aria-selected", x === o))
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase()
      for (const o of items()) o.hidden = !o.dataset.label.toLowerCase().includes(q)
      for (const g of this.menu.querySelectorAll(".menu-group")) {
        let el = g.nextElementSibling
        let any = false
        while (el && !el.classList.contains("menu-group")) (any ||= !el.hidden), (el = el.nextElementSibling)
        g.hidden = !any
      }
      this.menu.querySelector("[data-none]").hidden = shown().length > 0
      pick(shown()[0])
    })
    input.addEventListener("keydown", e => {
      const list = shown()
      const at = list.findIndex(o => o.getAttribute("aria-selected") === "true")
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        const next = list[(at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]
        pick(next)
        next?.scrollIntoView({block: "nearest"})
      } else if (e.key === "Enter" && list[at]) {
        e.preventDefault()
        this.pickAdd(list[at].dataset.add)
      } else if (e.key === "Escape") this.hideMenus()
    })
    this.menu.addEventListener("pointermove", e => {
      const o = e.target.closest("[data-add]")
      if (o) pick(o)
    })
    this.menu.addEventListener("click", e => {
      const o = e.target.closest("[data-add]")
      if (o) this.pickAdd(o.dataset.add)
    })
    this.ctxMenu.addEventListener("click", e => {
      const item = e.target.closest("[data-act]")
      if (!item) return
      this.hideMenus()
      this.act(item.dataset.act, item.dataset.arg)
    })
    const outside = e => {
      if (e.type === "keydown" && e.key !== "Escape") return
      for (const m of [this.menu, this.ctxMenu]) {
        if (m.matches(":popover-open") && (e.type === "keydown" || !m.contains(e.target))) {
          m.hidePopover()
          if (m === this.menu) this.drawOverlay()
        }
      }
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("keydown", outside, true)
  }

  hideMenus() {
    for (const m of [this.menu, this.ctxMenu]) if (m.matches(":popover-open")) m.hidePopover()
  }

  place(menu, x, y) {
    menu.showPopover()
    const {width, height} = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`
  }

  openAddMenu(clientX, clientY, {from} = {}) {
    this.adding = {at: this.point({clientX, clientY}), from}
    const own = this.type.nodes
    const others = this.doc.type === "sequence" ? [] : FREE_KINDS.filter(k => !own.includes(k))
    const item = k => `<button class="menu-item" data-add="${k}" data-label="${esc(NODE_KINDS[k].label)}" role="option">${kindPreview(k).replace("<svg ", '<svg class="mini" ')}${esc(NODE_KINDS[k].label)}</button>`
    this.menu.querySelector(".menu-list").innerHTML =
      `<div class="menu-group">${esc(this.type.label)}</div>${own.map(item).join("")}` +
      (others.length ? `<div class="menu-group">Other shapes</div>${others.map(item).join("")}` : "")
    const input = this.menu.querySelector("input")
    input.value = ""
    input.dispatchEvent(new Event("input"))
    this.place(this.menu, clientX, clientY)
    input.focus()
  }

  pickAdd(kind) {
    const {at, from} = this.adding
    this.menu.hidePopover()
    this.drawOverlay()
    const n = this.addNode(kind, at, from)
    if (NODE_KINDS[kind].fields.includes("name") || kind === "note") requestAnimationFrame(() => this.editNode(n.id))
  }

  contextmenu(e) {
    if (!this.doc || e.target.closest(".dock, .canvas-controls, #minimap")) return
    e.preventDefault()
    if (this.touches.size) this.abandon() // a held finger: not a press or a drag
    const nodeEl = e.target.closest("[data-node]")
    const edgeEl = e.target.closest("[data-edge]")
    const id = nodeEl?.dataset.node || edgeEl?.dataset.edge
    if (id && !this.sel.has(id)) this.select([id])
    const item = (act, label, keys = "", arg = "", cls = "") =>
      `<button class="menu-item ${cls}" data-act="${act}" data-arg="${esc(arg)}" role="menuitem">${label}<span class="kbd-hint">${keys}</span></button>`
    const sep = `<div class="menu-sep"></div>`
    let html = ""
    if (nodeEl) {
      const n = this.node(id)
      if (NODE_KINDS[n.kind].fields.length) html += item("edit", "Edit text", "Enter")
      html += item("duplicate", "Duplicate", "Ctrl+D") + item("copy", "Copy", "Ctrl+C")
      html += sep + item("front", "Bring to front") + item("back", "Send to back")
      if (isFrame(n)) html += item("contents", "Select what's inside")
      html += sep + item("delete", "Delete", "Del", "", "danger")
    } else if (edgeEl) {
      const ed = this.edge(id)
      html += item("edit", "Edit label", "Enter")
      html += sep + this.type.edges.map(k => item("kind", `${k === ed.kind ? "✓ " : ""}${EDGE_KINDS[k].label}`, "", k)).join("")
      html += sep + item("reverse", "Reverse direction")
      if (ed.points?.length) html += item("straighten", "Reset route")
      html += sep + item("delete", "Delete", "Del", "", "danger")
    } else {
      this.adding = {at: this.point(e)}
      html += item("add", "Add shape…", "Double-click")
      html += item("paste", "Paste here", "Ctrl+V", "", this.clipboard ? "" : "")
      html += sep + item("all", "Select all", "Ctrl+A") + item("fit", "Centre everything", "1")
    }
    this.ctxMenu.innerHTML = html
    this.ctxAt = {clientX: e.clientX, clientY: e.clientY}
    this.place(this.ctxMenu, e.clientX, e.clientY)
  }

  act(act, arg) {
    const ids = [...this.sel]
    switch (act) {
      case "edit":
        return this.editSelected()
      case "duplicate":
        return this.duplicate()
      case "copy":
        return document.execCommand("copy")
      case "paste":
        if (this.clipboard) this.pasteData(this.clipboard, this.adding?.at)
        return
      case "delete":
        return this.deleteSelection()
      case "front":
      case "back":
        return this.change(() => {
          const moving = this.doc.nodes.filter(n => this.sel.has(n.id))
          const rest = this.doc.nodes.filter(n => !this.sel.has(n.id))
          this.doc.nodes = act === "front" ? [...rest, ...moving] : [...moving, ...rest]
        })
      case "contents": {
        const fb = this.L.boxes.get(ids[0])
        return this.select(this.doc.nodes.filter(m => m.id !== ids[0] && contains(fb, this.L.boxes.get(m.id))).map(m => m.id))
      }
      case "kind":
        return this.change(() => ids.forEach(id => this.edge(id) && (this.edge(id).kind = arg)))
      case "reverse":
        return this.change(() =>
          ids.forEach(id => {
            const ed = this.edge(id)
            if (!ed) return
            ;[ed.from, ed.to] = [ed.to, ed.from]
            ;[ed.fromLabel, ed.toLabel] = [ed.toLabel, ed.fromLabel]
            if (!ed.fromLabel) delete ed.fromLabel
            if (!ed.toLabel) delete ed.toLabel
            if (ed.points) ed.points.reverse()
          })
        )
      case "straighten":
        return this.change(() => ids.forEach(id => this.edge(id) && delete this.edge(id).points))
      case "add":
        return this.openAddMenu(this.ctxAt.clientX, this.ctxAt.clientY)
      case "all":
        return this.select([...this.doc.nodes, ...this.doc.edges].map(x => x.id))
      case "fit":
        return this.zoom("fit")
    }
  }

  // True when it did something.
  dblclick(e) {
    if (!this.doc) return false
    const at = document.elementFromPoint(e.clientX, e.clientY) || e.target
    if (!this.root.contains(at) || at.closest(".dock, .canvas-controls, #minimap, [data-handle]")) return false
    const nodeEl = at.closest("[data-node]")
    const edgeEl = at.closest("[data-edge]")
    const partEl = at.closest("[data-part]")
    if (nodeEl) {
      // A line of a list on its own; below the last line, a new one.
      const row = partEl?.dataset.row
      const n = this.node(nodeEl.dataset.node)
      const part = partEl?.dataset.part
      if (n && LISTS.includes(part)) this.editRow(n.id, part, row != null ? +row : (n[part] || []).length, row == null)
      else this.editNode(nodeEl.dataset.node, part)
      return true
    }
    if (edgeEl) return this.editEdge(edgeEl.dataset.edge, partEl?.dataset.part), true
    // Inside a shape that lets clicks through (a fragment, a package, a boundary), or on
    // a participant's lifeline: that shape's name.
    const id = at.closest("[data-lifeline]")?.dataset.lifeline || this.innermostAt(this.point(e))
    if (id) return this.editNode(id, "name"), true
    this.openAddMenu(e.clientX, e.clientY)
    return true
  }

  // The smallest shape whose box holds diagram point `p`; with `grip`, also counting
  // the grip above its top-left corner.
  innermostAt(p, grip = false) {
    let best = null
    let area = Infinity
    for (const n of this.doc.nodes) {
      const b = this.L.boxes.get(n.id)
      if (!b) continue
      const inBox = p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h
      const onGrip = grip && p.x >= b.x - 8 && p.x <= b.x + 32 && p.y >= b.y - 30 && p.y < b.y
      if (!inBox && !onGrip) continue
      if (b.w * b.h < area) (best = n.id), (area = b.w * b.h)
    }
    return best
  }

  hoverAt(e) {
    if (!this.doc || !this.L || e.pointerType === "touch") return
    const el = e.target.closest?.("[data-node]")
    this.setHover(el ? el.dataset.node : e.target.closest?.(".dock, .canvas-controls, #minimap") ? null : this.innermostAt(this.point(e), true))
  }

  setHover(id) {
    if (id === this.hoverId) return
    this.hoverId = id
    this.hoverStyle.textContent = id ? `.grip[data-node="${CSS.escape(id)}"]{opacity:1;pointer-events:all}` : ""
  }

  // --- Inline text editing -----------------------------------------------------------------

  setUpInline() {
    const ta = this.inline
    ta.addEventListener("input", () => {
      // A visibility typed in front of the one already there replaces it.
      const twice = this.editing?.row != null && /^[+\-#~] ([+\-#~])(\s|$)/.exec(ta.value)
      if (twice) {
        const at = ta.selectionStart - 2
        ta.value = ta.value.slice(2)
        ta.setSelectionRange(Math.max(0, at), Math.max(0, at))
      }
      this.applyInline(ta.value)
      // A name or a line stays where it started (a name grows from its middle); a
      // note's text follows the note, which grows to the right and down.
      if (this.editing?.note) this.placeInline()
      else this.sizeInline()
    })
    ta.addEventListener("keydown", e => {
      e.stopPropagation()
      if (this.editing?.row != null && this.rowKey(e)) return
      if (e.key === "Escape") {
        e.preventDefault()
        this.cancelInline()
      } else if (e.key === "Enter" && !e.shiftKey) {
        // Enter finishes; Shift+Enter is a new line.
        e.preventDefault()
        this.commitInline()
      } else if (e.key === "Tab") {
        e.preventDefault()
        const {id, part} = this.editing
        const n = this.node(id)
        this.commitInline()
        if (n) {
          const parts = this.partsOf(n)
          const next = parts[(parts.indexOf(part) + (e.shiftKey ? parts.length - 1 : 1)) % parts.length]
          if (next && next !== part) this.editNode(id, next)
        }
      }
    })
    ta.addEventListener("blur", () => this.editing && this.commitInline())
  }

  partsOf(n) {
    const f = NODE_KINDS[n.kind].fields
    return ["name", "attributes", "methods", "text"].filter(p => f.includes(p))
  }

  editSelected() {
    const id = [...this.sel][0]
    if (!id) return
    this.node(id) ? this.editNode(id) : this.editEdge(id)
  }

  editNode(id, part) {
    const n = this.node(id)
    if (!n) return
    const parts = this.partsOf(n)
    if (!parts.length) return
    if (!parts.includes(part)) part = parts[0]
    if (LISTS.includes(part)) return this.editRow(id, part, 0, !(n[part] || []).length)
    // A fragment's guard sits in `text`, its operator in `name`.
    const value = Array.isArray(n[part]) ? n[part].join("\n") : n[part] ?? ""
    const note = n.kind === "note" && part === "text"
    const multi = part === "attributes" || part === "methods" || part === "text"
    const center = part === "name" && !["package", "fragment"].includes(n.kind)
    // A note keeps the width it has: its text wraps, and it grows downwards.
    const prepare = note && !n.w ? () => (n.w = sizeOf(n).w) : undefined
    this.startInline({id, part, multi, value, center, note, prepare, bold: part === "name" && !["actor", "usecase", "action", "iface", "lifeline", "fragment"].includes(n.kind)})
  }

  editEdge(id, part = "label") {
    const ed = this.edge(id)
    if (!ed) return
    if (!["label", "fromLabel", "toLabel"].includes(part)) part = "label"
    this.select([id])
    this.startInline({id, part, multi: false, value: ed[part] || "", edge: true, center: true})
  }

  // One attribute, operation or activity. `insert`: a new line at `i`, starting with the
  // visibility of the line above it.
  editRow(id, part, i, insert = false) {
    const n = this.node(id)
    if (!n) return
    const kind = listKind(n.kind, part)
    const items = n[part] || []
    i = Math.max(0, Math.min(i, items.length))
    let value = items[i] ?? ""
    if (insert || i >= items.length) {
      const vis = kind.members ? parse(items[i - 1] ?? items[i] ?? kind.fresh).vis || kind.fresh : ""
      value = vis ? `${vis} ` : ""
      insert = true
    }
    this.startInline({
      id, part, row: i, multi: false, value, caretEnd: insert,
      prepare: () => insert && (n[part] = [...(n[part] || [])]).splice(i, 0, value),
    })
  }

  // Enter, the arrows and Backspace move between the lines of a list, like a text editor.
  rowKey(e) {
    const {id, part, row} = this.editing
    const ta = this.inline
    const go = (i, insert = false) => {
      const before = (this.node(id)?.[part] || []).length
      this.commitInline()
      const after = (this.node(id)?.[part] || []).length
      // The line just left was empty, and is gone: the ones below it moved up.
      const shift = after < before && i > row ? -1 : 0
      if (i + shift >= 0 && (insert || i + shift < after)) this.editRow(id, part, i + shift, insert)
    }
    if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      const meaningful = this.keepRow(this.node(id), part)(ta.value)
      if (!meaningful) return this.commitInline(), true
      go(row + 1, true)
      return true
    }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      go(row + (e.key === "ArrowUp" ? -1 : 1))
      return true
    }
    if (e.key === "Backspace" && ta.value === "" && row > 0) {
      e.preventDefault()
      go(row - 1)
      return true
    }
    return false
  }

  keepRow(n, part) {
    return n && listKind(n.kind, part).members ? s => parse(s).rest.trim() !== "" : s => s.trim() !== ""
  }

  startInline(editing) {
    this.cancelInline()
    this.editing = {...editing, before: this.snapshot()}
    if (editing.prepare?.()) this.draw()
    if (!this.sel.has(editing.id)) this.select([editing.id])
    const ta = this.inline
    ta.value = editing.value
    ta.hidden = false
    ta.style.fontWeight = editing.bold ? "600" : "400"
    ta.classList.toggle("one-line", editing.row != null)
    ta.classList.toggle("center", !!editing.center)
    ta.classList.toggle("in-note", !!editing.note)
    this.placeInline()
    this.hideEdited()
    ta.focus()
    if (editing.caretEnd) ta.setSelectionRange(ta.value.length, ta.value.length)
    else if (editing.row != null) {
      // The text, without the visibility in front of it.
      const m = /^[+\-#~]\s*/.exec(ta.value)
      ta.setSelectionRange(m ? m[0].length : 0, ta.value.length)
    } else ta.select()
  }

  // Over the part being edited, at the canvas's zoom.
  placeInline() {
    const ed = this.editing
    if (!ed) return
    const k = this.view.k
    let rect
    if (ed.edge) {
      const el = this.scene.querySelector(`[data-edge="${CSS.escape(ed.id)}"] [data-part="${ed.part}"]`)
      if (el) rect = el.getBoundingClientRect()
      else {
        const pts = this.L.routes.get(ed.id)
        const m = pts ? this.screen({x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2}) : {x: 0, y: 0}
        rect = {left: m.x - 40, top: m.y - 22, width: 80, height: 18 * k}
      }
    } else {
      const row = ed.row != null ? `[data-row="${ed.row}"]` : ":not([data-row])"
      const el = this.scene.querySelector(`[data-node="${CSS.escape(ed.id)}"] [data-part="${ed.part}"]${row}`)
      const nodeEl = this.scene.querySelector(`[data-node="${CSS.escape(ed.id)}"]`)
      rect = (el || nodeEl)?.getBoundingClientRect()
      // A name: just around its drawn text, not the whole header.
      const words = ed.part === "name" && rect && this.textRect(nodeEl, rect, String(this.node(ed.id)?.name ?? ed.value))
      if (words) rect = {...words, center: ed.center}
    }
    if (!rect) return
    this.inlineRect = rect
    const ta = this.inline
    ta.style.fontSize = `${13 * k}px`
    ta.style.lineHeight = `${LINE * k}px`
    if (ed.row != null) {
      // The line's hit area starts 4 left of the text and 1 below its line box.
      ta.style.padding = `0 ${4 * k}px 0 ${8 * k}px`
      rect = this.inlineRect = {left: rect.left, top: rect.top - k, width: rect.width, height: LINE * k, one: true}
    } else if (ed.note) {
      // Over the note, its text where the note draws it (12 in, the first line at 9).
      ta.style.padding = `${9 * k}px ${12 * k}px 0 ${12 * k}px`
      rect = this.inlineRect = {left: rect.left, top: rect.top, width: rect.width, height: rect.height, fit: true}
    } else ta.style.padding = rect.tight ? `${k}px ${4 * k}px` : ""
    ta.style.left = `${rect.left}px`
    ta.style.top = `${rect.top}px`
    this.sizeInline()
  }

  // While a name is edited, its drawn text is hidden under the editor, so the text
  // doesn't show beside it as the shape grows.
  hideEdited() {
    const ed = this.editing
    if (!ed || ed.part !== "name" || ed.edge) return
    const want = new Set(String(this.node(ed.id)?.name ?? "").split("\n"))
    const nodeEl = this.scene.querySelector(`[data-node="${CSS.escape(ed.id)}"]`)
    for (const t of nodeEl?.querySelectorAll("text") || []) if (want.has(t.textContent)) t.style.visibility = "hidden"
    ;(this.touched ||= new Set()).add(ed.id)
  }

  // Where the lines of `text` are drawn inside `area`, a little larger; null if not found.
  textRect(nodeEl, area, text) {
    const want = new Set(text.split("\n").filter(Boolean))
    if (!nodeEl || !want.size) return null
    const boxes = [...nodeEl.querySelectorAll("text")]
      .filter(t => want.has(t.textContent))
      .map(t => t.getBoundingClientRect())
      .filter(b => b.top >= area.top - 2 && b.bottom <= area.bottom + 2)
    if (!boxes.length) return null
    const k = this.view.k
    const left = Math.min(...boxes.map(b => b.left)) - 4 * k
    const right = Math.max(...boxes.map(b => b.right)) + 4 * k
    const top = Math.min(...boxes.map(b => b.top)) - 1 * k
    const bottom = Math.max(...boxes.map(b => b.bottom)) + 1 * k
    return {left, top, width: Math.max(right - left, 40 * k), height: bottom - top, tight: true}
  }

  sizeInline() {
    const ta = this.inline
    const rect = this.inlineRect
    if (!rect) return
    ta.style.width = "0px"
    ta.style.height = "0px"
    if (rect.fit) {
      ta.style.width = `${rect.width}px`
      ta.style.height = `${rect.height}px`
      return
    }
    const width = Math.max(rect.width, ta.scrollWidth + (rect.tight ? 2 : 12))
    ta.style.width = `${width}px`
    // Centred text grows both ways from its middle.
    if (rect.center) ta.style.left = `${rect.left + rect.width / 2 - width / 2}px`
    ta.style.height = rect.tight ? `${Math.max(rect.height, ta.scrollHeight)}px` : rect.one ? `${rect.height}px` : `${Math.max(Math.min(rect.height, 400), ta.scrollHeight + 4)}px`
  }

  applyInline(value) {
    const ed = this.editing
    if (!ed) return
    const target = ed.edge ? this.edge(ed.id) : this.node(ed.id)
    if (!target) return
    if (ed.row != null) {
      const items = [...(target[ed.part] || [])]
      items[ed.row] = value
      target[ed.part] = items
    } else if (ed.part === "attributes" || ed.part === "methods") target[ed.part] = value.split("\n").map(s => s.trimEnd()).filter((s, i, a) => s || i < a.length - 1)
    else if (value || !ed.edge) target[ed.part] = value
    else delete target[ed.part]
    this.draw()
    this.hideEdited()
  }

  commitInline() {
    const ed = this.editing
    if (!ed) return
    this.editing = null
    this.inline.hidden = true
    if (ed.part === "attributes" || ed.part === "methods") {
      const t = this.node(ed.id)
      if (t) t[ed.part] = (t[ed.part] || []).map(s => s.trimEnd()).filter(this.keepRow(t, ed.part))
    }
    this.commit(ed.before)
    this.root.focus({preventScroll: true})
  }

  cancelInline() {
    const ed = this.editing
    if (!ed) return
    this.editing = null
    this.inline.hidden = true
    this.doc = JSON.parse(ed.before)
    this.render()
    this.emitSelection()
  }

  // --- Keyboard, clipboard -------------------------------------------------------------------

  keydown(e) {
    if (!this.doc || this.editing || typing(e.target) || document.querySelector("dialog[open]")) return
    const mod = e.ctrlKey || e.metaKey
    const k = e.key
    if (mod && k.toLowerCase() === "z") {
      e.preventDefault()
      return e.shiftKey ? this.redo() : this.undo()
    }
    if (mod && k.toLowerCase() === "y") return e.preventDefault(), this.redo()
    if (mod && k.toLowerCase() === "a") return e.preventDefault(), this.act("all")
    if (mod && k.toLowerCase() === "d") return e.preventDefault(), this.duplicate()
    if (mod && k.toLowerCase() === "s") return e.preventDefault(), this.cb.onsave?.()
    if (mod) return
    if (k === " " && !this.space) {
      this.space = true
      this.root.classList.add("panning")
      return e.preventDefault()
    }
    if (k === "Delete" || k === "Backspace") return e.preventDefault(), this.deleteSelection()
    if (k === "Escape") return this.select([])
    if (k === "Enter" || k === "F2") return e.preventDefault(), this.editSelected()
    if (k === "Tab" && this.root.contains(document.activeElement) && this.tabTo(e.shiftKey)) return e.preventDefault()
    if (k === "+" || k === "=") return this.zoom("in")
    if (k === "-" || k === "_") return this.zoom("out")
    if (k === "0") return this.zoom("reset")
    if (k === "1") return this.zoom("fit")
    if (k === "2") return this.zoom("selection")
    if (k === "m" || k === "M") return this.toggleMinimap()
    if (k === "?") return this.cb.onhelp?.()
    const arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}
    if (arrows[k]) {
      e.preventDefault()
      const step = e.shiftKey ? GRID : 1
      const [dx, dy] = arrows[k]
      const nodes = this.doc.nodes.filter(n => this.sel.has(n.id))
      const msgs = this.doc.edges.filter(ed => this.sel.has(ed.id) && ed.y != null)
      if (!nodes.length && !msgs.length) {
        this.view.x -= dx * 40
        this.view.y -= dy * 40
        return this.applyView()
      }
      this.change(() => {
        for (const n of nodes) (n.x += dx * step), (n.y += dy * step)
        for (const m of msgs) m.y += dy * (e.shiftKey ? MSG_GRID : 1)
        for (const ed of this.doc.edges) {
          if (ed.points && nodes.some(n => n.id === ed.from) && nodes.some(n => n.id === ed.to)) ed.points = ed.points.map(([x, y]) => [x + dx * step, y + dy * step])
        }
      }, "nudge")
    }
  }

  deleteSelection() {
    if (!this.sel.size) return
    this.change(() => {
      const gone = this.sel
      this.doc.nodes = this.doc.nodes.filter(n => !gone.has(n.id))
      const ids = new Set(this.doc.nodes.map(n => n.id))
      this.doc.edges = this.doc.edges.filter(ed => !gone.has(ed.id) && ids.has(ed.from) && ids.has(ed.to))
      this.sel = new Set()
    })
  }

  // What is selected, with the connectors between selected nodes.
  selection() {
    const nodes = this.doc.nodes.filter(n => this.sel.has(n.id))
    const ids = new Set(nodes.map(n => n.id))
    const edges = this.doc.edges.filter(ed => ids.has(ed.from) && ids.has(ed.to) && (this.sel.has(ed.id) || !this.doc.edges.some(x => this.sel.has(x.id)) || true))
    return {nodes: structuredClone(nodes), edges: structuredClone(edges)}
  }

  copy(e, cut = false) {
    if (!this.doc || this.editing || typing(document.activeElement) || !this.sel.size) return
    const data = this.selection()
    if (!data.nodes.length) return
    this.clipboard = data
    this.pasteCount = 0
    e.clipboardData.setData("text/plain", JSON.stringify({umlx: 1, type: this.doc.type, ...data}, null, 2))
    e.preventDefault()
    if (cut) this.deleteSelection()
  }

  paste(e) {
    if (!this.doc || this.editing || typing(document.activeElement)) return
    let data = null
    try {
      const parsed = JSON.parse(e.clipboardData.getData("text/plain"))
      if (parsed?.umlx && Array.isArray(parsed.nodes)) data = parsed
    } catch {}
    data ||= this.clipboard
    if (!data) return
    e.preventDefault()
    this.pasteData(data)
  }

  // Copies of `data`'s nodes and edges, with new ids: offset, or at `at`.
  pasteData(data, at) {
    this.pasteCount = (this.pasteCount || 0) + 1
    const map = new Map()
    const nodes = structuredClone(data.nodes)
    const edges = structuredClone(data.edges || [])
    let dx = GRID * 2 * this.pasteCount
    let dy = GRID * 2 * this.pasteCount
    if (at && nodes.length) {
      dx = snap(at.x - Math.min(...nodes.map(n => n.x)))
      dy = snap(at.y - Math.min(...nodes.map(n => n.y)))
    }
    this.change(() => {
      for (const n of nodes) {
        const id = uid(this.doc, n.kind[0])
        map.set(n.id, id)
        n.id = id
        n.x += dx
        if (!(this.doc.type === "sequence" && n.kind === "lifeline")) n.y += dy
        this.doc.nodes.push(n)
      }
      for (const ed of edges) {
        if (!map.has(ed.from) || !map.has(ed.to)) continue
        ed.id = uid(this.doc, "e")
        ed.from = map.get(ed.from)
        ed.to = map.get(ed.to)
        if (ed.points) ed.points = ed.points.map(([x, y]) => [x + dx, y + dy])
        if (ed.y != null) ed.y += dy
        this.doc.edges.push(ed)
      }
      this.sel = new Set([...map.values()])
    })
  }

  duplicate() {
    const data = this.selection()
    if (!data.nodes.length) return
    this.pasteCount = 0
    this.pasteData(data)
  }

  // Lines up the selected nodes: left, center, right, top, middle, bottom, or spreads
  // them evenly (hspace, vspace).
  align(how) {
    const nodes = this.doc.nodes.filter(n => this.sel.has(n.id))
    if (nodes.length < 2) return
    const B = new Map(nodes.map(n => [n.id, boxOf(n)]))
    const xs = nodes.map(n => B.get(n.id))
    const minX = Math.min(...xs.map(b => b.x))
    const maxX = Math.max(...xs.map(b => b.x + b.w))
    const minY = Math.min(...xs.map(b => b.y))
    const maxY = Math.max(...xs.map(b => b.y + b.h))
    this.change(() => {
      for (const n of nodes) {
        const b = B.get(n.id)
        if (how === "left") n.x = minX
        if (how === "right") n.x = maxX - b.w
        if (how === "center") n.x = snap((minX + maxX) / 2 - b.w / 2)
        if (how === "top") n.y = minY
        if (how === "bottom") n.y = maxY - b.h
        if (how === "middle") n.y = snap((minY + maxY) / 2 - b.h / 2)
      }
      if (how === "hspace" || how === "vspace") {
        const h = how === "hspace"
        const sorted = [...nodes].sort((a, b) => (h ? a.x - b.x : a.y - b.y))
        const total = sorted.reduce((s, n) => s + (h ? B.get(n.id).w : B.get(n.id).h), 0)
        const gap = ((h ? maxX - minX : maxY - minY) - total) / (sorted.length - 1)
        let at = h ? minX : minY
        for (const n of sorted) {
          if (h) n.x = Math.round(at)
          else n.y = Math.round(at)
          at += (h ? B.get(n.id).w : B.get(n.id).h) + gap
        }
      }
    })
  }

  // --- Minimap --------------------------------------------------------------------------------

  toggleMinimap() {
    this.minimap = !this.minimap
    localStorage.setItem("umlx.minimap", this.minimap ? "1" : "0")
    this.root.querySelector("#minimap").hidden = !this.minimap
    this.root.querySelector("#minimap-toggle").setAttribute("aria-pressed", this.minimap)
    this.drawMinimap()
  }

  setUpMinimap() {
    const mm = this.root.querySelector("#minimap-svg")
    mm.addEventListener("pointerdown", e => {
      e.preventDefault()
      e.stopPropagation()
      const go = ev => {
        if (!this.mm) return
        const rect = mm.getBoundingClientRect()
        const {x, y, s} = this.mm
        const wx = x + (ev.clientX - rect.left) / s
        const wy = y + (ev.clientY - rect.top) / s
        const {width, height} = this.root.getBoundingClientRect()
        this.view.x = width / 2 - wx * this.view.k
        this.view.y = height / 2 - wy * this.view.k
        this.applyView()
      }
      go(e)
      this.track(go, () => {})
    })
  }

  drawMinimap() {
    if (!this.minimap || !this.doc || !this.L) return
    const mm = this.root.querySelector("#minimap-svg")
    const {width: W, height: H} = this.root.getBoundingClientRect()
    const view = {x: -this.view.x / this.view.k, y: -this.view.y / this.view.k, w: W / this.view.k, h: H / this.view.k}
    const c = this.bounds() || view
    const x = Math.min(c.x, view.x)
    const y = Math.min(c.y, view.y)
    const w = Math.max(c.x + c.w, view.x + view.w) - x
    const h = Math.max(c.y + c.h, view.y + view.h) - y
    const mw = mm.clientWidth || 192
    const mh = mm.clientHeight || 128
    const s = Math.min(mw / w, mh / h)
    const ox = x - (mw / s - w) / 2
    const oy = y - (mh / s - h) / 2
    this.mm = {x: ox, y: oy, s}
    let out = ""
    for (const n of this.doc.nodes) {
      const b = this.L.boxes.get(n.id)
      out += `<rect class="${isFrame(n) ? "mm-frame" : "mm-node"}" x="${r(b.x)}" y="${r(b.y)}" width="${r(b.w)}" height="${r(b.h)}" rx="3"/>`
    }
    out += `<rect class="mm-view" x="${r(view.x)}" y="${r(view.y)}" width="${r(view.w)}" height="${r(view.h)}"/>`
    mm.setAttribute("viewBox", `${r(ox)} ${r(oy)} ${r(mw / s)} ${r(mh / s)}`)
    mm.innerHTML = out
  }
}

export {TYPES, icon}
