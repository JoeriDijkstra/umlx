// The panel on the right (bedrock's Layouts.panel): what is selected, and its fields.
// With nothing selected, the diagram itself.

import {EDGE_KINDS, FRAGMENT_OPERATORS, LIFELINE_SHAPES, NODE_KINDS, sizeOf} from "./model.js"
import {edgePreview, esc} from "./render.js"
import {icon} from "./icons.js"
import {Entries, listHTML, listKind, parse} from "./entries.js"

const MULTIPLICITIES = ["1", "0..1", "*", "0..*", "1..*"]

export class Inspector {
  constructor(panel, editor, app) {
    this.panel = panel
    this.editor = editor
    this.app = app
    panel.addEventListener("input", e => this.input(e))
    panel.addEventListener("change", e => this.input(e, true))
    panel.addEventListener("click", e => this.click(e))
    this.lists = {}
    this.entries = new Entries(panel, () => this.lists, (field, typing) => this.commitList(field, typing))
  }

  // Rebuilt when the selection changes, or the document under it; not while a field
  // in it is being typed in (that would take the focus away).
  update(ids) {
    const key = ids.join(",")
    if (key === this.key && this.committing) return
    if (key === this.key && this.panel.contains(document.activeElement) && document.activeElement !== document.body) return
    this.key = key
    const ed = this.editor
    if (!ed.doc) return
    const nodes = ids.map(id => ed.node(id)).filter(Boolean)
    const edges = ids.map(id => ed.edge(id)).filter(Boolean)
    if (nodes.length + edges.length > 1) this.panel.innerHTML = this.multi(nodes, edges)
    else if (nodes.length) this.panel.innerHTML = this.nodePanel(nodes[0])
    else if (edges.length) this.panel.innerHTML = this.edgePanel(edges[0])
    else this.panel.innerHTML = this.docPanel()
  }

  head(title, actions = "") {
    return `<div class="panel-head"><h2 class="heading">${esc(title)}</h2>${actions}</div>`
  }

  trash(label) {
    return `<button class="panel-icon danger" data-action="delete" title="${label}" aria-label="${label}">${icon("trash", "icon-sm")}</button>`
  }

  field(label, control, help = "") {
    return `<div class="field"><label>${label}</label>${control}${help ? `<span class="help">${help}</span>` : ""}</div>`
  }

  nodePanel(n) {
    const kind = NODE_KINDS[n.kind]
    const f = kind.fields
    let body = ""
    const val = k => esc(n[k] ?? "")
    this.lists = {}
    if (n.kind === "fragment") {
      body += this.field("Operator", `<input class="input" data-field="name" value="${val("name")}" list="fragment-ops">
        <datalist id="fragment-ops">${FRAGMENT_OPERATORS.map(o => `<option value="${o}">`).join("")}</datalist>`)
      body += this.field("Guard", `<input class="input" data-field="text" value="${val("text")}" placeholder="[condition]">`)
    } else {
      if (f.includes("name")) {
        const multiline = ["usecase", "action", "state", "component", "node", "database", "actor", "lifeline", "class", "interface", "enum"].includes(n.kind)
        body += this.field(
          "Name",
          multiline
            ? `<textarea class="textarea" data-field="name" rows="1" style="min-height:2rem;font-family:inherit;font-size:13px">${val("name")}</textarea>`
            : `<input class="input" data-field="name" value="${val("name")}">`,
          ""
        )
      }
      if (f.includes("stereotype")) body += this.field("Stereotype", `<input class="input" data-field="stereotype" value="${val("stereotype")}" placeholder="e.g. entity, service">`)
      if (f.includes("abstract")) body += `<label class="check"><input type="checkbox" class="checkbox" data-field="abstract" ${n.abstract ? "checked" : ""}> Abstract</label>`
      if (f.includes("shape")) {
        body += this.field("Drawn as", `<select class="select" data-field="shape">${LIFELINE_SHAPES.map(s => `<option ${n.shape === s ? "selected" : ""}>${s}</option>`).join("")}</select>`)
      }
      if (f.includes("attributes")) body += this.listField(n, "attributes", kind.attributesLabel || "Attributes")
      if (f.includes("methods")) body += this.listField(n, "methods", "Operations")
      if (f.includes("text")) body += this.field("Text", `<textarea class="textarea" data-field="text" rows="4" style="font-family:inherit;font-size:13px">${val("text")}</textarea>`)
    }
    const s = sizeOf(n)
    body += `<hr><div class="stats"><dt>Position</dt><dd>${Math.round(n.x)}, ${Math.round(n.y)}</dd><dt>Size</dt><dd>${Math.round(s.w)} × ${Math.round(s.h)}${
      n.w || n.h ? ` <button class="btn btn-ghost btn-xs" data-action="fit-size" style="height:1.25rem">Fit to text</button>` : ""
    }</dd></div>`
    return this.head(kind.label, this.trash(`Delete ${kind.label.toLowerCase()}`)) + `<div class="panel-body">${body}</div>`
  }

  // Attributes, operations, enum values, activities: a list of rows, or (switched in
  // its header, and remembered) one line each in a text box.
  listField(n, field, label) {
    const kind = listKind(n.kind, field)
    const items = [...(n[field] || [])]
    this.lists[field] = {kind, items}
    const asText = localStorage.getItem("umlx.listsAsText") === "1"
    const toggle = `<button type="button" class="field-link" data-action="list-text" aria-pressed="${asText}">${asText ? "Edit as list" : "Edit as text"}</button>`
    const help = asText
      ? kind.members
        ? `One per line. ${field === "methods" ? "+ name(arg: Type): Result" : "- name: Type"}; {static} underlines${field === "methods" ? ", {abstract} italicises" : ""}.`
        : "One per line."
      : Object.keys(this.lists).length === 1
        ? `<span class="kbd">Enter</span> adds a row; drag the grip or press <span class="kbd">Alt</span> <span class="kbd">↑</span><span class="kbd">↓</span> to reorder.`
        : ""
    const control = asText
      ? `<textarea class="textarea" data-field="${field}" rows="${Math.max(3, Math.min(10, items.length + 1))}">${esc(items.join("\n"))}</textarea>`
      : listHTML(field, kind, items)
    return `<div class="field list-field"><div class="field-head"><label>${esc(label)}${items.length ? ` <span class="count">${items.length}</span>` : ""}</label>${toggle}</div>${control}${help ? `<span class="help">${help}</span>` : ""}</div>`
  }

  commitList(field, typing) {
    const n = this.editor.node(this.key)
    const list = this.lists[field]
    if (!n || !list) return
    const keep = list.kind.members ? s => parse(s).rest.trim() : s => s.trim()
    this.committing = true
    try {
      this.editor.change(() => (n[field] = list.items.filter(keep).map(s => s.trimEnd())), typing ? `${this.key}:${field}` : undefined)
    } finally {
      this.committing = false
    }
    const count = this.panel.querySelector(`.entries[data-list="${field}"]`)?.closest(".field")?.querySelector("label")
    if (count) {
      const c = n[field].length
      count.innerHTML = `${esc(count.firstChild.textContent.trim())}${c ? ` <span class="count">${c}</span>` : ""}`
    }
  }

  edgePanel(e) {
    const ed = this.editor
    const kinds = ed.type.edges.includes(e.kind) ? ed.type.edges : [e.kind, ...ed.type.edges]
    const from = ed.node(e.from)
    const to = ed.node(e.to)
    const seq = ed.doc.type === "sequence"
    let body = this.field(
      "Kind",
      `<div class="choices" role="radiogroup">${kinds
        .map(k => `<button class="choice" role="radio" data-kind="${k}" aria-checked="${k === e.kind}">${edgePreview(k)}<span>${esc(EDGE_KINDS[k].label)}</span></button>`)
        .join("")}</div>`
    )
    body += this.field(seq ? "Message" : "Label", `<input class="input" data-field="label" value="${esc(e.label || "")}" placeholder="${seq ? "e.g. getOrder(id)" : seq ? "" : "optional"}">`)
    if (!seq && ["class", "usecase", "component"].includes(ed.doc.type)) {
      body += `<div class="row">${this.field(`At ${esc(from?.name || "start")}`, `<input class="input" data-field="fromLabel" value="${esc(e.fromLabel || "")}" list="mults" placeholder="e.g. 1">`)}${this.field(
        `At ${esc(to?.name || "end")}`,
        `<input class="input" data-field="toLabel" value="${esc(e.toLabel || "")}" list="mults" placeholder="e.g. 0..*">`
      )}</div><datalist id="mults">${MULTIPLICITIES.map(m => `<option value="${m}">`).join("")}</datalist>`
    }
    body += `<div class="stats"><dt>From</dt><dd>${esc(nameOf(from))}</dd><dt>To</dt><dd>${esc(nameOf(to))}</dd></div>`
    body += `<div class="row"><button class="btn btn-xs" data-action="reverse">${icon("arrow-path", "icon-xs")} Reverse</button>${
      e.points?.length ? `<button class="btn btn-xs" data-action="straighten">Reset route</button>` : ""
    }</div>`
    if (!seq) body += `<span class="field"><span class="help">Drag a segment to bend the line; drag an end to attach it elsewhere.</span></span>`
    return this.head(seq ? "Message" : "Connector", this.trash("Delete connector")) + `<div class="panel-body">${body}</div>`
  }

  multi(nodes, edges) {
    const btn = (how, label, svg) => `<button class="btn btn-ghost btn-xs btn-square" data-align="${how}" title="${label}" aria-label="${label}">${svg}</button>`
    const g = d => `<svg class="icon-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${d}</svg>`
    let body = `<p class="text-muted" style="margin:0">${nodes.length} shape${nodes.length === 1 ? "" : "s"}${edges.length ? `, ${edges.length} connector${edges.length === 1 ? "" : "s"}` : ""}</p>`
    if (nodes.length > 1) {
      body += this.field(
        "Align",
        `<div class="align">
          ${btn("left", "Align left", g('<path d="M2 1v14"/><rect x="4" y="3" width="9" height="3" rx=".5"/><rect x="4" y="10" width="6" height="3" rx=".5"/>'))}
          ${btn("center", "Align centres", g('<path d="M8 1v14"/><rect x="3" y="3" width="10" height="3" rx=".5"/><rect x="5" y="10" width="6" height="3" rx=".5"/>'))}
          ${btn("right", "Align right", g('<path d="M14 1v14"/><rect x="3" y="3" width="9" height="3" rx=".5"/><rect x="6" y="10" width="6" height="3" rx=".5"/>'))}
          ${btn("top", "Align top", g('<path d="M1 2h14"/><rect x="3" y="4" width="3" height="9" rx=".5"/><rect x="10" y="4" width="3" height="6" rx=".5"/>'))}
          ${btn("middle", "Align middles", g('<path d="M1 8h14"/><rect x="3" y="3" width="3" height="10" rx=".5"/><rect x="10" y="5" width="3" height="6" rx=".5"/>'))}
          ${btn("bottom", "Align bottom", g('<path d="M1 14h14"/><rect x="3" y="3" width="3" height="9" rx=".5"/><rect x="10" y="6" width="3" height="6" rx=".5"/>'))}
          ${nodes.length > 2 ? btn("hspace", "Space evenly across", g('<path d="M1 2v12M15 2v12"/><rect x="6" y="4" width="4" height="8" rx=".5"/>')) : ""}
          ${nodes.length > 2 ? btn("vspace", "Space evenly down", g('<path d="M2 1h12M2 15h12"/><rect x="4" y="6" width="8" height="4" rx=".5"/>')) : ""}
        </div>`
      )
    }
    if (edges.length && !nodes.length) {
      const kinds = this.editor.type.edges
      body += this.field(
        "Kind",
        `<div class="choices">${kinds.map(k => `<button class="choice" data-kind="${k}" aria-checked="${edges.every(e => e.kind === k)}">${edgePreview(k)}<span>${esc(EDGE_KINDS[k].label)}</span></button>`).join("")}</div>`
      )
    }
    return this.head("Selection", this.trash("Delete selection")) + `<div class="panel-body">${body}</div>`
  }

  docPanel() {
    const ed = this.editor
    const d = ed.doc
    const kinds = {}
    for (const n of d.nodes) kinds[n.kind] = (kinds[n.kind] || 0) + 1
    const counts = Object.entries(kinds)
      .map(([k, c]) => `<dt>${esc(NODE_KINDS[k].label)}</dt><dd>${c}</dd>`)
      .join("")
    const body = `
      ${this.field("Name", `<input class="input" data-doc="name" value="${esc(d.name)}">`)}
      <div class="stats"><dt>Kind</dt><dd>${esc(ed.type.label)}</dd><dt>File</dt><dd class="select-text" style="word-break:break-all">${esc(this.app.path || "")}</dd>
      ${counts}<dt>Connectors</dt><dd>${d.edges.length}</dd></div>
      <hr>
      <div class="field"><span class="label">Tips</span>
      <span class="help">Drag a shape from the left, or double-click the canvas. ${
        d.type === "sequence" ? "Drag from one lifeline to another to add a message; drag a message up or down to reorder." : "Hover a shape and drag one of its dots to another to connect them."
      } Double-click text to edit it. Press <span class="kbd">?</span> for all shortcuts.</span></div>`
    return this.head("Diagram") + `<div class="panel-body">${body}</div>`
  }

  input(e, final = false) {
    const ed = this.editor
    const t = e.target
    if (t.dataset.doc === "name") {
      if (final) this.app.rename(t.value)
      return
    }
    const field = t.dataset.field
    if (!field) return
    const id = this.key
    const target = ed.node(id) || ed.edge(id)
    if (!target) return
    // Text fields save as they're typed (one undo step for the whole edit); the
    // checkbox and select once.
    if (!final && (t.type === "checkbox" || t.tagName === "SELECT")) return
    if (final && t.type !== "checkbox" && t.tagName !== "SELECT") return
    ed.change(() => {
      if (field === "attributes" || field === "methods") target[field] = t.value.split("\n").map(s => s.trimEnd()).filter(Boolean)
      else if (t.type === "checkbox") t.checked ? (target[field] = true) : delete target[field]
      else if (t.value === "" && field !== "name") delete target[field]
      else target[field] = t.value
    }, `${id}:${field}`)
  }

  click(e) {
    const ed = this.editor
    const action = e.target.closest("[data-action]")?.dataset.action
    const kind = e.target.closest("[data-kind]")?.dataset.kind
    const align = e.target.closest("[data-align]")?.dataset.align
    if (action === "delete") ed.deleteSelection()
    if (action === "list-text") {
      localStorage.setItem("umlx.listsAsText", localStorage.getItem("umlx.listsAsText") === "1" ? "0" : "1")
      this.key = null
      this.update([...ed.sel])
    }
    if (action === "reverse") ed.act("reverse")
    if (action === "straighten") ed.act("straighten")
    if (action === "fit-size") {
      const n = ed.node(this.key)
      if (n) ed.change(() => (delete n.w, delete n.h))
    }
    if (kind) {
      this.key = null
      ed.act("kind", kind)
    }
    if (align) ed.align(align)
  }
}

function nameOf(n) {
  if (!n) return "?"
  return n.name || NODE_KINDS[n.kind]?.label || n.kind
}
