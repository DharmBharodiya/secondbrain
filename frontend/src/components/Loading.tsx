export default function Loading({ message = "Loading..." }: { message?: string }) {
  return <p role="status" aria-live="polite" className="p-4 text-center">{message}</p>;
}
