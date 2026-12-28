interface Node { type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[] }

/** Turns the text [2] into <cite data-n="2">, for the citations the answer really has. Code and links keep it as text. */
export default function rehypeMarkers({ numbers }: { numbers: number[] }) {
  const split = (text: string): Node[] => text.split(/(\[\d+\])/).filter(Boolean).map(part => {
    const n = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    return numbers.includes(n) ? { type: "element", tagName: "cite", properties: { dataN: n }, children: [] } : { type: "text", value: part };
  });
  const walk = (node: Node) => {
    if (!node.children || ["code", "pre", "a"].includes(node.tagName ?? "")) return;
    node.children = node.children.flatMap(child => child.type === "text" ? split(child.value ?? "") : [child]);
    node.children.forEach(walk);
  };
  return walk;
}
