import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { AskQuestion, DeleteConversation, GetConversation } from "../../services/AskService";
import type { AskConversationSummary, AskMessage } from "../../../../backend/src/shared/ask";

export const QUESTION_MAX = 500;
const UNDO_MS = 10000;
const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** The state behind the Ask panel. It lives outside the panel, so closing the panel loses nothing. */
export function useAsk(token: string) {
  const client = useQueryClient();
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<AskMessage[]>([]);
  // The question being answered, or the one that failed. It joins the messages together with its answer.
  const [asked, setAsked] = useState<string>();
  const [status, setStatus] = useState<"idle" | "asking" | "loading">("idle");
  const [error, setError] = useState<unknown>();
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  // One request at a time: whoever holds this may change the conversation.
  const current = useRef<AbortController | null>(null);

  const start = (next: "asking" | "loading") => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller; setStatus(next); setError(undefined); setNotice("");
    return controller;
  };
  const finish = (controller: AbortController) => {
    if (current.current !== controller) return;
    current.current = null; setStatus("idle");
  };
  const refreshList = () => { void client.invalidateQueries({ queryKey: ["askConversations", token] }); };

  const newChat = () => {
    current.current?.abort(); current.current = null;
    setStatus("idle"); setConversationId(undefined); setMessages([]); setAsked(undefined); setError(undefined); setNotice("");
  };
  const ask = async (text: string, { fresh = false } = {}) => {
    const question = text.trim().slice(0, QUESTION_MAX);
    if (!question || !token) return;
    // A question from the palette waits in the box while another is being answered.
    if (current.current) { setDraft(question); return; }
    if (fresh) newChat();
    const controller = start("asking");
    setAsked(question); setDraft("");
    try {
      const { answer, citations, confidence, conversationId: id } = await AskQuestion(token, { question, ...(conversationId && !fresh ? { conversationId } : {}) }, controller.signal);
      if (controller.signal.aborted) return;
      setMessages(before => [...before, { role: "user", content: question, citations: [] }, { role: "assistant", content: answer, citations, confidence }]);
      setConversationId(id); setAsked(undefined); refreshList();
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally { finish(controller); }
  };
  const cancel = () => {
    current.current?.abort(); current.current = null;
    setStatus("idle"); setDraft(draft => draft || asked || ""); setAsked(undefined);
  };
  const openConversation = async (id: string) => {
    newChat();
    const controller = start("loading");
    try {
      const conversation = await GetConversation(token, id, controller.signal);
      if (controller.signal.aborted) return;
      setConversationId(id); setMessages(conversation.messages);
    } catch (error) {
      if (controller.signal.aborted) return;
      setNotice(isGone(error) ? "This conversation no longer exists." : "Unable to open this conversation. Try again.");
      if (isGone(error)) refreshList();
    } finally { finish(controller); }
  };
  /** Shows a cited item as deleted once opening it has shown that it is. */
  const forgetItem = (id: string) => setMessages(before => before.map(message => ({ ...message,
    citations: message.citations.map(citation => citation.item?.id === id ? { n: citation.n, item: null } : citation) })));

  // A deletion is only sent once it can no longer be undone.
  const [hidden, setHidden] = useState<string[]>([]);
  const [undoable, setUndoable] = useState<AskConversationSummary>();
  const deletion = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const takeDeletion = () => {
    const waiting = deletion.current;
    if (waiting) clearTimeout(waiting.timer);
    deletion.current = null; setUndoable(undefined);
    return waiting?.id;
  };
  const show = (id: string) => setHidden(before => before.filter(other => other !== id));
  const commitDeletion = async () => {
    const id = takeDeletion();
    if (!id) return;
    try { await DeleteConversation(token, id); } catch (error) {
      if (!isGone(error)) { show(id); setNotice("Unable to delete the conversation. Try again."); }
    }
  };
  const remove = (conversation: AskConversationSummary) => {
    void commitDeletion();
    if (conversation.id === conversationId) newChat();
    setHidden(before => [...before, conversation.id]); setUndoable(conversation); setNotice("");
    deletion.current = { id: conversation.id, timer: setTimeout(() => { void commitDeletion(); }, UNDO_MS) };
  };
  const undo = () => { const id = takeDeletion(); if (id) show(id); };

  const leave = useCallback(() => {
    const waiting = deletion.current;
    if (!waiting) return;
    clearTimeout(waiting.timer); deletion.current = null;
    DeleteConversation(token, waiting.id).catch(() => {});
  }, [token]);
  useEffect(() => {
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); leave(); };
  }, [leave]);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, []);

  return { conversationId, messages, asked, status, error, draft, setDraft, notice, setNotice, ask, cancel, newChat, openConversation, forgetItem, hidden, undoable, remove, undo };
}
export type AskState = ReturnType<typeof useAsk>;
