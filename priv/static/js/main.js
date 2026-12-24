// The app around the canvas: the list of diagram files, loading and saving them, and
// hearing about changes on disk.

import {Editor} from "./editor.js"
import {Inspector} from "./inspector.js"
import {Wizard} from "./wizard.js"
import {exportPNG, exportSVG} from "./export.js"
import {EDGE_KINDS, TYPES} from "./model.js"
import {edgePreview, esc} from "./render.js"
import {icon} from "./icons.js"

const $ = s => document.querySelector(s)
const SAVE_DELAY = 350

const app = {
  files: [],
  path: null,
  version: null,
  dirty: false,
  saving: false,
  again: false,
  conflict: false,
  written: [], // versions this tab saved: hearing of them is no news
  collapsed: new Set(JSON.parse(localStorage.getItem("umlx.collapsed") || "[]")),
}
window.umlx = app

// --- Small pieces ----------------------------------------------------------------------

function toast(text, kind = "") {
  const el = document.createElement("div")
  el.className = `toast ${kind}`
  el.innerHTML = `${icon(kind === "error" ? "exclamation-triangle" : "check", "icon-sm")}<span>${esc(text)}</span>`
  $("#toasts").append(el)
  setTimeout(() => el.remove(), kind === "error" ? 6000 : 2600)
}

// A question in a dialog; with `input`, also a value. Resolves to false, true or the value.
function ask({title, body = "", ok = "OK", danger = false, input = null}) {
  const d = $("#confirm")
  d.innerHTML = `<form method="dialog">
    <div class="modal-head"><h2>${esc(title)}</h2></div>
    <div class="modal-body">${body ? `<p style="margin:0">${body}</p>` : ""}${input != null ? `<input class="input" name="value" value="${esc(input)}" autocomplete="off" spellcheck="false">` : ""}</div>
    <div class="modal-foot"><button class="btn btn-ghost btn-sm" value="cancel">Cancel</button>
    <button class="btn ${danger ? "btn-danger" : "btn-primary"} btn-sm" value="ok">${esc(ok)}</button></div></form>`
  d.style.width = "min(28rem, calc(100vw - 2rem))"
  d.showModal()
  const field = d.querySelector("input")
  if (field) {
    field.focus()
    const dot = field.value.lastIndexOf("/")
    field.setSelectionRange(dot + 1, field.value.replace(/\.uml\.json$/, "").length)
  } else d.querySelector('[value="ok"]').focus()
  return new Promise(resolve => {
    d.addEventListener(
      "close",
      () => {
        const yes = d.returnValue === "ok"
        resolve(yes ? (field ? field.value.trim() : true) : false)
      },
      {once: true}
    )
  })
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? {"content-type": "application/json"} : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  let data = {}
  try {
    data = await res.json()
  } catch {}
  return {ok: res.ok, status: res.status, data}
}

// --- The file list -----------------------------------------------------------------------

app.refreshTree = async function () {
  const {ok, data} = await api("GET", "/api/tree")
  if (!ok) return
  app.files = data.files
  app.root = data.root
  $("#root-path").innerHTML = `<span class="dot"></span>${esc(data.root)}`
  $("#root-path").title = `Serving ${data.root}`
  renderTree()
}

function renderTree() {
  const q = $("#filter").value.trim().toLowerCase()
  const files = app.files.filter(f => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
  $("#file-count").textContent = app.files.length || ""
  if (!app.files.length) {
    $("#tree").innerHTML = `<p class="tree-empty">No diagrams here yet.</p>`
    return
  }
  if (!files.length) {
    $("#tree").innerHTML = `<p class="tree-empty">Nothing matches.</p>`
    return
  }
  let html = ""
  let folder = null
  for (const f of files) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : ""
    if (dir !== folder) {
      folder = dir
      if (dir) {
        const open = !app.collapsed.has(dir) || q
        html += `<div class="folder" data-folder="${esc(dir)}" aria-expanded="${!!open}">${icon("chevron-down-micro", "icon-xs chev")}${icon(open ? "folder-open" : "folder", "icon-sm")}<span>${esc(dir)}</span></div>`
      }
    }
    if (dir && app.collapsed.has(dir) && !q) continue
    const label = TYPES[f.type]?.label || (f.type === "broken" ? "Can't be read" : f.type)
    html += `<div class="file${f.type === "broken" ? " broken" : ""}" data-path="${esc(f.path)}" ${f.path === app.path ? 'aria-current="page"' : ""} title="${esc(f.path)} · ${esc(label)}" style="${dir ? "padding-left:1.75rem" : ""}">
      <span class="type-dot">${typeIcon(f.type)}</span><span class="name">${esc(f.name)}</span>
      <span class="actions"><button class="panel-icon" data-rename title="Rename or move the file" aria-label="Rename">${icon("pencil-square", "icon-xs")}</button>
      <button class="panel-icon danger" data-delete title="Delete" aria-label="Delete">${icon("trash", "icon-xs")}</button></span></div>`
  }
  $("#tree").innerHTML = html
}

function typeIcon(type) {
  const s = `<svg class="icon-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">`
  const d = {
    class: `<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 6h12M2 9.5h12"/>`,
    usecase: `<ellipse cx="8" cy="8" rx="6.2" ry="4"/>`,
    component: `<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><rect x="9" y="5" width="3" height="3"/>`,
    state: `<rect x="2" y="4" width="12" height="8" rx="4"/>`,
    activity: `<path d="M8 2l4 4-4 4-4-4z"/><path d="M8 10v4"/>`,
    sequence: `<path d="M4.5 2v12M11.5 2v12" stroke-dasharray="2 1.5"/><path d="M4.5 7h7M9.5 5.5L11.5 7 9.5 8.5"/>`,
  }[type] || `<path d="M4 2h5l3 3v9H4z"/>`
  return s + d + "</svg>"
}

$("#tree").addEventListener("click", async e => {
  const folder = e.target.closest("[data-folder]")
  if (folder) {
    const dir = folder.dataset.folder
    app.collapsed.has(dir) ? app.collapsed.delete(dir) : app.collapsed.add(dir)
    localStorage.setItem("umlx.collapsed", JSON.stringify([...app.collapsed]))
    return renderTree()
  }
  const file = e.target.closest("[data-path]")
  if (!file) return
  const path = file.dataset.path
  if (e.target.closest("[data-delete]")) return deleteFile(path)
  if (e.target.closest("[data-rename]")) return renameFile(path)
  open(path)
})

$("#filter").addEventListener("input", renderTree)

async function deleteFile(path) {
  const f = app.files.find(x => x.path === path)
  const yes = await ask({title: "Delete diagram?", body: `<b>${esc(f?.name || path)}</b> (${esc(path)}) is removed from disk. This can't be undone here.`, ok: "Delete", danger: true})
  if (!yes) return
  const {ok, data} = await api("DELETE", `/api/diagram?path=${encodeURIComponent(path)}`)
  if (!ok) return toast(`Could not delete: ${data.error}`, "error")
  if (path === app.path) close()
  await app.refreshTree()
  toast("Deleted")
}

async function renameFile(path) {
  const to = await ask({title: "Rename or move the file", body: "A path inside the served folder; folders are made as needed.", ok: "Rename", input: path})
  if (!to || to === path) return
  const target = to.endsWith(".uml.json") ? to : `${to.replace(/\.json$/, "")}.uml.json`
  if (path === app.path) await flush()
  const {ok, data} = await api("POST", "/api/rename", {from: path, to: target})
  if (!ok) return toast(data.error === "exists" ? "A file with that name already exists" : `Could not rename: ${data.error}`, "error")
  if (path === app.path) {
    app.path = data.path
    history.replaceState(null, "", `#${encodeURI(data.path)}`)
  }
  await app.refreshTree()
}

// --- Opening and saving ----------------------------------------------------------------------

const canvas = $("#canvas")
const editor = new Editor(canvas, {
  onchange: () => {
    app.dirty = true
    setSaveState()
    scheduleSave()
  },
  onselect: ids => inspector.update(ids),
  onhistory: (canUndo, canRedo) => {
    $("#undo").disabled = !canUndo
    $("#redo").disabled = !canRedo
  },
  onsave: () => flush(),
  onhelp: () => showHelp(),
})
const inspector = new Inspector($("#inspector"), editor, app)
const wizard = new Wizard($("#wizard"), app)

async function open(path, {keep = false} = {}) {
  if (app.path && app.path !== path) await flush()
  const {ok, data, status} = await api("GET", `/api/diagram?path=${encodeURIComponent(path)}`)
  if (!ok) {
    toast(status === 404 ? `${path} doesn't exist (any more)` : status === 422 ? `${path} isn't valid JSON: fix it in an editor, or delete it` : `Could not open ${path}`, "error")
    if (!keep) close()
    return
  }
  const same = keep && path === app.path
  app.path = data.path
  app.version = data.version
  app.dirty = false
  app.conflict = false
  $("#banner").hidden = true
  editor.load(data.doc, {keep: same})
  if (location.hash.slice(1) !== encodeURI(data.path)) history.replaceState(null, "", `#${encodeURI(data.path)}`)
  document.title = `${editor.doc.name} · umlx`
  $("#welcome").hidden = true
  $("#topbar").hidden = false
  canvas.hidden = false
  $("#inspector").hidden = false
  $("#doc-name").value = editor.doc.name
  $("#doc-type").textContent = TYPES[editor.doc.type].label
  buildEdgeKinds()
  setSaveState()
  inspector.key = null
  inspector.update([...editor.sel])
  renderTree()
}
app.open = open

function close() {
  app.path = null
  app.version = null
  app.dirty = false
  editor.doc = null
  history.replaceState(null, "", location.pathname)
  document.title = "umlx"
  $("#welcome").hidden = false
  $("#topbar").hidden = true
  canvas.hidden = true
  $("#inspector").hidden = true
  $("#banner").hidden = true
  renderTree()
}

function scheduleSave() {
  clearTimeout(app.timer)
  app.timer = setTimeout(save, SAVE_DELAY)
}

// One save at a time; changes made during one are saved right after.
async function save({force = false} = {}) {
  clearTimeout(app.timer)
  if (!app.path || !editor.doc || (!app.dirty && !force) || (app.conflict && !force)) return
  if (app.saving) return void (app.again = true)
  app.saving = true
  app.dirty = false
  setSaveState()
  const path = app.path
  const {ok, status, data} = await api("PUT", "/api/diagram", {path, doc: editor.doc, base: force ? null : app.version}).catch(() => ({ok: false, status: 0, data: {}}))
  app.saving = false
  if (path !== app.path) return
  if (ok) {
    app.version = data.version
    app.written = [...app.written.slice(-30), data.version]
    app.conflict = false
  } else if (status === 409) {
    app.dirty = true
    showConflict()
  } else {
    app.dirty = true
    app.error = status === 0 ? "Not saved: umlx isn't running" : `Not saved: ${data.error || status}`
    setTimeout(() => save(), 3000)
  }
  setSaveState()
  if (app.again) {
    app.again = false
    return save()
  }
  // A change on disk heard of while saving: ours, or someone else's?
  if (app.heard) {
    const v = app.heard
    app.heard = null
    remoteChange(v)
  }
}

// The open file changed on disk (`version`): from a text editor, git, another tab.
function remoteChange(version) {
  if (version === app.version || app.written.includes(version)) return
  if (app.saving) return void (app.heard = version)
  if (app.dirty) showConflict()
  else {
    open(app.path, {keep: true})
    toast("Reloaded: the file changed on disk")
  }
}

async function flush() {
  if (app.dirty || app.saving) {
    await save()
    while (app.saving) await new Promise(r => setTimeout(r, 30))
  }
}

function setSaveState() {
  const el = $("#save-state")
  el.classList.toggle("error", !!(app.conflict || (app.error && app.dirty)))
  if (app.conflict) el.innerHTML = `${icon("exclamation-triangle", "icon-xs")} Changed on disk`
  else if (app.saving || app.dirty) el.textContent = app.error && !app.saving ? app.error : "Saving…"
  else {
    app.error = null
    el.innerHTML = `${icon("check-micro", "icon-xs")} Saved`
  }
  el.title = app.path || ""
}

function showConflict() {
  app.conflict = true
  const b = $("#banner")
  b.hidden = false
  b.innerHTML = `${icon("exclamation-triangle", "icon-sm")}<span class="grow">This file was changed on disk while you had changes that aren't saved.</span>
    <button class="btn btn-xs" data-conflict="theirs">Load the file</button>
    <button class="btn btn-primary btn-xs" data-conflict="mine">Keep mine</button>`
  setSaveState()
}

$("#banner").addEventListener("click", async e => {
  const which = e.target.closest("[data-conflict]")?.dataset.conflict
  if (which === "theirs") {
    app.dirty = false
    open(app.path, {keep: true})
  } else if (which === "mine") {
    $("#banner").hidden = true
    app.conflict = false
    app.dirty = true
    await save({force: true})
  }
})

app.rename = name => {
  name = name.trim()
  if (!name || !editor.doc || name === editor.doc.name) return
  editor.change(() => (editor.doc.name = name))
  $("#doc-name").value = name
  document.title = `${name} · umlx`
}

$("#doc-name").addEventListener("change", e => app.rename(e.target.value))
$("#doc-name").addEventListener("keydown", e => {
  if (e.key === "Enter") e.target.blur()
  if (e.key === "Escape") (e.target.value = editor.doc.name), e.target.blur()
})

addEventListener("beforeunload", e => {
  if (app.dirty || app.saving) {
    save()
    e.preventDefault()
  }
})

addEventListener("hashchange", () => {
  const path = decodeURI(location.hash.slice(1))
  if (path && path !== app.path) open(path)
})

// --- Changes on disk ------------------------------------------------------------------------

function connect() {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`)
  let alive
  ws.onopen = () => {
    $("#root-path").classList.remove("offline")
    if (app.offline) {
      app.offline = false
      toast("Connected to umlx again")
      app.refreshTree()
      if (app.dirty) save()
    }
    alive = setInterval(() => ws.readyState === 1 && ws.send("ping"), 25000)
  }
  ws.onmessage = ({data}) => {
    const msg = JSON.parse(data)
    if (msg.event === "tree") app.refreshTree()
    if (msg.event === "changed" && msg.path === app.path) remoteChange(msg.version)
  }
  ws.onclose = () => {
    clearInterval(alive)
    if (!app.offline) $("#root-path").classList.add("offline")
    app.offline = true
    setTimeout(connect, 1500)
  }
}

// --- Toolbar ----------------------------------------------------------------------------------

function buildEdgeKinds() {
  const kinds = TYPES[editor.doc.type].edges
  const el = $("#edge-kinds")
  el.hidden = kinds.length < 2
  el.innerHTML = kinds
    .map(k => `<button class="btn btn-ghost btn-xs" role="radio" data-edge-kind="${k}" aria-checked="${k === editor.edgeKind}" title="New connectors: ${esc(EDGE_KINDS[k].label)}">${edgePreview(k)}</button>`)
    .join("")
}

$("#edge-kinds").addEventListener("click", e => {
  const k = e.target.closest("[data-edge-kind]")?.dataset.edgeKind
  if (!k) return
  editor.setEdgeKind(k)
  for (const b of $("#edge-kinds").children) b.setAttribute("aria-checked", b.dataset.edgeKind === k)
  toast(`New connectors: ${EDGE_KINDS[k].label}`)
})

$("#undo").addEventListener("click", () => editor.undo())
$("#redo").addEventListener("click", () => editor.redo())
$("#help").addEventListener("click", () => showHelp())
$("#new-diagram").addEventListener("click", () => wizard.open(currentFolder()))
$("#welcome-new").addEventListener("click", () => wizard.open())

const currentFolder = () => (app.path?.includes("/") ? app.path.slice(0, app.path.lastIndexOf("/")) : "")

$("#export-menu").addEventListener("click", async e => {
  const how = e.target.closest("[data-export]")?.dataset.export
  if (!how || !editor.doc) return
  $("#export-menu").hidePopover()
  try {
    if (how === "svg") exportSVG(editor.doc)
    else await exportPNG(editor.doc, {transparent: how === "png-transparent"})
  } catch (err) {
    toast(`Export failed: ${err.message}`, "error")
  }
})

function showHelp() {
  const d = $("#help-dialog")
  const k = (keys, what) => `<div><span>${what}</span><span>${keys.split(" ").map(x => `<span class="kbd">${x}</span>`).join(" ")}</span></div>`
  d.innerHTML = `<div class="modal-head"><h2>Shortcuts</h2><button class="panel-icon" data-close aria-label="Close">${icon("x-mark", "icon-sm")}</button></div>
    <div class="modal-body"><div class="help-grid">
      <h3>Canvas</h3>
      ${k("Drag", "Pan (on the canvas)")}${k("Scroll", "Pan")}
      ${k("Ctrl+Scroll", "Zoom at the pointer")}${k("Space+Drag", "Pan from anywhere")}
      ${k("Shift+Drag", "Select an area")}${k("Double-click", "Add a shape")}
      ${k("+ −", "Zoom in, out")}${k("0", "Actual size")}
      ${k("1", "Centre everything")}${k("2", "Zoom to selection")}
      ${k("M", "Overview map")}${k("Alt+Drag", "Move off the grid")}
      <h3>Editing</h3>
      ${k("Enter", "Edit text")}${k("Tab", "Next compartment")}
      ${k("Ctrl+Enter", "Finish editing a list")}${k("Esc", "Cancel, deselect")}
      ${k("Del", "Delete")}${k("Ctrl+D", "Duplicate")}
      ${k("Ctrl+C Ctrl+V", "Copy, paste")}${k("Ctrl+A", "Select all")}
      ${k("Ctrl+Z", "Undo")}${k("Ctrl+Shift+Z", "Redo")}
      ${k("Arrows", "Nudge (Shift: a grid step)")}${k("Ctrl+S", "Save now")}
    </div>
    <p class="text-muted" style="margin:0;font-size:12px">Changes save by themselves. Connect shapes by dragging the dots that show on hover; drag a connector's segment to bend it, and its end to attach it elsewhere. Right-click anything for more.</p></div>`
  d.showModal()
  d.onclick = e => (e.target === d || e.target.closest("[data-close]")) && d.close()
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem("umlx.theme", theme)
  $("#theme-toggle").innerHTML = theme === "dark" ? sun : moon
}
const sun = `<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke-linecap="round"/></svg>`
const moon = `<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M21.75 15A9.72 9.72 0 0 1 18 15.75 9.75 9.75 0 0 1 8.25 6c0-1.33.27-2.6.75-3.75A9.75 9.75 0 0 0 2.25 12 9.75 9.75 0 0 0 12 21.75c4.18 0 7.76-2.64 9.12-6.33.1-.24.17-.48.23-.42Z"/></svg>`
$("#theme-toggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"))

// --- Start ------------------------------------------------------------------------------------

function fillIcons() {
  for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon, "icon-sm")
  $("#new-diagram").innerHTML = `${icon("plus-micro", "icon-sm")} New diagram`
  $("#welcome-new").innerHTML = `${icon("plus-micro", "icon-sm")} New diagram`
  $("#undo").innerHTML = icon("arrow-uturn-left", "icon-sm")
  $("#redo").innerHTML = icon("arrow-uturn-right", "icon-sm")
  $("#help").innerHTML = icon("question-mark-circle", "icon-sm")
  $("#export").innerHTML = `${icon("arrow-down-tray", "icon-sm")} Export`
  $('[data-export="svg"]').innerHTML = `${icon("document", "icon-sm")} SVG image`
  $('[data-export="png"]').innerHTML = `${icon("photo", "icon-sm")} PNG image`
  $('[data-export="png-transparent"]').innerHTML = `${icon("photo", "icon-sm")} PNG, transparent`
  $('[data-zoom="out"]').innerHTML = icon("minus-micro", "icon-sm")
  $('[data-zoom="in"]').innerHTML = icon("plus-micro", "icon-sm")
  $('[data-zoom="fit"]').innerHTML = icon("viewfinder-circle-micro", "icon-sm")
  $("#minimap-toggle").innerHTML = icon("map", "icon-sm")
  $("#minimap-toggle").setAttribute("aria-pressed", localStorage.getItem("umlx.minimap") === "1")
  $("#canvas-empty").innerHTML = `<div>${icon("squares-plus")}<p class="t1">Nothing here yet</p><p class="text-muted">Drag a shape from the left, or double-click the canvas.</p></div>`
}

fillIcons()
setTheme(document.documentElement.dataset.theme)
await app.refreshTree()
connect()
const start = decodeURI(location.hash.slice(1))
if (start) open(start)
