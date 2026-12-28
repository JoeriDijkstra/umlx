// Holding a finger on something opens its context menu, as a right-click does. (Android
// does this by itself, Safari on an iPad doesn't.) The canvas has its own: editor.js.

export function holdForMenu(root, ms = 500) {
  let timer = null
  let start = null
  let held = false
  const cancel = () => clearTimeout(timer)
  root.addEventListener("pointerdown", e => {
    held = false
    cancel()
    if (e.pointerType !== "touch" || !e.isPrimary) return
    const {target, clientX, clientY} = e
    start = {x: clientX, y: clientY}
    timer = setTimeout(() => {
      target.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX, clientY}))
      held = true
    }, ms)
  })
  root.addEventListener("pointermove", e => start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10 && cancel())
  for (const type of ["pointerup", "pointercancel", "contextmenu"]) root.addEventListener(type, cancel)
  // Letting go is not a click on what was held.
  root.addEventListener("click", e => held && ((held = false), e.stopPropagation(), e.preventDefault()), true)
}
