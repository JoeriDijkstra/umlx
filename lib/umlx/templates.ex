defmodule Umlx.Templates do
  @moduledoc """
  What a new diagram starts with: nothing, or a small example of its type. Used by
  both wizards (`umlx new` and the editor's New diagram dialog).

  The diagram format (see also priv/static/js/model.js):

      {"version": 1, "type": "class", "name": "Orders",
       "nodes": [{"id", "kind", "x", "y", "w"?, "h"?, "name", ...kind's fields}],
       "edges": [{"id", "kind", "from", "to", "label"?, "fromLabel"?, "toLabel"?,
                  "points"?: [[x, y]], "y"?: number (sequence messages)}]}
  """

  @types [
    {"class", "Class diagram", "Classes, interfaces and enums, and how they relate"},
    {"usecase", "Use case diagram", "Actors and what they do with a system"},
    {"component", "Component diagram", "Parts of a system, their interfaces and dependencies"},
    {"state", "State machine", "States of one thing and the transitions between them"},
    {"activity", "Activity diagram", "A flow of actions, decisions and parallel work"},
    {"sequence", "Sequence diagram", "Messages between participants, in time order"}
  ]

  def types, do: for({id, label, about} <- @types, do: %{id: id, label: label, about: about})

  def label(type), do: Enum.find_value(@types, type, fn {id, label, _} -> id == type && label end)

  def nodes_and_edges(_type, "blank"), do: {[], []}
  def nodes_and_edges(type, "example"), do: example(type)
  def nodes_and_edges(_type, _), do: {[], []}

  defp example("class") do
    {[
       n("c1", "class", 96, 64,
         name: "Customer",
         attributes: ["- id: UUID", "- name: String", "- email: String"],
         methods: ["+ placeOrder(items: Item[]): Order"]
       ),
       n("c2", "class", 512, 64,
         name: "Order",
         attributes: ["- id: UUID", "- placedAt: DateTime", "- status: OrderStatus"],
         methods: ["+ total(): Money", "+ cancel(): void"]
       ),
       n("c3", "class", 512, 352,
         name: "OrderLine",
         attributes: ["- quantity: int", "- price: Money"],
         methods: []
       ),
       n("c4", "enum", 912, 64,
         name: "OrderStatus",
         attributes: ["PLACED", "PAID", "SHIPPED", "CANCELLED"]
       ),
       n("c5", "interface", 96, 352, name: "Payable", methods: ["+ pay(amount: Money): Receipt"]),
       n("c6", "note", 912, 352, text: "Totals are computed,\nnever stored.")
     ],
     [
       e("e1", "association", "c1", "c2", label: "places", fromLabel: "1", toLabel: "0..*"),
       e("e2", "composition", "c2", "c3", fromLabel: "1", toLabel: "1..*"),
       e("e3", "directed", "c2", "c4"),
       e("e4", "realization", "c2", "c5")
     ]}
  end

  defp example("usecase") do
    {[
       n("b1", "boundary", 288, 48, w: 400, h: 432, name: "Web shop"),
       n("a1", "actor", 96, 160, name: "Customer"),
       n("a2", "actor", 816, 160, name: "Payment provider"),
       n("u1", "usecase", 384, 112, name: "Browse products"),
       n("u2", "usecase", 384, 224, name: "Check out"),
       n("u3", "usecase", 384, 352, name: "Log in")
     ],
     [
       e("e1", "association", "a1", "u1"),
       e("e2", "association", "a1", "u2"),
       e("e3", "include", "u2", "u3"),
       e("e4", "association", "u2", "a2")
     ]}
  end

  defp example("component") do
    {[
       n("k1", "component", 96, 96, name: "Web app"),
       n("k2", "component", 448, 96, name: "Order service"),
       n("k3", "iface", 336, 112, name: "REST"),
       n("k4", "database", 480, 320, name: "Orders DB"),
       n("k5", "component", 800, 96, name: "Payments"),
       n("k6", "node", 784, 288, name: "Message bus")
     ],
     [
       e("e1", "dependency", "k1", "k3"),
       e("e2", "association", "k3", "k2"),
       e("e3", "dependency", "k2", "k4", label: "SQL"),
       e("e4", "dependency", "k2", "k5"),
       e("e5", "dependency", "k2", "k6", label: "events")
     ]}
  end

  defp example("state") do
    {[
       n("s0", "initial", 112, 128),
       n("s1", "state", 224, 112, name: "Draft"),
       n("s2", "state", 480, 112, name: "Submitted", attributes: ["entry / notify reviewer"]),
       n("s3", "choice", 768, 128),
       n("s4", "state", 864, 32, name: "Approved"),
       n("s5", "state", 864, 224, name: "Rejected"),
       n("s6", "final", 1104, 128)
     ],
     [
       e("e1", "transition", "s0", "s1"),
       e("e2", "transition", "s1", "s2", label: "submit"),
       e("e3", "transition", "s2", "s3", label: "review"),
       e("e4", "transition", "s3", "s4", label: "[ok]"),
       e("e5", "transition", "s3", "s5", label: "[not ok]"),
       e("e6", "transition", "s5", "s1", label: "revise", points: [[912, 336], [304, 336]]),
       e("e7", "transition", "s4", "s6")
     ]}
  end

  defp example("activity") do
    {[
       n("a0", "initial", 352, 32),
       n("a1", "action", 288, 112, name: "Receive order"),
       n("a2", "decision", 352, 224),
       n("a3", "action", 496, 216, name: "Reject order"),
       n("a4", "fork", 256, 336, w: 256),
       n("a5", "action", 192, 416, name: "Pack items"),
       n("a6", "action", 448, 416, name: "Charge card"),
       n("a7", "fork", 256, 528, w: 256),
       n("a8", "action", 288, 592, name: "Ship"),
       n("a9", "final", 352, 704)
     ],
     [
       e("e1", "transition", "a0", "a1"),
       e("e2", "transition", "a1", "a2"),
       e("e3", "transition", "a2", "a3", label: "[out of stock]"),
       e("e4", "transition", "a2", "a4", label: "[in stock]"),
       e("e5", "transition", "a4", "a5"),
       e("e6", "transition", "a4", "a6"),
       e("e7", "transition", "a5", "a7"),
       e("e8", "transition", "a6", "a7"),
       e("e9", "transition", "a7", "a8"),
       e("e10", "transition", "a8", "a9")
     ]}
  end

  defp example("sequence") do
    {[
       n("p1", "lifeline", 96, 48, name: "Customer", shape: "actor"),
       n("p2", "lifeline", 336, 48, name: "Web app", shape: "box"),
       n("p3", "lifeline", 576, 48, name: "Order service", shape: "box"),
       n("p4", "lifeline", 816, 48, name: "Database", shape: "database"),
       n("f1", "fragment", 304, 368, w: 576, h: 128, name: "alt", text: "[in stock]")
     ],
     [
       e("m1", "sync", "p1", "p2", label: "place order", y: 176),
       e("m2", "sync", "p2", "p3", label: "createOrder(items)", y: 224),
       e("m3", "sync", "p3", "p4", label: "INSERT order", y: 272),
       e("m4", "reply", "p4", "p3", label: "id", y: 320),
       e("m5", "async", "p3", "p3", label: "reserve stock", y: 416),
       e("m6", "reply", "p3", "p2", label: "order", y: 544),
       e("m7", "reply", "p2", "p1", label: "confirmation", y: 592)
     ]}
  end

  defp example(_), do: {[], []}

  defp n(id, kind, x, y, fields \\ []) do
    object([id: id, kind: kind, x: x, y: y] ++ fields)
  end

  defp e(id, kind, from, to, fields \\ []) do
    object([id: id, kind: kind, from: from, to: to] ++ fields)
  end

  @doc "A JSON object with its keys in the order given (and as strings)."
  def object(fields), do: Jason.OrderedObject.new(for {k, v} <- fields, do: {to_string(k), v})
end
