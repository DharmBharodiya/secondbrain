import { lazy, Suspense } from "react";
import Loading from "../components/Loading";
import Modal from "../components/ui/Modal";
import { Input } from "../components/ui/Fields";
import { captureUrl, displayTitle, isDataImage } from "../lib/content";
import ContentPreview from "../features/content/ContentPreview";
import { formatContentDate } from "../lib/dates";
import { useContext, useEffect, useState, useRef, useMemo } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext } from "../Context/AuthContext";
import {
  useFetchStarredContent,
  useFetchUser,
  useFetchUserContent,
  useSetSharedBoard,
  useBoardSharing,
  useSearchContent,
  useOpenedContent,
  useInboxContent,
  useMarkOpened,
} from "../hooks/useContentQueries";

import {
  Archive,
  SearchIcon,
  ArrowUpRight,
  PlusIcon,
  Share2,
} from "lucide-react";
import ContentForm from "../components/ContentForm";
import ContentCard from "../components/Dashboard/ContentCard";
import Sidebar from "../components/Dashboard/Sidebar";
import StarComponent from "../components/Dashboard/StarComponent";
import PaletteLauncher, { type PaletteControl } from "../components/palette/PaletteLauncher";
import AskLauncher, { type AskControl } from "../components/ask/AskLauncher";
import EchoStrip from "../components/echoes/EchoStrip";
import type { DashboardView } from "../components/palette/useCommands";
import InboxList from "../components/Dashboard/InboxList";
import IntentChips from "../components/ui/IntentChips";
import ColorChip from "../components/colors/ColorChip";
import ColorPicker from "../components/colors/ColorPicker";
import IntentLabel from "../components/ui/IntentLabel";
import ArchivedBadge from "../components/ui/ArchivedBadge";
import { parseColor } from "../lib/colors";
import { intentDetails, type Intent } from "../lib/intents";
import { contentKeys } from "../api/contentCache";
import { isRateLimited, rateLimitedMessage } from "../api/queryClient";
import Navbar2 from "@/components/Navbar2";
import { FolderContent } from "@/Context/FolderContext";

import { GetContentItem } from "../services/AskService";
import type { ContentItem } from "../api/types";

const Settings = lazy(() => import("../components/Settings"));
const RevisitList = lazy(() => import("../components/revisit/RevisitList"));
const TrailsView = lazy(() => import("../components/trails/TrailsView"));

const Dashboard = () => {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [contentFormOpen, setContentFormOpen] = useState(false);
  const [captureValue, setCaptureValue] = useState("");
  const dashboardRoot = useRef<HTMLDivElement>(null);
  const [contentCardOpen, setContentCardOpen] = useState(false);
  const [selectedContentId, setSelectedContentId] = useState<string>();
  const [openedItem, setOpenedItem] = useState<ContentItem>();
  const [savedId, setSavedId] = useState<string>();
  const [shareMessage, setShareMessage] = useState("");
  const [settings, setSettings] = useState(false);
  const [settingsStart, setSettingsStart] = useState<"tagline" | "ai" | "revisit">();
  const [askOpen, setAskOpen] = useState(false);
  const palette = useRef<PaletteControl>(null);
  const askControl = useRef<AskControl>(null);
  const [intentFilter, setIntentFilter] = useState<Intent | null>(null);
  const [archivedFilter, setArchivedFilter] = useState(false);
  // Kept in the address, so that refresh, back and forward keep it too.
  const [searchParams, setSearchParams] = useSearchParams();
  const colorFilter = parseColor(searchParams.get("color") ?? "");
  const setColorFilter = (next: string | null, replace = false) => {
    if (next === colorFilter) return;
    setSearchParams(params => { if (next) params.set("color", next); else params.delete("color"); return params; }, { replace });
  };
  const { folders, setFolders } = useContext(FolderContent);

  const contentScrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const context = useContext(AuthContext);
  const token = context?.token as string;

  const { theme, starredOpened, setStarredOpened, inboxOpened, setInboxOpened, revisitOpened, setRevisitOpened, trailsOpened, setTrailsOpened } = useContext(AuthContext);

  const { data: UserDetails } = useFetchUser(token);
  // Searching always covers the library, even when it starts from the Inbox.
  const showInbox = inboxOpened && !debouncedSearch;
  const showRevisit = revisitOpened && !debouncedSearch;
  const showTrails = trailsOpened && !debouncedSearch;
  // The filters are hidden with starred items, so an earlier choice must not apply to them.
  const intent = starredOpened ? null : intentFilter;
  const color = starredOpened ? null : colorFilter;
  const contentQuery = useFetchUserContent(token, folders ?? undefined, !starredOpened && !showInbox && !showRevisit && !showTrails && !debouncedSearch, intent, archivedFilter, color);
  const inboxQuery = useInboxContent(token, showInbox);
  const userContent = useMemo(() => contentQuery.data ?? [], [contentQuery.data]);
  const starQuery = useFetchStarredContent(token, folders ?? undefined, starredOpened && !debouncedSearch);
  const starredContent = useMemo(() => starQuery.data ?? [], [starQuery.data]);
  const searchQuery = useSearchContent(token, debouncedSearch, folders ?? undefined, starredOpened, true, intent, color);
  const activeQuery = debouncedSearch ? searchQuery : showInbox ? inboxQuery : starredOpened ? starQuery : contentQuery;
  // A rate-limited search has no results of its own, so the last ones shown stay on screen.
  const searchLimited = !!debouncedSearch && isRateLimited(searchQuery.error);
  const [lastShown, setLastShown] = useState<{ version: string; items: ContentItem[] }>();
  const shownVersion = `${activeQuery.dataUpdatedAt} ${debouncedSearch}`;
  if (activeQuery.data && shownVersion !== lastShown?.version) setLastShown({ version: shownVersion, items: activeQuery.data });
  const searchUserContent = useMemo(() => activeQuery.data ?? (searchLimited ? lastShown?.items : undefined) ?? [], [activeQuery.data, searchLimited, lastShown]);
  const { data: openedContent } = useOpenedContent(token, contentCardOpen ? openedItem : undefined);
  const selectedContent = useMemo(() => {
    const item = searchUserContent.find(item => item._id === selectedContentId) ?? userContent.find(item => item._id === selectedContentId) ?? starredContent.find(item => item._id === selectedContentId) ?? openedContent?.find(item => item._id === selectedContentId);
    return item;
  }, [userContent, starredContent, searchUserContent, openedContent, selectedContentId]);
  const shareBrainMutation = useSetSharedBoard();
  const sharingQuery = useBoardSharing(token);
  const sharing = sharingQuery.data;
  const collectionPending = activeQuery.isPending;
  const collectionError = activeQuery.isError;
  const retryContent = () => { void activeQuery.refetch(); };

  const markOpened = useMarkOpened();
  const openDetail = (item: ContentItem, mayLeaveList = showInbox || !!intent || archivedFilter || !!color) => {
    // Opening or editing can remove an item from these lists, so the dialog keeps its own copy.
    setOpenedItem(mayLeaveList ? item : undefined);
    setSelectedContentId(item._id); setContentCardOpen(true);
    if (token) markOpened.mutate({ token, contentId: item._id });
  };

  const openById = async (id: string) => openDetail(await GetContentItem(token, id), true);

  // Going to a view shows all of it, so close what covers it and drop the search that would replace it.
  const goTo = (view: DashboardView, color: string | null = null) => {
    setSettings(false); context.setSettingsOpened(false); setContentCardOpen(false); setAskOpen(false);
    setSearch(""); setDebouncedSearch("");
    setInboxOpened(view === "inbox"); setStarredOpened(view === "starred"); setRevisitOpened(false); setTrailsOpened(false);
    if (view === "library") { setFolders("all"); setIntentFilter(null); setArchivedFilter(false); setColorFilter(color); }
  };
  const showColor = (hex: string) => goTo("library", hex);
  // The other views have no color filter, so choosing a color there opens the Library.
  const pickColor = (next: string | null, replace: boolean) => {
    setInboxOpened(false); setStarredOpened(false); setRevisitOpened(false); setTrailsOpened(false);
    setColorFilter(next, replace);
  };

  const { revisitEnabled, revisitPerDay } = UserDetails?.user ?? {};
  const username = UserDetails?.user?.username ?? "";
  const tagline = UserDetails?.user?.sharedQuote?.trim();
  const openSettings = (start?: "tagline" | "ai" | "revisit") => { setSettingsStart(start); setSettings(true); context.setSettingsOpened(true); };
  const editTagline = () => openSettings("tagline");

  const queryClient = useQueryClient();
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const target = document.activeElement;
      const editable = (node: EventTarget | null) => node instanceof HTMLElement && node.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
      if (editable(target) || editable(event.target)) return;
      if (target && target !== document.body && !dashboardRoot.current?.contains(target)) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const value = captureUrl(text) || (isDataImage(text) ? text : "");
      if (!value) return;
      event.preventDefault(); setCaptureValue(value); setContentFormOpen(true);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  useEffect(() => {
    setStarredOpened(false);
    setInboxOpened(false);
    setRevisitOpened(false);
    setTrailsOpened(false);
  }, [setStarredOpened, setInboxOpened, setRevisitOpened, setTrailsOpened]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = activeQuery;
  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage || isFetchNextPageError || typeof IntersectionObserver === "undefined" || !loadMoreRef.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
    }, { root: contentScrollRef.current, rootMargin: "400px" });
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, showRevisit, showTrails]);

  useEffect(() => {
    if (shareMessage) {
      const timer = setTimeout(() => {
        setShareMessage("");
      }, 15000);

      return () => clearTimeout(timer);
    }
  }, [shareMessage]);

  // Handle content added - invalidate queries to refetch fresh data
  const handleContentAdded = (contentId?: string) => {
    setSavedId(contentId);
    for (const key of [...contentKeys, "inboxCount"]) void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const handleShare = async () => {
    if (!sharing || shareBrainMutation.isPending) return;
    try {
      const result = await shareBrainMutation.mutateAsync({ token, shareValue: !sharing.enabled });
      setShareMessage(result.message);
    } catch (error) {
      setShareMessage(error instanceof Error ? error.message : "Error updating share settings");
    }
  };



  return <>
    <div ref={dashboardRoot} className={(theme === "dark" ? "bg-black text-white" : "bg-slate-200 text-black") + " w-full flex h-screen relative"}>

      <div className="md:block hidden"><Sidebar settings={settings} setSettings={setSettings} /></div>
      <Modal open={settings} onOpenChange={open => { setSettings(open); context.setSettingsOpened(open); if (!open) setSettingsStart(undefined); }} title="Settings"><Suspense fallback={<Loading message="Loading panel..." />}><Settings username={username} aiFeaturesEnabled={UserDetails?.user?.aiFeaturesEnabled} revisit={revisitEnabled === undefined || revisitPerDay === undefined ? undefined : { revisitEnabled, revisitPerDay }} startAt={settingsStart} /></Suspense></Modal>
      <div className="h-screen w-full min-w-0 flex flex-col flex-1">
        <main ref={contentScrollRef} className="p-4 md:p-6 md:pt-10 flex items-center flex-col h-screen w-full min-w-0 max-w-full overflow-x-hidden overflow-y-auto">
          <div className="dashboard-title mb-8"><h1 className="text-2xl font-advercase">{username || "User"}'s Dashboard</h1></div>
          <header role="banner" aria-label="Dashboard controls" className="dashboard-header mb-10 w-full">
            <div data-header-row="top" className="dashboard-topbar">
              <Navbar2 scrollElement={contentScrollRef} settings={settings} setSettings={setSettings} />
              <Modal open={contentFormOpen} onOpenChange={setContentFormOpen} title="Add content"
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] md:w-auto max-h-[90dvh] overflow-auto rounded-xl bg-white text-black p-4 z-[50001]"
              trigger={<button type="button" aria-label="Add content" onClick={() => setCaptureValue("")} className="dashboard-add bg-accent-fill rounded-full p-2 text-on-accent mr-2"><PlusIcon /></button>}>
              <ContentForm initialValue={captureValue} showClose={false} handleClick={() => setContentFormOpen(false)} onContentAdded={handleContentAdded} contentFormOpenFunction={setContentFormOpen} onOpenExisting={item => openDetail(item, true)} />
            </Modal>
              <button className="dashboard-share bg-accent-fill rounded-full p-2 text-on-accent" onClick={handleShare} aria-label="Toggle board sharing" disabled={!sharing || sharingQuery.isError || shareBrainMutation.isPending}><Share2 /></button>
              <AskLauncher ref={askControl} open={askOpen} onOpenChange={setAskOpen} onSearch={question => palette.current?.search(question)} onSettings={() => openSettings("ai")}
                onOpenItem={openById} />
            </div>
            <div data-header-row="search" className="dashboard-search">
              <Input label="Search your archive" type="search" placeholder="Search..." className="dashboard-search-input font-garamond text-2xl md:text-4xl px-4 text-gray-600 dark:text-gray-400 placeholder:text-gray-500 font-bold outline-0 min-w-0" value={search} onChange={e => setSearch(e.target.value)} />
              <ColorPicker value={showInbox || showRevisit || showTrails ? null : color} onChange={pickColor} />
              <button aria-label="Search" className="dashboard-search-button bg-accent-fill rounded-full p-2 mr-2 text-on-accent"><SearchIcon /></button>
              <PaletteLauncher ref={palette} onAsk={question => askControl.current?.ask(question)} onOpenItem={item => openDetail(item, true)} onNavigate={goTo}
                onCapture={text => { setCaptureValue(text); setContentFormOpen(true); }} onSettings={() => openSettings()} />
            </div>
          </header>
          {searchLimited && <p role="alert" className="-mt-2 md:-mt-6 mb-4 w-full text-center text-sm">
            {rateLimitedMessage} <button type="button" className="underline" onClick={retryContent} disabled={searchQuery.isFetching}>Try again</button>
          </p>}
          <div className="dashboard-share-feedback mb-3 min-h-6">
            {UserDetails?.user && <div className="mb-1 flex items-center gap-2 text-xs">
              <p className="min-w-0 truncate opacity-70"><span className="sr-only">Board tagline: </span>{tagline ? `“${tagline}”` : "No tagline"}</p>
              <button type="button" onClick={editTagline} className="shrink-0 cursor-pointer py-1 underline">Edit in Settings</button>
            </div>}
            {sharingQuery.isError ? <div role="alert">Unable to load sharing settings. <button onClick={() => { void sharingQuery.refetch(); }}>Retry</button></div>
              : sharingQuery.isPending ? <p role="status">Loading sharing settings...</p>
              : sharing?.enabled && sharing.path ? <a href={window.location.origin + sharing.path} target="_blank" rel="noopener noreferrer" className="text-accent-ink underline">Access Sharable Link</a> : null}
            {shareMessage && <p role="status">{shareMessage}</p>}
          </div>
          <Modal open={contentCardOpen && !!selectedContent} onOpenChange={setContentCardOpen} title="Content details">
            {selectedContent && <ContentCard setcardopen={setContentCardOpen} content={selectedContent} onOpenItem={openById} onPickColor={showColor} />}
          </Modal>
          <div className="dashboard-list flex w-full flex-col items-center">
          {showRevisit ? <Suspense fallback={<Loading message="Loading today's list..." />}><RevisitList onOpenItem={openById} onSettings={() => openSettings("revisit")} onBack={() => setRevisitOpened(false)} /></Suspense>
            : showTrails ? <Suspense fallback={<Loading message="Loading your trails..." />}><TrailsView onBack={() => setTrailsOpened(false)} /></Suspense>
            : showInbox ? <InboxList items={searchUserContent} isPending={collectionPending} isError={collectionError} hasMore={!!activeQuery.hasNextPage}
            onRetry={retryContent} onOpen={openDetail} onBack={() => setInboxOpened(false)} /> : <>
          {!starredOpened && <div className="dashboard-intents z-10 mb-4 flex w-[90%] flex-wrap items-end gap-2">
            <IntentChips label="Filter by intent" value={intentFilter} onChange={setIntentFilter} />
            {/* Search covers archived items already, so the filter would have no effect there. */}
            {!debouncedSearch && <button type="button" aria-pressed={archivedFilter} onClick={() => setArchivedFilter(!archivedFilter)}
              className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm ${archivedFilter ? "border-orange-700 bg-orange-700 text-white" : "border-gray-400 bg-white text-black hover:border-orange-700"}`}><Archive size={16} aria-hidden="true" />Archived</button>}
            {color && <ColorChip color={color} onRemove={() => setColorFilter(null)} />}
          </div>}
          <div className="dashboard-collection w-[90%] columns-1 md:columns-2 lg:columns-4 rounded-lg gap-2 z-10">
            {searchLimited && !searchUserContent.length ? null
              : collectionError && !searchUserContent.length ? <div role="alert">Unable to load your collection. <button onClick={retryContent}>Retry</button></div>
              : collectionPending ? <p role="status">Loading your collection...</p>
              : searchUserContent.length ? searchUserContent.map((content: ContentItem) => <article key={content._id} className="break-inside-avoid relative group mb-2.5 w-full max-h-fit">
                <div className="px-1 py-1 rounded-2xl bg-slate-100 border-2 border-slate-100 hover:border-gray-300 flex justify-center"><ContentPreview item={content} size="grid" /></div>
                <div className="flex justify-between items-center px-3 mt-1 mb-1 text-xs"><span>{formatContentDate(content.createdAt)}</span><span>{new Date(content.createdAt).toLocaleDateString("en-US", { weekday: "short", year: "2-digit", month: "short", day: "numeric" })}</span></div>
                {(content.intent || content.archivedAt) && <div className="flex flex-wrap gap-1 px-3">{content.intent && <IntentLabel intent={content.intent} />}{content.archivedAt && <ArchivedBadge />}</div>}
                <div className="flex gap-3 items-center px-3 py-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 card-actions">
                  <button className="text-accent-ink underline" onClick={() => openDetail(content)} aria-label={"Open " + displayTitle(content)}>Open</button>
                  <StarComponent contentId={content._id} />
                  {content.link && <a href={content.link} target="_blank" rel="noopener noreferrer" aria-label={"Visit " + displayTitle(content)} className="text-accent-ink underline">Visit resource <ArrowUpRight className="w-4 inline" /></a>}
                </div>
              </article>) : <p className="font-advercase text-xl">{search.trim() ? "No search results. Try another search." : color ? "Nothing with this color. Items without an image have no colors." : archivedFilter && !starredOpened ? "Nothing archived here" : intent ? `Nothing saved as "${intentDetails[intent].label}" yet` : folders !== "all" ? "No " + folders + " posts yet" : "No links yet. Start building your archive"}</p>}
          </div></>}
          {!showRevisit && !showTrails && <div ref={loadMoreRef} className="py-4">
            {isFetchNextPageError && <p role="alert">Unable to load more items. Try again.</p>}
            {hasNextPage && <button type="button" onClick={() => { void fetchNextPage(); }} disabled={isFetchingNextPage}>{isFetchingNextPage ? "Loading more..." : "Load more"}</button>}
          </div>}
          </div>
        </main>
      </div>
      {savedId && <EchoStrip key={savedId} contentId={savedId} onOpenItem={openById} onClose={() => setSavedId(undefined)} />}
    </div>
  </>;
};
export default Dashboard;
