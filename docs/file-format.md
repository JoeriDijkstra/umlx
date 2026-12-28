# File format

Each diagram is one pretty-printed JSON file ending in `.uml.json`. umlx writes keys in a
fixed order, so files diff well in git, and they're easy to write by hand or generate.

```json
{
  "$schema": "https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/priv/static/schema/v1.json",
  "version": 1,
  "type": "class",
  "name": "Order model",
  "nodes": [
    {"id": "c1", "kind": "class", "x": 96, "y": 64, "name": "Customer",
     "attributes": ["- id: UUID"], "methods": ["+ placeOrder(): Order"]},
    {"id": "c2", "kind": "class", "x": 480, "y": 64, "name": "Order"}
  ],
  "edges": [
    {"id": "e1", "kind": "association", "from": "c1", "to": "c2",
     "label": "places", "fromLabel": "1", "toLabel": "0..*"}
  ]
}
```

## JSON Schema

The format is described by a JSON Schema, [`priv/static/schema/v1.json`](../priv/static/schema/v1.json).
umlx links every file to it with `"$schema"`, so VS Code and other editors check diagrams
and complete their fields as you type. You can get it from:

| Where | |
|---|---|
| `https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/priv/static/schema/v1.json` | published with the repository |
| `http://localhost:4848/schema.json` | served by `umlx serve` |
| `umlx schema` | printed |

[`umlx verify`](commands.md#verify) checks files against it, and also what a schema can't
say: ids are unique, `from` and `to` name existing nodes, and messages run between lifelines.

### Stability

Version 1 of the format (`"version": 1`, `schema/v1.json`) is stable from umlx 1.0 on.
Within it, changes are only additions: new optional keys, node kinds or connector kinds.
A file that is valid today stays valid and opens the same in every later 1.x.

A change that could break a file would be version 2, with its own schema (`v2.json`).
umlx would then still read version 1 files and convert them when it saves.

## The diagram

| Key | | |
|---|---|---|
| `version` | required | always `1` |
| `type` | required | `class`, `usecase`, `component`, `state`, `activity` or `sequence` |
| `name` | | shown in the editor; the file name is separate |
| `nodes` | required | the shapes, back to front |
| `edges` | required | the connectors, or messages on a sequence diagram |

## Nodes

| Key | | |
|---|---|---|
| `id` | required | unique within the diagram |
| `kind` | required | the shape: see below |
| `x`, `y` | required | the top left corner, in pixels; the editor snaps to a 16px grid. Files from other [formats](formats.md) may leave them out, and the editor lays such shapes out itself |
| `w`, `h` | | a minimum size: shapes grow to fit their text. A note with a `w` keeps that width and wraps its text to it |
| `name` | | a class's or state's name, a participant, a fragment's operator (`alt`, `loop`, …) |
| `stereotype` | | shown as «stereotype» |
| `abstract` | | `true` sets a class's name in italics |
| `attributes` | | lines: attributes (`- {static} count: int`), enum values, a state's activities |
| `methods` | | lines: operations (`+ {abstract} area(): float`) |
| `text` | | a note's text, a fragment's guard |
| `shape` | | a participant's look: `box`, `actor` or `database` |

| Diagram | Node kinds |
|---|---|
| all but sequence | `class` `interface` `enum` `package` `note` `actor` `usecase` `boundary` `component` `iface` `node` `database` `state` `action` `initial` `final` `flowfinal` `choice` `decision` `fork` `partition` |
| sequence | `lifeline` `fragment` `note` |

## Edges

| Key | | |
|---|---|---|
| `id` | required | unique within the diagram |
| `kind` | required | the connector: see below |
| `from`, `to` | required | node ids; the whole comes first for aggregation and composition |
| `label` | | the text along the middle |
| `fromLabel`, `toLabel` | | the text at the ends: multiplicities or roles |
| `points` | | bend points `[[x, y], …]`; without them the editor routes the line |
| `y` | sequence: required | how far down a message is |

| Diagram | Edge kinds |
|---|---|
| all but sequence | `association` `directed` `inheritance` `realization` `dependency` `aggregation` `composition` `include` `extend` `transition` |
| sequence | `sync` `async` `reply` `create` |
