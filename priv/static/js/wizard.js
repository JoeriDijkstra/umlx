// The New diagram wizard: what kind, then its name, folder and starting point. The
// same choices as `umlx new` on the command line.

import {esc} from "./render.js"
import {icon} from "./icons.js"

const S = `fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"`
const PICTURES = {
  class: `<svg viewBox="0 0 120 64"><g ${S}><rect x="6" y="6" width="40" height="44" rx="3"/><path d="M6 18h40M6 34h40"/><rect x="74" y="6" width="40" height="44" rx="3"/><path d="M74 18h40M74 34h40M46 28h20"/><path d="M66 23l8 5-8 5z"/></g></svg>`,
  usecase: `<svg viewBox="0 0 120 64"><g ${S}><circle cx="18" cy="14" r="6"/><path d="M18 20v18M8 26h20M10 52l8-14 8 14"/><ellipse cx="82" cy="32" rx="28" ry="14"/><path d="M30 30h24"/></g></svg>`,
  component: `<svg viewBox="0 0 120 64"><g ${S}><rect x="8" y="14" width="44" height="36" rx="3"/><rect x="38" y="18" width="9" height="11"/><circle cx="82" cy="32" r="8"/><path d="M52 32h22M90 32h20"/></g></svg>`,
  state: `<svg viewBox="0 0 120 64"><g ${S}><circle cx="12" cy="32" r="5" fill="currentColor"/><rect x="28" y="20" width="44" height="24" rx="10"/><circle cx="104" cy="32" r="8"/><circle cx="104" cy="32" r="4" fill="currentColor"/><path d="M17 32h11M72 32h24"/></g></svg>`,
  activity: `<svg viewBox="0 0 120 64"><g ${S}><circle cx="60" cy="7" r="4" fill="currentColor"/><path d="M60 11v6M52 25l8-8 8 8-8 8zM52 25H24v10M68 25h28v10"/><rect x="8" y="35" width="32" height="14" rx="7"/><rect x="80" y="35" width="32" height="14" rx="7"/></g></svg>`,
  sequence: `<svg viewBox="0 0 120 64"><g ${S}><rect x="8" y="4" width="34" height="12" rx="2"/><rect x="78" y="4" width="34" height="12" rx="2"/><path d="M25 16v46M95 16v46" stroke-dasharray="3 3"/><path d="M25 30h68M88 27l5 3-5 3"/><path d="M95 46H27M32 43l-5 3 5 3" stroke-dasharray="4 3"/></g></svg>`,
}

const slug = (name, ext = ".uml.json") =>
  (name.toLowerCase().replace(/[^a-z0-9/]+/g, "-").replace(/-*\/-*/g, "/").replace(/^-+|-+$/g, "") || "diagram") + ext

export class Wizard {
  constructor(dialog, app) {
    this.dialog = dialog
    this.app = app
    dialog.addEventListener("click", e => this.click(e))
    dialog.addEventListener("dblclick", e => e.target.closest("[data-type]") && this.go(2))
    dialog.addEventListener("input", () => this.preview())
    dialog.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.isComposing && !e.target.closest("button")) {
        e.preventDefault()
        this.step === 1 ? this.go(2) : this.create()
      }
    })
    dialog.addEventListener("pointerdown", e => e.target === dialog && dialog.close())
  }

  async open(folder = "") {
    const res = await fetch("/api/wizard")
    const {types, folders, formats} = await res.json()
    this.types = types
    this.folders = folders
    this.formats = formats
    const format = formats.some(f => f.id === this.state?.format) ? this.state.format : formats[0].id
    this.state = {type: this.state?.type || "class", name: "", folder, template: "example", format}
    this.go(1)
    this.dialog.showModal()
  }

  go(step) {
    if (step === 2) this.state.type = this.dialog.querySelector('[data-type][aria-checked="true"]')?.dataset.type || this.state.type
    this.step = step
    const t = this.types.find(x => x.id === this.state.type) || this.types[0]
    const steps = `<div class="steps"><span ${step === 1 ? 'aria-current="step"' : ""}>1 Kind</span>›<span ${step === 2 ? 'aria-current="step"' : ""}>2 Details</span></div>`
    const head = `<div class="modal-head"><h2>New diagram</h2>${steps}<button class="panel-icon" data-close aria-label="Close">${icon("x-mark", "icon-sm")}</button></div>`
    if (step === 1) {
      this.dialog.innerHTML = `${head}
        <div class="modal-body">
          <div class="type-cards" role="radiogroup" aria-label="Kind of diagram">
            ${this.types
              .map(
                x => `<button class="type-card" type="button" role="radio" data-type="${x.id}" aria-checked="${x.id === t.id}">
                  <div class="pic dots">${PICTURES[x.id] || ""}</div><b>${esc(x.label)}</b><small>${esc(x.about)}</small></button>`
              )
              .join("")}
          </div>
        </div>
        <div class="modal-foot"><span class="grow">Double-click a kind to go on</span>
          <button class="btn btn-ghost btn-sm" data-close>Cancel</button>
          <button class="btn btn-primary btn-sm" data-next>Next ${icon("chevron-right-micro", "icon-sm")}</button></div>`
      this.dialog.querySelector('[aria-checked="true"]')?.focus()
    } else {
      const name = this.state.name || t.label
      this.dialog.innerHTML = `${head}
        <div class="modal-body">
          <div class="field"><label for="wz-name">Name</label><input id="wz-name" class="input" value="${esc(name)}" autocomplete="off"></div>
          <div class="field"><label for="wz-folder">Folder</label>
            <input id="wz-folder" class="input" value="${esc(this.state.folder)}" list="wz-folders" placeholder="(top level)" autocomplete="off">
            <datalist id="wz-folders">${this.folders.filter(Boolean).map(f => `<option value="${esc(f)}">`).join("")}</datalist>
            <span class="help">Inside the served folder. A folder that doesn't exist yet is made.</span></div>
          <div class="field"><span class="label">Start from</span>
            <div class="start-cards" role="radiogroup">
              ${[
                ["blank", "An empty diagram", "Nothing on it yet", "document"],
                ["example", `An example`, `A small ${t.label.toLowerCase()} to change`, "sparkles"],
              ]
                .map(
                  ([id, label, about, ic]) =>
                    `<button class="type-card" type="button" role="radio" data-template="${id}" aria-checked="${this.state.template === id}">${icon(ic)}<span><b>${label}</b><br><small>${about}</small></span></button>`
                )
                .join("")}
            </div></div>
          ${
            this.formats.length > 1
              ? `<div class="field"><label for="wz-format">Format</label><select id="wz-format" class="select">${this.formats
                  .map(f => `<option value="${esc(f.id)}" ${f.id === this.state.format ? "selected" : ""}>${esc(f.label)} (${esc(f.extension)})</option>`)
                  .join("")}</select></div>`
              : ""
          }
          <div class="path-preview" id="wz-path"></div>
          <div class="form-error" id="wz-error" hidden></div>
        </div>
        <div class="modal-foot"><button class="btn btn-ghost btn-sm" data-back>Back</button><span class="grow"></span>
          <button class="btn btn-ghost btn-sm" data-close>Cancel</button>
          <button class="btn btn-primary btn-sm" data-create>${icon("plus-micro", "icon-sm")} Create ${esc(t.label.toLowerCase())}</button></div>`
      const input = this.dialog.querySelector("#wz-name")
      input.focus()
      input.select()
      this.preview()
    }
  }

  values() {
    const name = this.dialog.querySelector("#wz-name")?.value.trim() || ""
    const folder = (this.dialog.querySelector("#wz-folder")?.value || "").trim().replace(/^\/+|\/+$/g, "")
    const format = this.dialog.querySelector("#wz-format")?.value || this.state.format
    const ext = this.formats.find(f => f.id === format)?.extension
    return {name, folder, format, path: (folder ? folder + "/" : "") + slug(name || "diagram", ext)}
  }

  preview() {
    const el = this.dialog.querySelector("#wz-path")
    if (!el) return
    const {name, folder, path} = this.values()
    this.state.name = name
    this.state.folder = folder
    this.state.format = this.values().format
    const taken = this.app.files?.some(f => f.path === path)
    el.innerHTML = `${icon("document", "icon-xs")} ${esc(path)}${taken ? ` <span class="form-error">already exists</span>` : ""}`
  }

  click(e) {
    if (e.target.closest("[data-close]")) return this.dialog.close()
    const card = e.target.closest("[data-type]")
    if (card) this.dialog.querySelectorAll("[data-type]").forEach(c => c.setAttribute("aria-checked", c === card))
    const tpl = e.target.closest("[data-template]")
    if (tpl) {
      this.state.template = tpl.dataset.template
      this.dialog.querySelectorAll("[data-template]").forEach(c => c.setAttribute("aria-checked", c === tpl))
    }
    if (e.target.closest("[data-next]")) this.go(2)
    if (e.target.closest("[data-back]")) this.go(1)
    if (e.target.closest("[data-create]")) this.create()
  }

  async create() {
    const {name, folder, format} = this.values()
    const error = this.dialog.querySelector("#wz-error")
    const res = await fetch("/api/diagram", {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({name: name || "Untitled", folder, format, type: this.state.type, template: this.state.template}),
    })
    const body = await res.json()
    if (!res.ok) {
      error.hidden = false
      error.textContent =
        body.error === "exists" ? "A diagram with that file name already exists here: pick another name." : body.error === "bad_path" ? "That folder or name can't be used." : `Could not create it (${body.error}).`
      return
    }
    this.dialog.close()
    this.state.name = ""
    await this.app.refreshTree()
    this.app.open(body.path)
  }
}
