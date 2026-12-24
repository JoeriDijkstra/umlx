// The list editor for a shape's attributes, operations, enum values and state activities:
// one row per line, to type in, reorder (drag the grip, or Alt+↑/↓) and delete.
//
// For classes and interfaces a row is split into its parts: the visibility (+ - # ~), the
// text, and {static} / {abstract}, which are kept in the line as markers:
//
//   "- {static} count: int"   "+ {abstract} area(): float"

import {esc} from "./render.js"
import {icon} from "./icons.js"

export const VISIBILITY = [
  ["+", "Public"],
  ["-", "Private"],
  ["#", "Protected"],
  ["~", "Package"],
  ["", "None"],
]

export function parse(line) {
  let rest = line.trim()
  const st = /\{static\}/.test(rest) || /^static\s/.test(rest)
  const ab = /\{abstract\}/.test(rest)
  rest = rest.replace(/\s*\{(static|abstract)\}\s*/g, " ").trim()
  const m = /^([+\-#~])\s*/.exec(rest)
  const vis = m ? m[1] : ""
  if (m) rest = rest.slice(m[0].length)
  // "static" written out in front, after the visibility.
  const st2 = /^static\s+/.exec(rest)
  if (st2) rest = rest.slice(st2[0].length)
  return {vis, st: st || !!st2, ab, rest}
}

export function format({vis, st, ab, rest}) {
  return [vis, st && "{static}", ab && "{abstract}", rest].filter(Boolean).join(" ")
}

// What a list is for, by shape and field.
export function listKind(nodeKind, field) {
  const members = nodeKind === "class" || nodeKind === "interface"
  return {
    members,
    flags: members ? (field === "methods" ? ["static", "abstract"] : ["static"]) : [],
    fresh: members ? (field === "methods" ? "+" : "-") : "",
    placeholder:
      field === "methods" ? "name(arg: Type): Result" : nodeKind === "enum" ? "VALUE" : nodeKind === "state" ? "entry / action" : "name: Type",
    noun: field === "methods" ? "operation" : nodeKind === "enum" ? "value" : nodeKind === "state" ? "activity" : "attribute",
  }
}

const GRIP = `<svg viewBox="0 0 8 14" width="8" height="14" fill="currentColor"><circle cx="2" cy="2" r="1.1"/><circle cx="6" cy="2" r="1.1"/><circle cx="2" cy="7" r="1.1"/><circle cx="6" cy="7" r="1.1"/><circle cx="2" cy="12" r="1.1"/><circle cx="6" cy="12" r="1.1"/></svg>`

export function rowHTML(kind, line, i) {
  const p = kind.members ? parse(line) : {rest: line}
  const vis = kind.members
    ? `<button type="button" class="entry-vis" data-vis title="Visibility: ${VISIBILITY.find(v => v[0] === p.vis)[1]}" aria-label="Visibility: ${
        VISIBILITY.find(v => v[0] === p.vis)[1]
      }" aria-haspopup="menu">${p.vis === "-" ? "−" : esc(p.vis) || "·"}</button>`
    : ""
  const flags = kind.flags
    .map(f => {
      const on = !!p[f === "static" ? "st" : "ab"]
      const label = f === "static" ? "Static (underlined)" : "Abstract (italic)"
      return `<button type="button" class="entry-flag ${f}" data-flag="${f}" aria-pressed="${on}" title="${label}" aria-label="${label}">${f === "static" ? "S" : "A"}</button>`
    })
    .join("")
  return `<li class="entry" data-i="${i}">
    <span class="entry-grip" data-grip title="Drag to reorder, or Alt+↑/↓">${GRIP}</span>${vis}
    <input class="entry-input${p.st ? " st" : ""}${p.ab ? " ab" : ""}" data-entry value="${esc(p.rest)}" placeholder="${esc(kind.placeholder)}" spellcheck="false" aria-label="${kind.noun} ${i + 1}" title="Enter: new row · Backspace on an empty row: remove">
    ${flags}<button type="button" class="entry-del" data-entry-del title="Remove" aria-label="Remove ${kind.noun}">${icon("x-mark", "icon-xs")}</button>
  </li>`
}

export function listHTML(field, kind, items) {
  return `<ul class="entries" data-list="${field}">${items.map((l, i) => rowHTML(kind, l, i)).join("")}</ul>
    <button type="button" class="entry-empty" data-entry-add="${field}">No ${kind.noun === "activity" ? "activities" : kind.noun + "s"} yet. <span>Add one</span></button>`
}

// The events of every list in `panel`. `lists()` gives the panel's current lists
// ({field: {kind, items}}); `commit(field)` writes one back to the document.
export class Entries {
  constructor(panel, lists, commit) {
    this.panel = panel
    this.lists = lists
    this.commit = commit
    this.menu = document.createElement("div")
    this.menu.className = "menu-pop entry-menu"
    this.menu.popover = "auto"
    this.menu.setAttribute("role", "menu")
    document.body.append(this.menu)
    this.menu.addEventListener("click", e => this.pickVis(e))
    this.menu.addEventListener("keydown", e => this.menuKey(e))
    panel.addEventListener("input", e => this.input(e))
    panel.addEventListener("click", e => this.click(e))
    panel.addEventListener("keydown", e => this.keydown(e))
    panel.addEventListener("paste", e => this.paste(e))
    panel.addEventListener("pointerdown", e => this.grab(e))
  }

  at(el) {
    const li = el.closest(".entry")
    const ul = el.closest(".entries")
    if (!li || !ul) return null
    const field = ul.dataset.list
    return {li, ul, field, i: +li.dataset.i, list: this.lists()[field]}
  }

  // Re-draws one list, then puts the caret in row `focus` (at `caret`, or the end).
  redraw(field, focus = null, caret = null) {
    const ul = this.panel.querySelector(`.entries[data-list="${field}"]`)
    const {kind, items} = this.lists()[field]
    ul.innerHTML = items.map((l, i) => rowHTML(kind, l, i)).join("")
    if (focus == null) return
    const input = ul.querySelectorAll("[data-entry]")[Math.max(0, Math.min(focus, items.length - 1))]
    if (!input) return
    input.focus()
    const c = caret ?? input.value.length
    input.setSelectionRange(c, c)
  }

  update(field, i, fn, focus = i) {
    const {kind, items} = this.lists()[field]
    const p = kind.members ? parse(items[i] ?? "") : {rest: items[i] ?? ""}
    fn(p)
    items[i] = kind.members ? format(p) : p.rest
    this.commit(field)
    return focus
  }

  input(e) {
    const t = e.target
    if (!("entry" in t.dataset)) return
    const h = this.at(t)
    if (!h) return
    const {kind, items} = h.list
    // Typing a visibility in front of the text sets the visibility.
    const typed = /^([+\-#~])\s/.exec(t.value)
    if (kind.members && typed) {
      const p = parse(items[h.i] ?? "")
      p.vis = typed[1]
      p.rest = t.value.slice(typed[0].length)
      items[h.i] = format(p)
      this.commit(h.field, true)
      return this.redraw(h.field, h.i, 0)
    }
    if (kind.members) {
      const p = parse(items[h.i] ?? "")
      p.rest = t.value
      items[h.i] = format(p)
    } else items[h.i] = t.value
    this.commit(h.field, true)
  }

  add(field, at, line) {
    const {kind, items} = this.lists()[field]
    items.splice(at, 0, line ?? kind.fresh)
    this.commit(field)
    this.redraw(field, at)
  }

  remove(field, i, focus = i - 1) {
    const {items} = this.lists()[field]
    items.splice(i, 1)
    this.commit(field)
    if (items.length) this.redraw(field, Math.max(0, focus))
    else this.redraw(field), this.panel.querySelector(`[data-entry-add="${field}"]`)?.focus()
  }

  move(field, from, to) {
    const {items} = this.lists()[field]
    if (to < 0 || to >= items.length || from === to) return
    const [x] = items.splice(from, 1)
    items.splice(to, 0, x)
    this.commit(field)
  }

  click(e) {
    const add = e.target.closest("[data-entry-add]")
    if (add) return this.add(add.dataset.entryAdd, this.lists()[add.dataset.entryAdd].items.length)
    const h = this.at(e.target)
    if (!h) return
    if (e.target.closest("[data-entry-del]")) return this.remove(h.field, h.i, h.i)
    const flag = e.target.closest("[data-flag]")?.dataset.flag
    if (flag) {
      this.update(h.field, h.i, p => (flag === "static" ? (p.st = !p.st) : (p.ab = !p.ab)))
      this.redraw(h.field)
      this.panel.querySelector(`.entries[data-list="${h.field}"] .entry[data-i="${h.i}"] [data-flag="${flag}"]`)?.focus()
      return
    }
    const vis = e.target.closest("[data-vis]")
    if (vis) this.openVis(vis, h)
  }

  openVis(button, h) {
    const current = parse(h.list.items[h.i] ?? "").vis
    this.menu.innerHTML = VISIBILITY.map(
      ([v, name]) =>
        `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${v === current}" data-set-vis="${v}"><span class="entry-vis-sym">${v === "-" ? "−" : v || "·"}</span>${name}</button>`
    ).join("")
    this.target = {field: h.field, i: h.i}
    this.menu.showPopover()
    const b = button.getBoundingClientRect()
    const m = this.menu.getBoundingClientRect()
    this.menu.style.left = `${Math.min(b.left, innerWidth - m.width - 8)}px`
    this.menu.style.top = `${b.bottom + m.height + 4 > innerHeight ? b.top - m.height - 4 : b.bottom + 4}px`
    ;(this.menu.querySelector('[aria-checked="true"]') || this.menu.firstElementChild).focus()
  }

  pickVis(e) {
    const b = e.target.closest("[data-set-vis]")
    if (!b || !this.target) return
    const {field, i} = this.target
    this.menu.hidePopover()
    this.update(field, i, p => (p.vis = b.dataset.setVis))
    this.redraw(field, i)
  }

  menuKey(e) {
    const items = [...this.menu.querySelectorAll(".menu-item")]
    const at = items.indexOf(document.activeElement)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus()
    }
    // A key that is a visibility picks it.
    const v = VISIBILITY.find(([s]) => s && s === e.key)
    if (v) e.preventDefault(), this.menu.querySelector(`[data-set-vis="${v[0]}"]`).click()
  }

  keydown(e) {
    const t = e.target
    if (!("entry" in t.dataset)) return
    const h = this.at(t)
    if (!h) return
    const n = h.list.items.length
    const {selectionStart: s, selectionEnd: end, value} = t
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault()
      // Splits the line at the caret, like a text editor would.
      if (s < value.length && s > 0) {
        const tail = value.slice(end)
        this.update(h.field, h.i, p => (p.rest = value.slice(0, s)))
        const {kind} = h.list
        return this.add(h.field, h.i + 1, kind.members ? format({...parse(kind.fresh), rest: tail}) : tail)
      }
      return this.add(h.field, s === 0 && value ? h.i : h.i + 1)
    }
    if (e.key === "Backspace" && value === "" && !e.repeat) {
      e.preventDefault()
      return this.remove(h.field, h.i)
    }
    if (e.key === "Delete" && value === "" && n > 1) {
      e.preventDefault()
      return this.remove(h.field, h.i, h.i)
    }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault()
      const to = h.i + (e.key === "ArrowUp" ? -1 : 1)
      if (to < 0 || to >= n) return
      this.move(h.field, h.i, to)
      return this.redraw(h.field, to, s)
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const to = h.i + (e.key === "ArrowUp" ? -1 : 1)
      if (to < 0 || to >= n) return
      e.preventDefault()
      const next = h.ul.querySelectorAll("[data-entry]")[to]
      next.focus()
      next.setSelectionRange(Math.min(s, next.value.length), Math.min(s, next.value.length))
    }
  }

  // Pasting several lines makes a row of each.
  paste(e) {
    const t = e.target
    if (!("entry" in t.dataset)) return
    const text = e.clipboardData?.getData("text/plain") || ""
    const lines = text.split(/\r?\n/).filter(l => l.trim())
    if (lines.length < 2) return
    e.preventDefault()
    const h = this.at(t)
    const {kind, items} = h.list
    const before = t.value.slice(0, t.selectionStart) + t.value.slice(t.selectionEnd)
    const rows = lines.map(l => (kind.members && !/^[+\-#~]/.test(l.trim()) ? format({...parse(kind.fresh), rest: l.trim()}) : l.trim()))
    if (before.trim()) items.splice(h.i + 1, 0, ...rows)
    else items.splice(h.i, 1, ...rows)
    this.commit(h.field)
    this.redraw(h.field, h.i + (before.trim() ? rows.length : rows.length - 1))
  }

  // Dragging a row by its grip: the row follows the pointer, the others make room.
  grab(e) {
    const grip = e.target.closest("[data-grip]")
    if (!grip || e.button !== 0) return
    const h = this.at(grip)
    if (!h) return
    e.preventDefault()
    const rows = [...h.ul.children]
    const tops = rows.map(r => r.getBoundingClientRect().top)
    const height = h.li.getBoundingClientRect().height
    const step = rows.length > 1 ? tops[1] - tops[0] : height
    const y0 = e.clientY
    let to = h.i
    h.ul.classList.add("sorting")
    h.li.classList.add("dragging")
    grip.setPointerCapture(e.pointerId)
    const move = ev => {
      const dy = Math.max(tops[0] - tops[h.i], Math.min(tops[rows.length - 1] - tops[h.i], ev.clientY - y0))
      h.li.style.transform = `translateY(${dy}px)`
      to = Math.max(0, Math.min(rows.length - 1, h.i + Math.round(dy / step)))
      rows.forEach((r, j) => {
        if (j === h.i) return
        const shift = j > h.i && j <= to ? -step : j < h.i && j >= to ? step : 0
        r.style.transform = shift ? `translateY(${shift}px)` : ""
      })
    }
    const up = () => {
      grip.removeEventListener("pointermove", move)
      grip.removeEventListener("pointerup", up)
      grip.removeEventListener("pointercancel", up)
      h.ul.classList.remove("sorting")
      this.move(h.field, h.i, to)
      this.redraw(h.field)
      const row = h.ul.children[to]
      row?.classList.add("dropped")
      row?.querySelector("[data-entry]")?.focus()
      setTimeout(() => row?.classList.remove("dropped"), 400)
    }
    grip.addEventListener("pointermove", move)
    grip.addEventListener("pointerup", up)
    grip.addEventListener("pointercancel", up)
  }
}
