import { useContext } from "react";
import { AuthContext } from "../../Context/AuthContext";

export default function TrailsNavButton({ className = "", onNavigate }: { className?: string; onNavigate: () => void }) {
  const { trailsOpened, setTrailsOpened } = useContext(AuthContext);
  return <button type="button" aria-pressed={trailsOpened} onClick={() => { setTrailsOpened(!trailsOpened); onNavigate(); }}
    className={`flex cursor-pointer items-center gap-2 font-semibold transition-all duration-75 hover:text-accent-ink ${trailsOpened ? "text-accent-ink" : ""} ${className}`}>Trails</button>;
}
