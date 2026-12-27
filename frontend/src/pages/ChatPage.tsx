import { Input } from "../components/ui/Fields";
import { useMutation } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { useContext, useEffect, useRef, useState } from "react";
import { AuthContext } from "../Context/AuthContext";
import { ChatWithAI } from "../services/ContentService";
import ReactMarkdown from "react-markdown";

const ChatPage = () => {
  const [question, setQuestion] = useState("");

  const [messages, setMessages] = useState<
    { role: "assistant" | "user"; content: string }[]
  >([]);

  const chatMutation = useMutation({ mutationFn: (values: { token: string; question: string; signal: AbortSignal }) => ChatWithAI(values.token, values.question, values.signal) });
  const loading = chatMutation.isPending;

  const { token, theme } = useContext(AuthContext);

  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const handleQuestionSubmit = async () => {
    if (!question.trim() || !token || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const submitted = question.trim();
    setMessages(prev => [...prev, { role: "user", content: submitted }]);
    setError("");
    try {
      const data = await chatMutation.mutateAsync({ token, question: submitted, signal: controller.signal });
      if (!controller.signal.aborted) {
        setMessages(prev => [...prev, { role: "assistant", content: data.answer }]);
        setQuestion("");
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof ApiError && (error.status === 429 || error.code === "rate_limited")
          ? "Too many requests. Please try again later."
          : error instanceof ApiError && error.code === "ai_unavailable" ? "AI features are unavailable."
          : error instanceof ApiError && error.status === 503 ? "The AI service is busy. Please try again shortly."
          : error instanceof ApiError && error.status === 0 ? "Network error. Check your connection and try again."
          : "Unable to get an answer. Please try again.");
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  };

  return (
    <div
      className={`w-full h-full flex flex-col justify-between p-4 ${theme === "dark" ? "bg-black text-white" : "bg-white text-black"}`}
    >
      <style>{`
        .chat-scroll::-webkit-scrollbar {
          width: 8px;
        }
        .chat-scroll::-webkit-scrollbar-track {
          background: ${theme === "dark" ? "#1f2937" : "#f3f4f6"};
          border-radius: 4px;
        }
        .chat-scroll::-webkit-scrollbar-thumb {
          background: #f97316;
          border-radius: 4px;
        }
        .chat-scroll::-webkit-scrollbar-thumb:hover {
          background: #ea580c;
        }
      `}</style>
      <div className="mb-4">
        <h1
          className={`text-lg font-semibold ${theme === "dark" ? "text-white" : "text-black"}`}
        >
          Chat with your{" "}
          <span className="font-advercase font-normal">Archive</span>
        </h1>
      </div>
      <div className="flex-1 overflow-y-auto mb-4 space-y-3 flex flex-col chat-scroll">
        {messages.map((msg, index) => (
          <div
            key={index}
            className={`${msg.role === "user" ? "justify-end" : "justify-start"} flex`}
          >
            <div
              className={`${msg.role === "user" ? "bg-orange-500 text-white p-3 rounded-bl-md" : "bg-orange-300 p-3 text-black rounded-br-md"} max-w-[80%] text-sm rounded-tr-md rounded-tl-md whitespace-pre-wrap wrap-break-word`}
            >
              <ReactMarkdown
                components={{
                  ul: ({ children }) => (
                    <ul className="list-disc pl-5 space-y-1">{children}</ul>
                  ),
                  p: ({ children }) => <p className="mb-2">{children}</p>,
                }}
              >
                {msg.content}
              </ReactMarkdown>
            </div>
          </div>
        ))}
        {loading && (
          <div
            className={`text-sm ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}
          >
            <h1>Thinking...</h1>
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void handleQuestionSubmit(); }}>
        <Input label="Enter your question..."
          type="text"
          placeholder="Enter your question..."
          className={`outline-none border-orange-500 border-2 px-3 py-2 rounded-md flex-1 text-sm ${theme === "dark" ? "bg-gray-900 text-white" : "bg-white text-black"}`}
          disabled={loading || !token}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          className="bg-orange-500 px-4 py-2 cursor-pointer rounded-md text-white font-bold hover:bg-orange-600 transition-colors"
          disabled={loading || !token}
          type="submit"
        >
          Ask
        </button>
      </form>
    </div>
  );
};

export default ChatPage;
