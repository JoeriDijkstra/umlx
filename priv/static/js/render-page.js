// The page `umlx export` draws a diagram on (the router's /render): the editor's own
// export, so the result is the same as exporting from the editor. It posts the result
// (base64) or the problem back to umlx, which then closes the browser.

import {normalize} from "./model.js"
import {diagramSVG} from "./export.js"

const read = id => JSON.parse(document.getElementById(id).textContent)

async function draw() {
  const opts = read("opts")
  const doc = normalize(read("doc"))
  const {svg, w, h} = diagramSVG(doc, {background: opts.transparent ? null : "#ffffff"})
  if (opts.format === "svg") return utf8Base64(svg)

  const url = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml"}))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = Math.ceil(w * opts.scale)
    canvas.height = Math.ceil(h * opts.scale)
    const ctx = canvas.getContext("2d")
    ctx.scale(opts.scale, opts.scale)
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL("image/png").split(",")[1]
  } finally {
    URL.revokeObjectURL(url)
  }
}

function utf8Base64(text) {
  const bytes = new TextEncoder().encode(text)
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

const send = body =>
  fetch(`/render/${encodeURIComponent(read("opts").token)}`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify(body),
  })

draw().then(
  out => send({out}),
  err => send({error: String(err?.message || err)})
)
