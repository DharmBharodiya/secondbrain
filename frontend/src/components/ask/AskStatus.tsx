import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";

const action = "cursor-pointer rounded-md border border-current px-3 py-2 font-semibold";

// The server answers in one go, so the second step is a guess: searching normally takes about a second.
const SEARCHING_MS = 1500;
export function AskProgress({ onCancel }: { onCancel: () => void }) {
  const [writing, setWriting] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setWriting(true), SEARCHING_MS); return () => clearTimeout(timer); }, []);
  return <div className="flex flex-wrap items-center gap-3 text-sm">
    <p role="status">{writing ? "Writing an answer..." : "Searching your archive..."}</p>
    <button type="button" className={action} onClick={onCancel}>Cancel</button>
  </div>;
}

function describe(error: unknown): { text: string; retry?: boolean; settings?: boolean; restart?: boolean } {
  if (!(error instanceof ApiError)) return { text: "Unable to get an answer. Try again.", retry: true };
  if (error.code === "ai_unavailable") return error.status === 403
    ? { text: "AI features are turned off for your account.", settings: true, retry: true }
    : { text: "AI features are not available right now." };
  if (error.status === 429) return { text: "You've reached the limit for questions. Wait a while, then try again.", retry: true };
  if (error.code === "timeout") return { text: "The AI took too long, try again.", retry: true };
  if (error.code === "provider_busy") return { text: "The AI service is busy. Try again in a moment.", retry: true };
  if (error.status === 404) return { text: "This conversation no longer exists.", restart: true };
  if (error.status === 0) return { text: "Unable to connect. Check your connection and try again.", retry: true };
  return { text: "Unable to get an answer. Try again.", retry: true };
}
export function AskFailure({ error, onRetry, onRestart, onSettings }: { error: unknown; onRetry: () => void; onRestart: () => void; onSettings: () => void }) {
  const { text, retry, settings, restart } = describe(error);
  return <div className="rounded-lg border border-red-700/50 p-3 text-sm">
    <p role="alert">{text}</p>
    {(retry || settings || restart) && <div className="mt-2 flex flex-wrap gap-2">
      {settings && <button type="button" className={action} onClick={onSettings}>Open AI features in Settings</button>}
      {retry && <button type="button" className={action} onClick={onRetry}>Retry</button>}
      {restart && <button type="button" className={action} onClick={onRestart}>Ask in a new chat</button>}
    </div>}
  </div>;
}
