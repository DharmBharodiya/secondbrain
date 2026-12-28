import { useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash } from "lucide-react";
import { AuthContext } from "../../Context/AuthContext";
import { ListConversations } from "../../services/AskService";
import { formatContentDate } from "../../lib/dates";
import type { AskState } from "./useAsk";

export default function ConversationList({ state: { conversationId, hidden, openConversation, remove }, onOpened, onRemoved }: { state: AskState; onOpened: () => void; onRemoved: () => void }) {
  const { token } = useContext(AuthContext);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["askConversations", token], queryFn: ({ signal }) => ListConversations(token!, signal), enabled: !!token, staleTime: 0,
  });
  if (isPending) return <p role="status" className="text-sm">Loading conversations...</p>;
  if (isError && !data) return <div role="alert" className="text-sm">Unable to load your conversations. <button type="button" className="cursor-pointer underline" onClick={() => { void refetch(); }}>Retry</button></div>;
  const shown = data.filter(({ id }) => !hidden.includes(id));
  if (!shown.length) return <p className="text-sm">No conversations yet. They are kept for 30 days after the last message.</p>;
  return <ul aria-label="Conversations" className="space-y-1 text-sm">
    {shown.map(conversation => <li key={conversation.id} className="flex items-center gap-1">
      <button type="button" aria-current={conversation.id === conversationId || undefined} onClick={() => { onOpened(); void openConversation(conversation.id); }}
        className="min-w-0 flex-1 cursor-pointer rounded-lg px-3 py-2 text-left hover:bg-gray-500/20 aria-[current=true]:bg-orange-500/20">
        <span className="block truncate">{conversation.title}</span>{" "}
        <span className="block text-xs opacity-80">{formatContentDate(conversation.updatedAt)}</span>
      </button>
      <button type="button" aria-label={`Delete conversation: ${conversation.title}`} className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-gray-500/20"
        onClick={() => { remove(conversation); onRemoved(); }}><Trash size={16} aria-hidden="true" /></button>
    </li>)}
  </ul>;
}
