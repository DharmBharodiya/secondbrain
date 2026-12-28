import { useContext, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download, Inbox, Library, Link, Moon, Plus, Settings, Star, Sun, type LucideIcon } from "lucide-react";
import { AuthContext } from "../../Context/AuthContext";
import { useBoardSharing, useInboxCount } from "../../hooks/useContentQueries";
import { ExportData } from "../../services/ContentService";
import { downloadExport } from "../../api/downloadExport";
import type { ContentItem } from "../../api/types";

export type DashboardView = "library" | "inbox" | "starred";
export interface PaletteHandlers {
  onOpenItem: (item: ContentItem) => void;
  onCapture: (text: string) => void;
  onAsk: (question: string) => void;
  onNavigate: (view: DashboardView) => void;
  onSettings: () => void;
}
export interface PaletteCommand { id: string; name: string; icon: LucideIcon; count?: number; run: () => void }
export interface Feedback { text: string; error?: boolean }

// `close` runs its argument once the palette has closed and focus is back where it was.
export function useCommands({ close, onCapture, onNavigate, onSettings }: PaletteHandlers & { close: (then: () => void) => void }) {
  const { token, theme, setTheme } = useContext(AuthContext);
  const { data: count = 0 } = useInboxCount(token ?? "");
  const { data: sharing } = useBoardSharing(token ?? "");
  const exporting = useMutation({ mutationFn: ExportData });
  const [feedback, setFeedback] = useState<Feedback>();

  const copyLink = async (path: string) => {
    try { await navigator.clipboard.writeText(window.location.origin + path); setFeedback({ text: "Board link copied." }); }
    catch { setFeedback({ text: "Unable to copy the board link.", error: true }); }
  };
  const exportData = async () => {
    if (!token || exporting.isPending) return;
    setFeedback({ text: "Exporting..." });
    try { downloadExport(await exporting.mutateAsync(token)); setFeedback({ text: "Your archive has been exported." }); }
    catch (error) { setFeedback({ text: error instanceof Error ? error.message : "Unable to export your archive.", error: true }); }
  };
  const path = sharing?.enabled ? sharing.path : null;
  const commands: PaletteCommand[] = [
    { id: "action:capture", name: "New capture", icon: Plus, run: () => close(() => onCapture("")) },
    { id: "action:inbox", name: "Go to Inbox", icon: Inbox, count, run: () => close(() => onNavigate("inbox")) },
    { id: "action:library", name: "Library", icon: Library, run: () => close(() => onNavigate("library")) },
    { id: "action:starred", name: "Starred", icon: Star, run: () => close(() => onNavigate("starred")) },
    { id: "action:settings", name: "Settings", icon: Settings, run: () => close(onSettings) },
    { id: "action:theme", name: "Toggle theme", icon: theme === "dark" ? Sun : Moon, run: () => close(() => setTheme(theme === "dark" ? "light" : "dark")) },
    ...(path ? [{ id: "action:copy-link", name: "Copy board link", icon: Link, run: () => { void copyLink(path); } }] : []),
    { id: "action:export", name: "Export my data", icon: Download, run: () => { void exportData(); } },
  ];
  return { commands, feedback };
}
