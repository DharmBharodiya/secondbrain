import { useContext, useEffect, useRef, useState } from "react";
import { MessagesSquare, Plus } from "lucide-react";
import { Input } from "../ui/Fields";
import { ApiError } from "../../api/client";
import { AuthContext } from "../../Context/AuthContext";
import type { AskMessage } from "../../../../backend/src/shared/ask";
import AskAnswer from "./AskAnswer";
import ConversationList from "./ConversationList";
import { AskFailure, AskProgress } from "./AskStatus";
import { QUESTION_MAX, type AskState } from "./useAsk";

const headerButton = "flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm hover:bg-gray-500/20 disabled:cursor-default disabled:opacity-60 aria-expanded:bg-gray-500/20";
const bubble = "ml-auto w-fit max-w-[85%] rounded-lg rounded-br-none bg-orange-700 px-3 py-2 text-sm text-white whitespace-pre-wrap wrap-break-word";
// The answer without its markers, link addresses and Markdown signs.
const spoken = ({ content }: AskMessage) => content.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]*>/g, "").replace(/\s?\[\d+\]/g, "").replace(/[*_`#>]/g, "");

interface Props { state: AskState; onOpenItem: (id: string) => Promise<void>; onSearch: (question: string) => void; onSettings: () => void }
export default function AskPanel({ state, onOpenItem, onSearch, onSettings }: Props) {
  const { token } = useContext(AuthContext);
  const { messages, asked, status, error, draft, notice, undoable } = state;
  const [listOpen, setListOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef<HTMLParagraphElement>(null);
  const focusInput = () => input.current?.focus();
  useEffect(() => { latest.current?.scrollIntoView?.({ block: "start" }); }, [messages.length, asked]);

  // Only an answer that arrives while the panel is open is read out, not a conversation opened from the list.
  const [heard, setHeard] = useState({ count: messages.length, status, text: "" });
  if (heard.count !== messages.length || heard.status !== status) {
    const arrived = heard.status === "asking" && messages.length > 0 && messages.length !== heard.count;
    setHeard({ count: messages.length, status, text: arrived ? spoken(messages[messages.length - 1]) : status === "idle" && heard.count === messages.length ? heard.text : "" });
  }

  const openItem = async (id: string) => {
    state.setNotice("");
    try { await onOpenItem(id); } catch (error) {
      const gone = error instanceof ApiError && error.status === 404;
      if (gone) state.forgetItem(id);
      state.setNotice(gone ? "This item has been deleted." : "Unable to open this item. Try again.");
    }
  };
  const ask = (question: string, options?: { fresh: boolean }) => { setListOpen(false); focusInput(); void state.ask(question, options); };
  const lastQuestion = messages.length - 2;

  return <>
    <header className="flex items-center gap-1 border-b border-gray-400/40 py-1 pr-14 pl-4">
      <h2 className="mr-auto font-advercase text-lg">Ask Archive</h2>
      <button type="button" className={headerButton} aria-expanded={listOpen && status !== "asking"} disabled={status === "asking"} onClick={() => setListOpen(!listOpen)}><MessagesSquare size={16} aria-hidden="true" />Conversations</button>
      <button type="button" className={headerButton} onClick={() => { state.newChat(); setListOpen(false); focusInput(); }}><Plus size={16} aria-hidden="true" />New chat</button>
    </header>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {listOpen && status !== "asking" ? <ConversationList state={state} onOpened={() => { setListOpen(false); focusInput(); }} onRemoved={focusInput} /> : <>
        {!messages.length && !asked && status === "idle" && <p className="text-sm opacity-80">Ask a question about what you've saved. Answers come only from your own items, with their sources.</p>}
        {status === "loading" && <p role="status" className="text-sm">Loading the conversation...</p>}
        {messages.map((message, index) => message.role === "user"
          ? <p key={index} ref={index === lastQuestion && !asked ? latest : undefined} className={bubble}><span className="sr-only">You: </span>{message.content}</p>
          : <AskAnswer key={index} message={message} question={messages[index - 1]?.content ?? ""} onOpenItem={id => { void openItem(id); }} onSearch={onSearch} />)}
        {asked && <p ref={latest} className={bubble}><span className="sr-only">You: </span>{asked}</p>}
        {status === "asking" && <AskProgress onCancel={() => { state.cancel(); focusInput(); }} />}
        {!!error && asked && <AskFailure error={error} onRetry={() => ask(asked)} onRestart={() => ask(asked, { fresh: true })} onSettings={onSettings} />}
      </>}
    </div>
    <p aria-live="polite" className="sr-only">{heard.text}</p>
    {notice && <p role="alert" className="px-4 pb-2 text-sm">{notice}</p>}
    <div role="status">{undoable && <div className="mx-4 mb-2 flex items-center gap-3 rounded-lg bg-neutral-800 px-3 py-2 text-sm text-white">
      <span className="flex-1">Conversation deleted.</span>
      <button type="button" className="min-h-8 cursor-pointer px-2 font-semibold underline" onClick={() => { state.undo(); focusInput(); }}>Undo</button>
    </div>}</div>
    <form className="flex gap-2 border-t border-gray-400/40 p-4" onSubmit={event => { event.preventDefault(); if (status === "idle" && draft.trim()) ask(draft); }}>
      <Input ref={input} autoFocus label="Ask about your saved items" placeholder="Ask about your saved items..." maxLength={QUESTION_MAX} autoComplete="off" value={draft}
        onChange={event => state.setDraft(event.target.value)} className="min-w-0 flex-1 rounded-md border-2 border-orange-700 bg-transparent px-3 py-2 text-base md:text-sm" />
      <button type="submit" disabled={!token || status !== "idle"} className="cursor-pointer rounded-md bg-orange-700 px-4 py-2 font-bold text-white disabled:cursor-default disabled:opacity-60">Ask</button>
    </form>
  </>;
}
