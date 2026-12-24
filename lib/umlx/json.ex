defmodule Umlx.JSON do
  @moduledoc """
  Request bodies: diagrams keep the order of their keys (so their files diff well in
  git), while the body around them is a plain map, as Plug wants.
  """

  def decode!(body) do
    case Jason.decode!(body, objects: :ordered_objects) do
      %Jason.OrderedObject{values: values} -> Map.new(values)
      other -> other
    end
  end
end
