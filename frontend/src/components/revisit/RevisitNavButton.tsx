import { useContext } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { useRevisitToday } from "../../hooks/useRevisit";

export default function RevisitNavButton({ className = "", onNavigate }: { className?: string; onNavigate: () => void }) {
  const { token, revisitOpened, setRevisitOpened } = useContext(AuthContext);
  const { data } = useRevisitToday(token ?? "");
  const remaining = data?.remaining ?? 0;
  return <button type="button" aria-pressed={revisitOpened} onClick={() => { setRevisitOpened(!revisitOpened); onNavigate(); }}
    className={`flex cursor-pointer items-center gap-2 font-semibold transition-all duration-75 hover:text-accent-ink ${revisitOpened ? "text-accent-ink" : ""} ${className}`}>
    Revisit{" "}
    {remaining > 0 && <>
      <span aria-hidden="true" data-testid="revisit-badge" className="rounded-full bg-accent-fill px-2 py-0.5 text-xs text-on-accent">{remaining}</span>
      <span className="sr-only">{`(${remaining} left today)`}</span>
    </>}
  </button>;
}
