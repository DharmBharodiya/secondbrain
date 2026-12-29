import { useContext } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { useInboxCount } from "../../hooks/useContentQueries";

export default function InboxNavButton({ className = "", onNavigate }: { className?: string; onNavigate: () => void }) {
  const { token, inboxOpened, setInboxOpened } = useContext(AuthContext);
  const { data: count = 0 } = useInboxCount(token ?? "");
  return <button type="button" aria-pressed={inboxOpened} onClick={() => { setInboxOpened(!inboxOpened); onNavigate(); }}
    className={`flex cursor-pointer items-center gap-2 font-semibold transition-all duration-75 hover:text-accent-ink ${inboxOpened ? "text-accent-ink" : ""} ${className}`}>
    Inbox{" "}
    {count > 0 && <>
      <span aria-hidden="true" data-testid="inbox-badge" className="rounded-full bg-accent-fill px-2 py-0.5 text-xs text-on-accent">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{`(${count} new)`}</span>
    </>}
  </button>;
}
