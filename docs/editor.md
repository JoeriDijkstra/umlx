# The editor

![The umlx editor](images/editor.png)

The sidebar lists the diagrams in the served folder, the canvas in the middle shows the
open one, and the panel on the right edits whatever is selected.

## Diagram types

| Type | Shapes | Connectors |
|---|---|---|
| `class` | class, interface, enum, package, note | association, directed, generalization, realization, dependency, aggregation, composition |
| `usecase` | actor, use case, system boundary, note | association, include, extend, generalization, dependency |
| `component` | component, provided interface, node, database, package, note | dependency, association, directed, realization |
| `state` | start, state, choice, fork/join, end, note | transition |
| `activity` | start, action, decision, fork/join, partition, end, flow end, note | transition |
| `sequence` | participant (box, actor or database), fragment (alt, opt, loop, …), note | synchronous, asynchronous, reply, create |

The dock on the left offers each type's own shapes. Every shape of the other types (all
but sequence) can be added too: double-click or right-click the canvas and search.

## Working on the canvas

| To | Do |
|---|---|
| Add a shape | Drag it from the dock, or double-click the canvas and search |
| Connect two shapes | Hover a shape and drag one of its dots onto the other. Let go on empty canvas to add a new, connected shape |
| Pick the kind of connector | The buttons in the toolbar set it for new connectors; right-click a connector to change it |
| Bend a connector | Drag one of its segments. Connectors stay orthogonal |
| Reattach a connector | Drag its end onto another shape |
| Straighten a connector | Right-click it → Reset route |
| Edit text | Double-click it, or select and press Enter |
| Edit one attribute or operation | Double-click that line; **Enter** adds a line below it, **↑/↓** go to the next one, **Backspace** in an empty line removes it |
| Add an attribute or operation | Double-click the empty space under the last line |
| Edit a multiplicity | Double-click it, at the end of the connector |
| Select several | Shift+click, or Shift+drag an area |
| Move a group | Moving a package, system boundary, partition or fragment moves what's inside |
| Grab any shape | The grip (⠿) above its top-left corner shows on hover: drag it to move the shape, right-click it for the shape's menu. Handy for packages and fragments, whose inside belongs to the canvas, and for small shapes |
| Line things up | Select several, then Align or Distribute in the panel |

### On a tablet

| To | Do |
|---|---|
| Move around and zoom | Drag the canvas with one finger, or use two fingers anywhere, also on a shape |
| Move a shape | Drag it |
| Change its details | Tap it once: the details panel opens, and closes when you tap the canvas |
| Edit text | Double-tap it |
| Open the menu | Hold a finger on a shape, a connector, the canvas, or a file in the list |
| Connect two shapes | Tap a shape and drag one of the dots around it onto the other |
| Open another diagram | The button at the top left shows the list |

A narrow browser window hides the list and the panel in the same way. To reach umlx from a
tablet, see [From another device](commands.md#from-another-device).

On a **sequence diagram**, drag from one lifeline to another to send a message, and drag
a message up or down to reorder it.

Attributes, operations, enum values and activities are edited as a list in the panel on
the right:

| To | Do |
|---|---|
| add a row | **Add …**, or **Enter** in a row (in the middle of the text, it splits the row) |
| remove one | the **×** on the row, or **Backspace** in an empty row |
| reorder | drag the grip on the left, or **Alt+↑/↓** |
| set the visibility | the symbol in front (**+** public, **−** private, **#** protected, **~** package), or type it first: `# name` |
| make it static or abstract | the **S** (underlined) and **A** (italic) toggles |
| paste many | paste several lines into a row: each becomes a row |

**Edit as text** switches to one line per item, for bulk edits; the panel remembers which
you prefer. In the file, a line is `- name: Type` or `+ name(arg: Type): Result`, with
`{static}` and `{abstract}` as markers (`+ {static} count(): int`); a line starting with
`static` is also underlined.

## Files and folders

- **Ctrl+K** (⌘K on a Mac) finds a diagram by a few letters of its name or path. Enter
  opens it, Shift+Enter opens it in a new tab.
- Right-click a diagram in the sidebar to open it in a new tab, rename or move it,
  duplicate it, copy its path or delete it.
- Right-click a folder to make a diagram or a folder in it, or to rename, move or delete
  it. Only folders without files in them can be deleted. The folder button next to
  *Diagrams* makes a new folder.

## Saving

There's no save button: the editor writes each change to the file a moment later. If the
file changes on disk while it's open (a text editor, `git pull`, another tab), the editor
reloads it, or, if you have changes that aren't saved yet, asks which version to keep.

Files in a [format](formats.md) that umlx can only read open with a banner: you can look
around and change things, but saving needs a copy in umlx's own format.

## Exporting

**Export** in the toolbar saves the diagram as SVG or PNG (twice the screen resolution,
with or without a background).

## Shortcuts

On a Mac, use ⌘ for Ctrl. `?` shows this list in the editor.

| Canvas | |
|---|---|
| Drag, scroll | Pan |
| Ctrl+scroll, pinch | Zoom at the pointer |
| Space+drag | Pan from anywhere |
| Shift+drag | Select an area |
| Double-click | Add a shape |
| `+` `−` | Zoom in, out |
| `0` | Actual size |
| `1` | Fit everything |
| `2` | Zoom to the selection |
| `M` | Overview map |
| Alt+drag | Move off the grid |

| Editing | |
|---|---|
| Enter | Edit text |
| Tab, Shift+Tab | Select the next or previous shape, in reading order (while editing text: the next part) |
| Enter | In a line of a list: a new line below; in an empty one: done |
| Shift+Enter | A new line in a name or a note (Enter finishes) |
| Esc | Cancel, deselect |
| Delete | Delete |
| Ctrl+D | Duplicate |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut, paste (also between diagrams and tabs) |
| Ctrl+A | Select all |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Arrow keys | Nudge (with Shift: a grid step) |
| Ctrl+S | Save now |
| Ctrl+K | Go to a diagram |
