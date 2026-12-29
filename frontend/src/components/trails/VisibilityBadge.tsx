export default function VisibilityBadge({ value }: { value: "public" | "private" }) {
  return <span className={`inline-block w-fit rounded-full px-2 py-0.5 text-xs ${value === "public" ? "bg-green-100 text-green-900" : "bg-gray-200 text-gray-900"}`}>{value === "public" ? "Public" : "Private"}</span>;
}
