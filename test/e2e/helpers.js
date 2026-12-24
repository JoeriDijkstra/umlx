// Shared steps for the editor tests.
const {expect} = require("@playwright/test")

let made = 0

// A new diagram of `type` from its example, opened in the editor. Returns its path.
async function openExample(page, type, browserName = "") {
  const name = `${type} ${browserName} ${process.pid} ${made++} ${Date.now()}`
  const res = await page.request.post("/api/diagram", {data: {name, type, template: "example"}})
  expect(res.status(), await res.text()).toBe(201)
  const {path} = await res.json()
  await page.goto(`/#${encodeURIComponent(path)}`)
  // A goto that only changes the hash keeps the page: wait for this diagram, not the last.
  await expect(page.locator("#doc-name")).toHaveValue(name)
  const {doc} = await (await page.request.get(`/api/diagram?path=${encodeURIComponent(path)}`)).json()
  const ids = doc.nodes.map(n => n.id).sort().join()
  await expect
    .poll(() => page.locator(".node[data-node]").evaluateAll(xs => xs.map(x => x.dataset.node).sort().join()))
    .toBe(ids)
  // Errors in the page fail the test.
  page.on("pageerror", e => {
    throw e
  })
  return path
}

// The diagram as saved on disk, once the editor has saved (it saves shortly after a change).
async function saved(page, path, check) {
  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/diagram?path=${encodeURIComponent(path)}`)
      return check((await res.json()).doc)
    }, {timeout: 5_000})
    .toBeTruthy()
  const res = await page.request.get(`/api/diagram?path=${encodeURIComponent(path)}`)
  return (await res.json()).doc
}

const node = (doc, id) => doc.nodes.find(n => n.id === id)

// A double-click the way a hand makes one: two presses ~100ms apart. (A fast synthetic
// double-click once hid a bug where real ones did nothing.)
async function humanDblclick(page, x, y) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForTimeout(50)
  await page.mouse.up()
  await page.waitForTimeout(100)
  await page.mouse.down()
  await page.waitForTimeout(50)
  await page.mouse.up()
}

async function centre(locator) {
  const b = await locator.boundingBox()
  return [b.x + b.width / 2, b.y + b.height / 2]
}

const editor = page => page.locator("#inline-editor")

module.exports = {openExample, saved, node, humanDblclick, centre, editor}
