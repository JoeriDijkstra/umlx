// The app around the canvas: the list of diagram files, loading and saving them, and
// hearing about changes on disk.

import {Editor} from "./editor.js"
import {Inspector} from "./inspector.js"
import {Wizard} from "./wizard.js"
import {exportPNG, exportSVG} from "./export.js"
import {EDGE_KINDS, TYPES} from "./model.js"
import {edgePreview, esc} from "./render.js"
import {icon} from "./icons.js"
import {holdForMenu} from "./touch.js"

const $ = s => document.querySelector(s)
const SAVE_DELAY = 350
const compact = matchMedia("(pointer: coarse), (max-width: 1000px)") // as in app.css

const app = {
  files: [],
  path: null,
  version: null,
  dirty: false,
  saving: false,
  again: false,
  conflict: false,
  written: [], // versions this tab saved: hearing of them is no news
  folders: [],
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
    const start = field.value.lastIndexOf("/") + 1
    const dot = field.value.indexOf(".", start)
    field.setSelectionRange(start, dot > start ? dot : field.value.length)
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
  app.folders = data.folders || []
  app.root = data.root
  $("#root-path").innerHTML = `<span class="dot"></span>${esc(data.root)}`
  $("#root-path").title = `Serving ${data.root}`
  renderTree()
}

const parentOf = path => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
const baseName = path => path.slice(path.lastIndexOf("/") + 1)

// Folders first, then diagrams, each folder's contents below it. Empty folders show
// too, so a new one has somewhere to put things; while filtering, only the folders on
// the way to a match do.
function renderTree() {
  const q = $("#filter").value.trim().toLowerCase()
  const files = app.files.filter(f => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
  $("#file-count").textContent = app.files.length || ""
  if (!app.files.length && !app.folders.length) {
    $("#tree").innerHTML = `<p class="tree-empty">No diagrams here yet.</p>`
    return
  }
  if (!files.length && q) {
    $("#tree").innerHTML = `<p class="tree-empty">Nothing matches.</p>`
    return
  }
  const dirs = new Set(q ? [] : app.folders)
  for (const f of files) for (let d = parentOf(f.path); d; d = parentOf(d)) dirs.add(d)
  const kids = new Map([["", {dirs: [], files: []}]])
  const at = d => kids.get(d) || (kids.set(d, {dirs: [], files: []}), kids.get(d))
  for (const d of [...dirs].sort()) at(parentOf(d)).dirs.push(d), at(d)
  for (const f of files) at(parentOf(f.path)).files.push(f)

  const pad = depth => `padding-left:${0.5 + depth * 1.25}rem`
  const render = (dir, depth) => {
    const {dirs, files} = kids.get(dir)
    let html = ""
    for (const d of dirs) {
      const open = !app.collapsed.has(d) || q
      html += `<div class="folder" data-folder="${esc(d)}" aria-expanded="${!!open}" title="${esc(d)}" style="${pad(depth)}">${icon("chevron-down-micro", "icon-xs chev")}${icon(open ? "folder-open" : "folder", "icon-sm")}<span class="name">${esc(baseName(d))}</span></div>`
      if (open) html += render(d, depth + 1)
    }
    for (const f of files) {
      const label = TYPES[f.type]?.label || (f.type === "broken" ? "Can't be read" : f.type)
      html += `<div class="file${f.type === "broken" ? " broken" : ""}" data-path="${esc(f.path)}" ${f.path === app.path ? 'aria-current="page"' : ""} title="${esc(f.path)} · ${esc(label)}" style="${pad(depth)}">
      <span class="type-dot">${typeIcon(f.type)}</span><span class="name">${esc(f.name)}</span>${
        f.format !== "json" ? `<span class="badge format-badge" title="${f.writable ? "" : "Read-only: "}${esc(f.format)} file">${f.writable ? "" : lock}${esc(f.format)}</span>` : ""
      }
      <span class="actions"><button class="panel-icon" data-rename title="Rename or move the file" aria-label="Rename">${icon("pencil-square", "icon-xs")}</button>
      <button class="panel-icon danger" data-delete title="Delete" aria-label="Delete">${icon("trash", "icon-xs")}</button></span></div>`
    }
    return html
  }
  $("#tree").innerHTML = render("", 0)
}

const lock = `<svg viewBox="0 0 16 16" fill="currentColor" width="9" height="9" aria-hidden="true"><path fill-rule="evenodd" d="M8 1a3.5 3.5 0 0 0-3.5 3.5V7A1.5 1.5 0 0 0 3 8.5v5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5v-5A1.5 1.5 0 0 0 11.5 7V4.5A3.5 3.5 0 0 0 8 1Zm2 6V4.5a2 2 0 1 0-4 0V7h4Z" clip-rule="evenodd"/></svg>`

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
  const to = await ask({
    title: "Rename or move the file",
    body: "A path inside the served folder; folders are made as needed. Leave the ending off to keep the format, or give another format's ending to convert it.",
    ok: "Rename",
    input: path,
  })
  if (!to || to === path) return
  const target = to
  if (path === app.path) await flush()
  const {ok, data} = await api("POST", "/api/rename", {from: path, to: target})
  if (!ok) return toast(data.error === "exists" ? "A file with that name already exists" : `Could not rename: ${data.error}`, "error")
  if (path === app.path) {
    app.path = data.path
    history.replaceState(null, "", `#${encodeURI(data.path)}`)
  }
  await app.refreshTree()
}

// --- Right-click menus in the sidebar, and folders ----------------------------------------------

const treeMenu = $("#tree-menu")

$("#tree").addEventListener("contextmenu", e => {
  e.preventDefault()
  const file = e.target.closest("[data-path]")
  const folder = e.target.closest("[data-folder]")
  const item = (act, label, icn = "", cls = "") =>
    `<button class="menu-item ${cls}" data-tree-act="${act}" role="menuitem">${icn ? icon(icn, "icon-sm") : `<span class="icon-sm"></span>`}${label}</button>`
  const sep = `<div class="menu-sep"></div>`
  let html = ""
  if (file) {
    const f = app.files.find(x => x.path === file.dataset.path)
    treeMenu.target = {file: file.dataset.path}
    html += item("open", "Open", "document-text") + item("tab", "Open in a new tab", "arrow-top-right-on-square")
    html += sep + item("rename", "Rename or move…", "pencil-square")
    if (f?.type !== "broken") html += item("duplicate", "Duplicate…", "document-duplicate")
    html += item("copy-path", "Copy path", "clipboard")
    html += sep + item("delete", "Delete…", "trash", "danger")
  } else if (folder) {
    treeMenu.target = {folder: folder.dataset.folder}
    html += item("new", "New diagram here…", "document-plus") + item("mkdir", "New folder inside…", "folder-plus")
    html += sep + item("rename-dir", "Rename or move…", "pencil-square") + item("copy-path", "Copy path", "clipboard")
    html += sep + item("rmdir", "Delete folder…", "trash", "danger")
  } else {
    treeMenu.target = {folder: ""}
    html += item("new", "New diagram…", "document-plus") + item("mkdir", "New folder…", "folder-plus")
    if (app.folders.length) html += sep + item("expand", "Expand all folders") + item("collapse", "Collapse all folders")
  }
  treeMenu.innerHTML = html
  treeMenu.showPopover()
  const {width, height} = treeMenu.getBoundingClientRect()
  treeMenu.style.left = `${Math.max(4, Math.min(e.clientX, innerWidth - width - 4))}px`
  treeMenu.style.top = `${Math.max(4, Math.min(e.clientY, innerHeight - height - 4))}px`
  treeMenu.querySelector(".menu-item")?.focus()
})

holdForMenu($("#tree"))

const hideTreeMenu = () => treeMenu.matches(":popover-open") && treeMenu.hidePopover()
document.addEventListener("pointerdown", e => !treeMenu.contains(e.target) && hideTreeMenu(), true)
document.addEventListener("keydown", e => {
  if (!treeMenu.matches(":popover-open")) return
  if (e.key === "Escape") return e.preventDefault(), hideTreeMenu()
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault()
    const items = [...treeMenu.querySelectorAll(".menu-item")]
    const i = items.indexOf(document.activeElement)
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus()
  }
})

treeMenu.addEventListener("click", async e => {
  const act = e.target.closest("[data-tree-act]")?.dataset.treeAct
  if (!act) return
  hideTreeMenu()
  const {file, folder} = treeMenu.target
  switch (act) {
    case "open":
      return open(file)
    case "tab":
      return window.open(`/#${encodeURI(file)}`, "_blank")
    case "rename":
      return renameFile(file)
    case "duplicate":
      return duplicateFile(file)
    case "delete":
      return deleteFile(file)
    case "copy-path":
      return copyText(file || folder)
    case "new":
      return wizard.open(folder)
    case "mkdir":
      return newFolder(folder)
    case "rename-dir":
      return renameFolder(folder)
    case "rmdir":
      return deleteFolder(folder)
    case "expand":
    case "collapse":
      app.collapsed = new Set(act === "collapse" ? app.folders : [])
      localStorage.setItem("umlx.collapsed", JSON.stringify([...app.collapsed]))
      return renderTree()
  }
})

$("#new-folder").addEventListener("click", () => newFolder(currentFolder()))

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast("Path copied")
  } catch {
    toast("Could not copy to the clipboard", "error")
  }
}

const folderError = data =>
  ({
    exists: "There's already a folder or file with that name",
    bad_path: "That name can't be used for a folder",
    not_found: "That folder isn't there anymore",
    not_empty: "Only folders without files in them can be deleted: move or delete the diagrams first",
  })[data.error] || `Something went wrong (${data.error})`

function expand(dir) {
  for (let d = dir; d; d = parentOf(d)) app.collapsed.delete(d)
  localStorage.setItem("umlx.collapsed", JSON.stringify([...app.collapsed]))
}

async function newFolder(parent = "") {
  const path = await ask({
    title: "New folder",
    body: "A folder inside the served folder. Use / to make folders inside folders.",
    ok: "Make folder",
    input: parent ? `${parent}/` : "",
  })
  if (!path) return
  const {ok, data} = await api("POST", "/api/folder", {path})
  if (!ok) return toast(folderError(data), "error")
  expand(data.path)
  await app.refreshTree()
  toast(`Made ${data.path}`)
}

async function renameFolder(dir) {
  const to = (await ask({title: "Rename or move the folder", body: "Everything in it goes along.", ok: "Rename", input: dir}))?.replace?.(/^\/+|\/+$/g, "")
  if (!to || to === dir) return
  const inside = app.path?.startsWith(dir + "/")
  if (inside) await flush()
  const {ok, data} = await api("POST", "/api/folder/rename", {from: dir, to})
  if (!ok) return toast(folderError(data), "error")
  const moved = d => (d === dir || d.startsWith(dir + "/") ? data.path + d.slice(dir.length) : d)
  app.collapsed = new Set([...app.collapsed].map(moved))
  localStorage.setItem("umlx.collapsed", JSON.stringify([...app.collapsed]))
  if (inside) {
    app.path = moved(app.path)
    history.replaceState(null, "", `#${encodeURI(app.path)}`)
  }
  expand(parentOf(data.path))
  await app.refreshTree()
}

async function deleteFolder(dir) {
  if (app.files.some(f => f.path.startsWith(dir + "/")))
    return toast("Only folders without diagrams in them can be deleted: move or delete those first", "error")
  const yes = await ask({title: "Delete folder?", body: `<b>${esc(dir)}</b> is removed from disk, with any empty folders in it.`, ok: "Delete", danger: true})
  if (!yes) return
  const {ok, data} = await api("DELETE", `/api/folder?path=${encodeURIComponent(dir)}`)
  if (!ok) return toast(folderError(data), "error")
  await app.refreshTree()
  toast("Folder deleted")
}

// A copy next to the original, in the same format, or as umlx JSON for one that can't be written.
async function duplicateFile(path) {
  const f = app.files.find(x => x.path === path)
  const ending = f?.writable === false ? ".uml.json" : baseName(path).slice(baseName(path).indexOf("."))
  const stem = baseName(path).split(".")[0]
  const dir = parentOf(path)
  let n = 1
  let suggestion
  do suggestion = `${dir ? dir + "/" : ""}${stem}-copy${n > 1 ? "-" + n : ""}${ending}`
  while (app.files.some(x => x.path === suggestion) && n++ < 99)
  let to = await ask({title: "Duplicate", body: "Where to put the copy.", ok: "Duplicate", input: suggestion})
  if (!to) return
  if (!baseName(to).includes(".")) to += ending
  if (app.files.some(x => x.path === to)) return toast(`${to} already exists`, "error")
  if (path === app.path) await flush()
  const got = await api("GET", `/api/diagram?path=${encodeURIComponent(path)}`)
  if (!got.ok) return toast(`Could not read it: ${got.data.error}`, "error")
  const doc = {...got.data.doc, name: `${got.data.doc.name || stem} (copy)`}
  const {ok, data} = await api("PUT", "/api/diagram", {path: to, doc, base: null})
  if (!ok) return toast(`Could not save the copy: ${data.error}`, "error")
  expand(parentOf(to))
  await app.refreshTree()
  open(to)
}

// --- Quick open: Ctrl+K / Cmd+K -------------------------------------------------------------

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
$("#quick-open-hint").textContent = isMac ? "⌘K" : "Ctrl K"
const quick = {dialog: $("#quick-open"), input: $("#qo-input"), list: $("#qo-list"), hits: [], at: 0}
const recent = () => JSON.parse(localStorage.getItem("umlx.recent") || "[]")
function remember(path) {
  localStorage.setItem("umlx.recent", JSON.stringify([path, ...recent().filter(p => p !== path)].slice(0, 20)))
}

// Every character of `q`, in order, in `text`: a score (higher is better) and where they
// matched, or null. Matches at the start of words and runs of characters count most.
function fuzzy(q, text) {
  const t = text.toLowerCase()
  const at = []
  let score = 0
  let from = 0
  for (const ch of q) {
    const i = t.indexOf(ch, from)
    if (i < 0) return null
    const start = i === 0 || /[\s/_.-]/.test(t[i - 1]) || (text[i] !== t[i] && text[i - 1] === t[i - 1])
    score += (start ? 8 : 1) + (at.length && at[at.length - 1] === i - 1 ? 5 : 0) - Math.min(i - from, 10) * 0.1
    at.push(i)
    from = i + 1
  }
  const whole = t.indexOf(q)
  if (whole >= 0) score += 20 - Math.min(whole, 10)
  return {score, at}
}

const marked = (text, at) => [...text].map((c, i) => (at?.includes(i) ? `<mark>${esc(c)}</mark>` : esc(c))).join("")

function quickRender() {
  const q = quick.input.value.trim().toLowerCase().replace(/\s+/g, " ")
  let html = ""
  if (!q) {
    const known = new Map(app.files.map(f => [f.path, f]))
    const recents = recent().filter(p => known.has(p) && p !== app.path).map(p => known.get(p))
    const rest = app.files.filter(f => !recents.includes(f))
    quick.hits = [...recents.slice(0, 5), ...rest].map(f => ({f}))
    if (recents.length) html += `<div class="qo-group">Recent</div>`
  } else {
    quick.hits = app.files
      .map(f => {
        const n = fuzzy(q, f.name)
        const p = fuzzy(q, f.path)
        const best = n && (!p || n.score + 4 >= p.score) ? {score: n.score + 4, name: n.at} : p && {score: p.score, path: p.at}
        return best && {f, ...best}
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.f.path.localeCompare(b.f.path))
  }
  quick.at = Math.min(quick.at, Math.max(0, quick.hits.length - 1))
  const recentCount = q ? 0 : Math.min(5, recent().filter(p => app.files.some(f => f.path === p) && p !== app.path).length)
  quick.hits.forEach((h, i) => {
    if (!q && recentCount && i === recentCount) html += `<div class="qo-group">All diagrams</div>`
    html += `<div class="qo-item" role="option" data-i="${i}" aria-selected="${i === quick.at}">
      <span class="type-dot">${typeIcon(h.f.type)}</span><span class="qo-name">${marked(h.f.name, h.name)}</span>
      <span class="qo-path"><bdi>${marked(h.f.path, h.path)}</bdi></span></div>`
  })
  quick.list.innerHTML = html || `<div class="qo-empty">${app.files.length ? "No diagram matches" : "No diagrams yet"}</div>`
  quick.list.querySelector('[aria-selected="true"]')?.scrollIntoView({block: "nearest"})
}

function quickOpen() {
  if (quick.dialog.open) return quick.input.select()
  hideTreeMenu()
  quick.input.value = ""
  quick.at = 0
  quickRender()
  quick.dialog.showModal()
  quick.input.focus()
}

function quickPick(i, newTab = false) {
  const h = quick.hits[i]
  if (!h) return
  quick.dialog.close()
  if (newTab) return window.open(`/#${encodeURI(h.f.path)}`, "_blank")
  expand(parentOf(h.f.path))
  renderTree()
  open(h.f.path)
}

document.addEventListener(
  "keydown",
  e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      // Not over another dialog (a question waiting for an answer).
      if (document.querySelector("dialog[open]:not(#quick-open)")) return
      e.preventDefault()
      e.stopPropagation()
      quickOpen()
    }
  },
  true
)
quick.input.addEventListener("input", () => ((quick.at = 0), quickRender()))
quick.input.addEventListener("keydown", e => {
  const n = quick.hits.length
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) quick.at = (quick.at + 1) % Math.max(n, 1)
  else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) quick.at = (quick.at - 1 + n) % Math.max(n, 1)
  else if (e.key === "PageDown") quick.at = Math.min(n - 1, quick.at + 8)
  else if (e.key === "PageUp") quick.at = Math.max(0, quick.at - 8)
  else if (e.key === "Enter") return e.preventDefault(), quickPick(quick.at, e.shiftKey || e.metaKey || e.ctrlKey)
  else return
  e.preventDefault()
  for (const el of quick.list.querySelectorAll(".qo-item")) el.setAttribute("aria-selected", el.dataset.i == quick.at)
  quick.list.querySelector('[aria-selected="true"]')?.scrollIntoView({block: "nearest"})
})
quick.list.addEventListener("click", e => {
  const el = e.target.closest(".qo-item")
  if (el) quickPick(+el.dataset.i, e.ctrlKey || e.metaKey || e.shiftKey)
})
quick.list.addEventListener("pointermove", e => {
  const el = e.target.closest(".qo-item")
  if (!el || el.dataset.i == quick.at) return
  quick.at = +el.dataset.i
  for (const x of quick.list.querySelectorAll(".qo-item")) x.setAttribute("aria-selected", x === el)
})
// A click on the backdrop closes it.
quick.dialog.addEventListener("click", e => e.target === quick.dialog && quick.dialog.close())
$("#quick-open-hint").addEventListener("click", quickOpen)

// --- Opening and saving ----------------------------------------------------------------------

const canvas = $("#canvas")
const editor = new Editor(canvas, {
  onchange: () => {
    app.dirty = true
    setSaveState()
    if (app.writable) scheduleSave()
  },
  onselect: ids => {
    inspector.update(ids)
    closeIfNone()
  },
  onhistory: (canUndo, canRedo) => {
    $("#undo").disabled = !canUndo
    $("#redo").disabled = !canRedo
  },
  onsave: () => flush(),
  onhelp: () => showHelp(),
})
// On a tablet or a narrow window (app.css, "Compact") the sidebar and the details panel
// are out of the way until their button opens them; a tap on something also opens its
// details.
function toggleDrawer(name, open = !document.body.classList.contains(`${name}-open`)) {
  document.body.classList.toggle(`${name}-open`, open)
  $(`#${name}-toggle`).setAttribute("aria-expanded", open)
}
$("#nav-toggle").addEventListener("click", () => toggleDrawer("nav"))
const details = {pinned: false, timer: null, pressed: new Set(), press: null}
$("#details-toggle").addEventListener("click", () => {
  clearTimeout(details.timer)
  toggleDrawer("details")
  details.pinned = document.body.classList.contains("details-open")
})

// A short, single tap on something opens its details. Not a drag, not a hold (that is the
// context menu) and not a double tap (that edits), so this waits for a second tap; the
// panel would also cover what is about to be tapped.
const TAP = 450
canvas.addEventListener("pointerdown", e => {
  clearTimeout(details.timer)
  details.pressed.add(e.pointerId)
  const again = details.press && e.timeStamp - details.press.at < TAP
  const single = e.button === 0 && details.pressed.size === 1 && !again && !e.target.closest(".dock, .canvas-controls, #minimap")
  details.press = {id: e.pointerId, at: e.timeStamp, x: e.clientX, y: e.clientY, tap: single}
}, true)
for (const type of ["pointerup", "pointercancel"])
  window.addEventListener(type, e => {
    if (!details.pressed.delete(e.pointerId)) return
    const p = details.press
    const tap = type === "pointerup" && p.tap && p.id === e.pointerId && e.timeStamp - p.at < TAP && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 10
    // After the editor's own listeners: letting go may still change the selection.
    setTimeout(closeIfNone)
    if (tap) details.timer = setTimeout(showDetails, TAP)
  })

function showDetails() {
  if (!editor.doc || !editor.sel.size) return
  toggleDrawer("details", true)
  if (compact.matches) editor.makeRoom($("#inspector").offsetWidth)
}

// Nothing selected: the panel goes, unless its button opened it. Not during a press, which
// may be about to select something else.
function closeIfNone() {
  if (details.pressed.size || (editor.doc && editor.sel.size)) return
  clearTimeout(details.timer)
  if (!details.pinned) toggleDrawer("details", false)
}
// The list closes by itself: on opening a diagram, or a press beside it.
document.addEventListener("pointerdown", e => e.target.closest("#main") && !e.target.closest("#nav-toggle") && toggleDrawer("nav", false), true)
document.addEventListener("keydown", e => e.key === "Escape" && toggleDrawer("nav", false))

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
  remember(data.path)
  app.path = data.path
  app.version = data.version
  app.format = data.format
  app.writable = data.writable !== false
  app.dirty = false
  app.conflict = false
  $("#banner").hidden = true
  if (!app.writable) showReadOnly()
  editor.load(data.doc, {keep: same})
  if (location.hash.slice(1) !== encodeURI(data.path)) history.replaceState(null, "", `#${encodeURI(data.path)}`)
  document.title = `${editor.doc.name} · umlx`
  $("#welcome").hidden = true
  document.body.classList.remove("no-diagram")
  if (!keep) toggleDrawer("nav", false)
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
  document.body.classList.add("no-diagram")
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
  if (!app.path || !editor.doc || !app.writable || (!app.dirty && !force) || (app.conflict && !force)) return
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
  // A read-only file is never saved over: what's on disk wins.
  if (!app.writable) {
    open(app.path, {keep: true})
    return toast(app.dirty ? "Reloaded from disk: your changes here were dropped" : "Reloaded: the file changed on disk")
  }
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
  if (!app.writable) el.innerHTML = app.dirty ? "Read-only · changes aren't saved" : "Read-only"
  else if (app.conflict) el.innerHTML = `${icon("exclamation-triangle", "icon-xs")} Changed on disk`
  else if (app.saving || app.dirty) el.textContent = app.error && !app.saving ? app.error : "Saving…"
  else {
    app.error = null
    el.innerHTML = `${icon("check-micro", "icon-xs")} Saved`
  }
  el.title = app.path || ""
}

// A format umlx can read but not write (`Umlx.Format.writable?/0`).
function showReadOnly() {
  const b = $("#banner")
  b.hidden = false
  b.innerHTML = `${icon("exclamation-triangle", "icon-sm")}<span class="grow">This is a read-only <b>${esc(app.format)}</b> file: you can look around and change things here, but they aren't saved to it.</span>
    <button class="btn btn-primary btn-xs" data-copy>Save a copy as umlx JSON</button>`
}

async function saveCopy() {
  const base = app.path.slice(0, app.path.lastIndexOf("/") + 1) + (app.path.slice(app.path.lastIndexOf("/") + 1).split(".")[0] || "diagram")
  const to = await ask({title: "Save a copy", body: "Where to save an editable copy, in umlx's own format.", ok: "Save copy", input: `${base}.uml.json`})
  if (!to) return
  const path = /\.uml\.json$/.test(to) ? to : `${to}.uml.json`
  if (app.files.some(f => f.path === path)) return toast(`${path} already exists`, "error")
  const {ok, data} = await api("PUT", "/api/diagram", {path, doc: editor.doc, base: null})
  if (!ok) return toast(`Could not save: ${data.error}`, "error")
  await app.refreshTree()
  open(path)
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
  if (e.target.closest("[data-copy]")) return saveCopy()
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
  if (app.writable && (app.dirty || app.saving)) {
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
      ${k("Enter", "Edit text")}${k("Tab", "Next shape (editing: next part)")}${k("Shift+Enter", "New line in a name or note")}
      ${k("Double-click", "Edit a name, a line, a label")}${k("Esc", "Cancel, deselect")}
      ${k("Del", "Delete")}${k("Ctrl+D", "Duplicate")}
      ${k("Ctrl+K", "Go to a diagram")}${k("Ctrl+C Ctrl+V", "Copy, paste")}${k("Ctrl+A", "Select all")}
      ${k("Ctrl+Z", "Undo")}${k("Ctrl+Shift+Z", "Redo")}
      ${k("Arrows", "Nudge (Shift: a grid step)")}${k("Ctrl+S", "Save now")}
      <h3>Attribute and operation lists</h3>
      ${k("Enter", "New row (splits at the caret)")}${k("Backspace", "Remove an empty row")}
      ${k("Alt+↑ Alt+↓", "Move a row")}${k("↑ ↓", "Previous, next row")}
      ${k("+ - # ~", "Typed first: the visibility")}${k("Drag", "Reorder, by the grip")}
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
  for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon, el.dataset.cls || "icon-sm")
  $("#new-diagram").innerHTML = `${icon("plus-micro", "icon-sm")} New diagram`
  $("#welcome-new").innerHTML = `${icon("plus-micro", "icon-sm")} New diagram`
  $("#nav-toggle").innerHTML = icon("list-bullet", "icon-sm")
  $("#details-toggle").innerHTML = icon("pencil-square", "icon-sm")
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
