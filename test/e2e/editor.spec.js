// The editor, driven the way a person drives it: in Chromium, Firefox and WebKit.
const {test, expect} = require("@playwright/test")
const {openExample, saved, node, humanDblclick, centre, editor} = require("./helpers")

const TYPES = ["class", "usecase", "component", "state", "activity", "sequence"]
const mod = "ControlOrMeta"

test.describe("every diagram type", () => {
  for (const type of TYPES) {
    test(`${type}: opens, moves a shape, saves`, async ({page, browserName}) => {
      const path = await openExample(page, type, browserName)
      const first = page.locator(".node[data-node]:not(.is-frame)").first()
      const id = await first.getAttribute("data-node")
      const before = node((await (await page.request.get(`/api/diagram?path=${encodeURIComponent(path)}`)).json()).doc, id)
      const [x, y] = await centre(first)
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 60, y + 40, {steps: 6})
      await page.mouse.up()
      await saved(page, path, doc => node(doc, id).x !== before.x)
    })
  }
})

test("double-click edits the name of any shape with one", async ({page, browserName}) => {
  for (const type of TYPES) {
    await openExample(page, type, browserName)
    const ids = await page.locator(".node[data-node]").evaluateAll(xs => xs.map(x => x.dataset.node))
    for (const id of ids) {
      const name = await page.locator(`.node[data-node="${id}"] [data-part="name"]`).first()
      if (!(await name.count())) continue // start and end dots, fork bars: no text
      const box = await page.locator(`.node[data-node="${id}"]`).boundingBox()
      // Inside a frame (fragment, boundary) the middle lets clicks through; elsewhere, the name.
      const isFrame = await page.locator(`.node[data-node="${id}"]`).evaluate(g => g.classList.contains("is-frame"))
      const [x, y] = isFrame ? [box.x + box.width / 2, box.y + box.height / 2] : await centre(name)
      await humanDblclick(page, x, y)
      await expect(editor(page), `${type} ${id}`).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(editor(page)).toBeHidden()
      await page.keyboard.press("Escape")
    }
  }
})

test("a participant's lifeline edits the participant", async ({page, browserName}) => {
  await openExample(page, "sequence", browserName)
  const line = page.locator('[data-lifeline="p2"]')
  const b = await line.boundingBox()
  await humanDblclick(page, b.x + b.width / 2, b.y + b.height * 0.7)
  await expect(editor(page)).toHaveValue("Web app")
})

test("a class's attributes and operations, line by line", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  await humanDblclick(page, ...(await centre(page.locator('.node[data-node="c2"] [data-row="1"][data-part="attributes"]'))))
  await expect(editor(page)).toHaveValue("- placedAt: DateTime")
  await page.keyboard.type("createdAt: Instant") // replaces the selected text, keeps "- "
  await page.keyboard.press("Enter") // a new line below, with the same visibility
  await expect(editor(page)).toHaveValue("- ")
  await page.keyboard.type("+ version: int") // a typed visibility replaces it
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter") // Enter on an empty line finishes
  await expect(editor(page)).toBeHidden()
  const doc = await saved(page, path, d => node(d, "c2").attributes.length === 4)
  expect(node(doc, "c2").attributes).toEqual(["- id: UUID", "- createdAt: Instant", "+ version: int", "- status: OrderStatus"])

  // Undo takes back the last line, redo puts it back.
  await page.keyboard.press(`${mod}+z`)
  await saved(page, path, d => node(d, "c2").attributes.length === 3)
  await page.keyboard.press(`${mod}+Shift+z`)
  await saved(page, path, d => node(d, "c2").attributes.length === 4)
})

test("notes keep their width, wrap, and Enter finishes", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  const note = page.locator('.node[data-node="c6"]')
  const width = (await note.boundingBox()).width
  await humanDblclick(page, ...(await centre(note)))
  await page.keyboard.press(`${mod}+End`)
  await page.keyboard.type(" They are derived from the line items whenever an order is read.")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("A new line")
  await page.keyboard.press("Enter")
  await expect(editor(page)).toBeHidden()
  const doc = await saved(page, path, d => /A new line$/.test(node(d, "c6").text))
  expect(node(doc, "c6").text.split("\n")).toHaveLength(3)
  expect(node(doc, "c6").w).toBeGreaterThan(0)
  expect(Math.abs((await note.boundingBox()).width - width)).toBeLessThan(2)
})

test("the panel's list: add, type, reorder", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  await page.locator('.node[data-node="c3"] [data-part="name"]').click()
  await page.locator('.panel-icon[data-entry-add="methods"]').click()
  await page.keyboard.type("subtotal(): Money")
  await page.keyboard.press("Enter")
  await page.keyboard.type("# discount(): Money")
  await page.keyboard.press("Alt+ArrowUp")
  const doc = await saved(page, path, d => (node(d, "c3").methods || []).length === 2)
  expect(node(doc, "c3").methods).toEqual(["# discount(): Money", "+ subtotal(): Money"])
})

test("the grip drags and right-clicks a fragment", async ({page, browserName}) => {
  const path = await openExample(page, "sequence", browserName)
  const frame = await page.locator('.node[data-node="f1"]').boundingBox()
  // Into the fragment's empty middle, then up to its grip.
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
  const grip = page.locator('.grip[data-node="f1"] .grip-pill')
  await expect(grip).toBeVisible()
  const [gx, gy] = await centre(grip)
  await page.mouse.move(gx, gy, {steps: 8})
  await page.mouse.down()
  await page.mouse.move(gx + 50, gy + 30, {steps: 6})
  await page.mouse.up()
  await saved(page, path, d => node(d, "f1").x !== 304)

  const [rx, ry] = await centre(grip)
  await page.mouse.click(rx, ry, {button: "right"})
  await expect(page.locator(":popover-open .menu-item", {hasText: "Delete"})).toBeVisible()
})

test("double-click the canvas to add a shape", async ({page, browserName}) => {
  const path = await openExample(page, "class", browserName)
  const before = await page.locator(".node[data-node]").count()
  await humanDblclick(page, 1000, 760)
  await expect(page.locator("#add-menu")).toBeVisible()
  await page.keyboard.type("note")
  await page.keyboard.press("Enter")
  await expect(page.locator(".node[data-node]")).toHaveCount(before + 1)
  await saved(page, path, d => d.nodes.length === before + 1)
})

test("export as SVG", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  await page.locator("#export").click()
  const download = page.waitForEvent("download")
  await page.locator('[data-export="svg"]').click()
  const file = await (await download).path()
  const svg = require("fs").readFileSync(file, "utf8")
  expect(svg).toContain("<svg")
  expect(svg).toMatch(/<text[^>]*>[^<]+<\/text>/)
})

test("Ctrl+K finds and opens a diagram", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  const other = await openExample(page, "state", browserName)
  await page.mouse.click(1000, 760)
  await page.keyboard.press(`${mod}+k`)
  await expect(page.locator("#qo-input")).toBeFocused()
  await page.keyboard.type("class")
  await page.keyboard.press("Enter")
  await expect(page).not.toHaveURL(new RegExp(encodeURIComponent(other)))
  await expect(page.locator('.node[data-node="c2"]')).toBeVisible()
})

test("Tab moves the selection between shapes, and it is announced", async ({page, browserName}) => {
  await openExample(page, "class", browserName)
  await page.locator("#canvas").focus()
  await page.keyboard.press("Tab")
  await expect(page.locator(".node.sel")).toHaveCount(1)
  const first = await page.locator(".node.sel").getAttribute("data-node")
  await expect(page.locator("#announce")).toContainText("selected")
  await page.keyboard.press("Tab")
  await expect(page.locator(".node.sel")).not.toHaveAttribute("data-node", first)
  await page.keyboard.press("Shift+Tab")
  await expect(page.locator(".node.sel")).toHaveAttribute("data-node", first)
  // Enter edits the selected shape.
  await page.keyboard.press("Enter")
  await expect(editor(page)).toBeVisible()
})
