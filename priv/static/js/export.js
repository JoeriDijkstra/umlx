// Downloads a diagram as SVG or PNG: drawn again without the editing furniture, in the
// light colours (render.js's fallbacks), cropped to what is on it.

import {DIAGRAM_CSS, layout, renderScene} from "./render.js"

const PAD = 24

export function diagramSVG(doc, {background = "#ffffff"} = {}) {
  const L = layout(doc)
  const xs = []
  const ys = []
  for (const b of L.boxes.values()) xs.push(b.x, b.x + b.w), ys.push(b.y, b.y + b.h)
  for (const pts of L.routes.values()) for (const p of pts) xs.push(p.x), ys.push(p.y)
  if (L.seq) ys.push(L.seq.bottom)
  // Labels under a provided interface, or beside a decision, stick out of their box.
  const x = (xs.length ? Math.min(...xs) : 0) - PAD - 32
  const y = (ys.length ? Math.min(...ys) : 0) - PAD - 8
  const w = (xs.length ? Math.max(...xs) : 200) + PAD + 32 - x
  const h = (ys.length ? Math.max(...ys) : 100) + PAD + 24 - y
  const bg = background ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${background}"/>` : ""
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${Math.ceil(w)}" height="${Math.ceil(h)}">
<title>${escapeXml(doc.name || "diagram")}</title>
<style>${DIAGRAM_CSS}</style>
${bg}${renderScene(doc, L, {exporting: true})}
</svg>`
  return {svg, w, h}
}

const escapeXml = s => String(s).replace(/[&<>]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;"})[c])

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement("a"), {href: url, download: name})
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const fileBase = doc => (doc.name || "diagram").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "diagram"

export function exportSVG(doc) {
  download(new Blob([diagramSVG(doc).svg], {type: "image/svg+xml"}), `${fileBase(doc)}.svg`)
}

export async function exportPNG(doc, {transparent = false, scale = 2} = {}) {
  const {svg, w, h} = diagramSVG(doc, {background: transparent ? null : "#ffffff"})
  const url = URL.createObjectURL(new Blob([svg], {type: "image/svg+xml"}))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    const ctx = canvas.getContext("2d")
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, w, h)
    const blob = await new Promise(res => canvas.toBlob(res, "image/png"))
    download(blob, `${fileBase(doc)}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}
