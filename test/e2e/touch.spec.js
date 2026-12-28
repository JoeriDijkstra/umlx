// The editor with fingers, as on a tablet. The pointer events are made by hand: that
// works in every browser, and no other way has two fingers in all of them.
const {test, expect} = require("@playwright/test")
const {openExample, saved, node, centre, editor} = require("./helpers")

test.use({viewport: {width: 834, height: 1112}, hasTouch: true})

// steps: [type, finger, x, y] or a number of ms to wait.
async function fingers(page, steps) {
  for (const step of steps) {
    if (typeof step === "number") await page.waitForTimeout(step)
    else
      await page.evaluate(([type, id, x, y]) => {
        const el = document.elementFromPoint(x, y)
        el.dispatchEvent(new PointerEvent(`pointer${type}`, {bubbles: true, cancelable: true, pointerType: "touch", pointerId: 100 + id, isPrimary: id === 0, button: type === "move" ? -1 : 0, clientX: x, clientY: y}))
      }, step)
  }
}

const view = page =>
  page.evaluate(() => {
    const [x, y, k] = document.querySelector("#viewport").getAttribute("transform").match(/-?[\d.]+/g).map(Number)
    return {x, y, k}
  })
const firstShape = page => page.locator(".node[data-node]:not(.is-frame)").first()
const docOf = async (page, path) => (await (await page.request.get(`/api/diagram?path=${encodeURIComponent(path)}`)).json()).doc

test("two fingers zoom around their middle and pan, wherever they land", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  const doc = await docOf(page, path)
  // The first finger lands on a shape and moves it a little before the second is there.
  const [x, y] = await centre(firstShape(page))
  const before = await view(page)
  await fingers(page, [["down", 0, x, y], ["move", 0, x - 14, y], ["down", 1, x + 86, y], ["move", 0, x - 64, y + 30], ["move", 1, x + 136, y + 30]])
  const after = await view(page)
  expect(after.k / before.k).toBeCloseTo(2, 1)
  // What was between the fingers still is.
  const at = (v, px, py) => page.evaluate(([v, px, py]) => {
    const r = document.querySelector("#canvas").getBoundingClientRect()
    return [(px - r.left - v.x) / v.k, (py - r.top - v.y) / v.k]
  }, [v, px, py])
  const [ax, ay] = await at(before, x + 36, y)
  const [bx, by] = await at(after, x + 36, y + 30)
  expect(Math.abs(ax - bx)).toBeLessThan(1)
  expect(Math.abs(ay - by)).toBeLessThan(1)
  // One finger left goes on panning; and nothing in the diagram changed.
  await fingers(page, [["up", 1, x + 136, y + 30], ["move", 0, x - 44, y + 30], ["up", 0, x - 44, y + 30], 600])
  expect((await view(page)).x - after.x).toBeCloseTo(20, 0)
  expect(await docOf(page, path)).toEqual(doc)
  await expect(page.locator("#undo")).toBeDisabled()
})

test("one finger moves a shape, and a stray second one doesn't stop it", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  const id = await firstShape(page).getAttribute("data-node")
  const before = node(await docOf(page, path), id)
  const {k} = await view(page)
  const [x, y] = await centre(firstShape(page))
  await fingers(page, [["down", 0, x, y], 100, ["move", 0, x + 40, y], 300, ["down", 1, 700, 1000], ["move", 0, x + 100, y], ["up", 1, 700, 1000], ["up", 0, x + 100, y]])
  const doc = await saved(page, path, d => node(d, id).x !== before.x)
  expect(Math.abs(node(doc, id).x - before.x - 100 / k)).toBeLessThanOrEqual(8)
  expect((await view(page)).k).toBe(k)
})

test("holding opens the menu, a double tap edits", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  const [x, y] = await centre(firstShape(page).locator('[data-part="name"]'))
  await fingers(page, [["down", 0, x, y], 700, ["up", 0, x, y]])
  await expect(page.locator('#context-menu [data-act="duplicate"]')).toBeVisible()
  await page.keyboard.press("Escape")
  await fingers(page, [500, ["down", 0, x, y], 40, ["up", 0, x, y], 80, ["down", 0, x + 9, y], 40])
  await expect(editor(page)).toBeHidden()
  await fingers(page, [["up", 0, x + 9, y]])
  await expect(editor(page)).toBeVisible()
  await expect(editor(page)).toBeFocused()
})

test("a selected shape has dots to connect from", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  const edges = (await docOf(page, path)).edges.length
  const [a, b] = [firstShape(page), page.locator(".node[data-node]:not(.is-frame)").nth(1)]
  const [from, to] = [await a.getAttribute("data-node"), await b.getAttribute("data-node")]
  const [x, y] = await centre(a)
  await fingers(page, [["down", 0, x, y], ["up", 0, x, y]])
  const dot = page.locator("#overlay .port").nth(2)
  await expect(dot).toBeVisible()
  const [px, py] = await centre(dot)
  const [tx, ty] = await centre(b)
  await fingers(page, [500, ["down", 0, px, py], ["move", 0, px + 20, py + 20], ["move", 0, tx, ty], ["up", 0, tx, ty]])
  const doc = await saved(page, path, d => d.edges.length === edges + 1)
  expect(doc.edges.at(-1)).toMatchObject({from, to})
})

test("the list and the details stay away until asked for", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  const [nav, details] = [page.locator("#sidebar"), page.locator("#inspector")]
  await expect(nav).toBeHidden()
  await expect(details).toBeHidden()
  await page.locator("#details-toggle").click()
  await expect(details).toBeVisible()
  await page.locator("#details-toggle").click()
  await expect(details).toBeHidden()
  await page.locator("#nav-toggle").click()
  await expect(nav).toBeVisible()
  await fingers(page, [["down", 0, 600, 900], ["up", 0, 600, 900]])
  await expect(nav).toBeHidden()
  // Opening a diagram closes the list; without one open it shows.
  await page.locator("#nav-toggle").click()
  await page.locator('.file:not([aria-current="page"])').first().click()
  await expect(nav).toBeHidden()
  await page.goto("about:blank")
  await page.goto("/")
  await expect(nav).toBeVisible()
})

test("the details come with a selection, and make room for it", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  const details = page.locator("#inspector")
  // The shape furthest to the right is where the panel goes.
  const id = await page.locator(".node[data-node]:not(.is-frame)").evaluateAll(xs => xs.map(x => [x.getBoundingClientRect().right, x.dataset.node]).sort((a, b) => b[0] - a[0])[0][1])
  const shape = page.locator(`.node[data-node="${id}"]`)
  const [x, y] = await centre(shape)
  await fingers(page, [["down", 0, x, y], 100])
  await expect(details).toBeHidden() // not while the finger is down
  await fingers(page, [["up", 0, x, y]])
  await expect(details).toBeVisible()
  const [s, p] = [await shape.boundingBox(), await details.boundingBox()]
  expect(s.x + s.width).toBeLessThanOrEqual(p.x + 1)
  // Closed by hand it stays closed for this shape; a press on the canvas puts it away.
  await page.locator("#details-toggle").click()
  await expect(details).toBeHidden()
  // Another shape, one that is still in view.
  const other = await page.locator(".node[data-node]:not(.is-frame):not(.sel)").evaluateAll(xs => xs.find(x => {
    const b = x.getBoundingClientRect()
    const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2]
    return cx > 130 && cx < 540 && document.elementFromPoint(cx, cy)?.closest("[data-node]") === x
  }).dataset.node)
  const [ox, oy] = await centre(page.locator(`.node[data-node="${other}"]`))
  await fingers(page, [500, ["down", 0, ox, oy], ["up", 0, ox, oy]])
  await expect(details).toBeVisible()
  await fingers(page, [500, ["down", 0, 300, 1050], ["up", 0, 300, 1050]])
  await expect(details).toBeHidden()
})

test("only a short, single tap opens the details", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  const details = page.locator("#inspector")
  const [x, y] = await centre(firstShape(page).locator('[data-part="name"]'))
  // A hold: the menu.
  await fingers(page, [["down", 0, x, y], 700, ["up", 0, x, y], 700])
  await expect(page.locator("#context-menu")).toBeVisible()
  await expect(details).toBeHidden()
  await page.keyboard.press("Escape")
  // A double tap: editing, and still no panel once that is done.
  await fingers(page, [["down", 0, x, y], 40, ["up", 0, x, y], 80, ["down", 0, x, y], 40, ["up", 0, x, y], 700])
  await expect(editor(page)).toBeVisible()
  await expect(details).toBeHidden()
  await page.keyboard.press("Enter")
  await expect(details).toBeHidden()
  // A drag.
  await fingers(page, [500, ["down", 0, x, y], ["move", 0, x + 30, y], ["move", 0, x + 60, y], ["up", 0, x + 60, y], 700])
  await expect(details).toBeHidden()
  // A tap, also on what is selected already.
  await fingers(page, [["down", 0, x + 60, y], 60, ["up", 0, x + 60, y]])
  await expect(details).toBeVisible()
})
