import { useContext, useId } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { useEchoes } from "../../hooks/useEchoes";
import EchoList from "./EchoList";

export default function RelatedItems({ contentId, onOpenItem }: { contentId: string; onOpenItem: (id: string) => Promise<void> }) {
  const { token } = useContext(AuthContext);
  const state = useEchoes(token ?? "", contentId);
  const headingId = useId();
  if (!state.echoes.length) return null;
  return <section aria-labelledby={headingId} className="mt-6 md:col-span-2">
    <h2 id={headingId} className="mb-2 font-bold">Related in your archive</h2>
    <EchoList state={state} onOpenItem={onOpenItem} className="grid grid-cols-1 gap-2 sm:grid-cols-3" />
  </section>;
}
