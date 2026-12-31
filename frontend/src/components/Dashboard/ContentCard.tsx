import Modal from "../ui/Modal";
import ContentPreview from "../../features/content/ContentPreview";
import { useContext, useState } from "react";
import { Trash, Edit2Icon } from "lucide-react";
import { AuthContext } from "../../Context/AuthContext";
import { useLocation, useNavigate } from "react-router";
import EditContent from "../EditContent";
import IntentEditor from "./IntentEditor";
import ArchivedBadge from "../ui/ArchivedBadge";
import RelatedItems from "../echoes/RelatedItems";
import AddToTrail from "../trails/AddToTrail";
import PaletteChips from "../colors/PaletteChips";
import { useDeleteContent, useSetVisibility, useRefreshPreview } from "../../hooks/useContentQueries";
import { useRestoreContent } from "../../hooks/useRevisit";
import { displayTitle } from "../../lib/content";
import { httpURL } from "../../features/content/providers/url";

import type { ContentItem, Tag } from "../../api/types";

const ContentCard = ({
  content,
  setcardopen,
  onOpenItem,
  onPickColor,
}: { content: ContentItem; setcardopen: (value: boolean) => void; onOpenItem: (id: string) => Promise<void>; onPickColor: (hex: string) => void }) => {
  const { token, setEditData } = useContext(AuthContext);
  // const [message, setMessage] = useState("");
  const [contentFormOpen, setContentFormOpen] = useState(false);
  const pubOrPriv = content.sharing;
  const visibility = useSetVisibility();
  const refresh = useRefreshPreview();
  const restore = useRestoreContent();
  const [error, setError] = useState("");

  const navigate = useNavigate();
  const { search } = useLocation();



  const deleteContentMutation = useDeleteContent();

  const handleDelete = async (content: ContentItem) => {
    if (!token || deleteContentMutation.isPending) return;
    setError("");
    try {
      await deleteContentMutation.mutateAsync({ token, contentId: content._id });
      setcardopen(false);
      navigate({ pathname: "/dashboard", search }); // The search part holds the color filter.
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to delete content.");
    }
  };

  const handleEdit = () => {
    console.log("Content object:", content);
    console.log("Content tags:", content.tags);
    // const tagTitles =
    //   content.tags?.map((tag) => tag.title).join(", ") || "No tags";
    // console.log(`Content tags: ${tagTitles}`);
    setEditData(content);
    setContentFormOpen(true);
  };

  const handlePublic = async (contentId: string) => {
    if (!token) return;
    setError("");
    // The opposite of what is on screen, even if the item was changed elsewhere in the meantime.
    try { await visibility.mutateAsync({ token, contentId, sharing: pubOrPriv === "public" ? "private" : "public" }); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to update visibility."); }
  };

  const handleRestore = async () => {
    if (!token || restore.isPending) return;
    setError("");
    try { await restore.mutateAsync({ token, contentId: content._id }); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to restore this item."); }
  };

  const { theme } = useContext(AuthContext);
  const source = httpURL(content.sourceUrl ?? "");
  return (
    <div data-testid="content-detail"
      className={`${theme === "dark" ? "text-black" : "text-black"} w-full px-4 py-4 rounded-2xl bg-white grid grid-cols-1 md:grid-cols-2`}
    >
      {error && <p role="alert">{error}</p>}
      <Modal open={contentFormOpen} onOpenChange={setContentFormOpen} title="Edit content">
        <EditContent showClose={false} handleClick={() => setContentFormOpen(false)} contentFormOpenFunction={setContentFormOpen} />
      </Modal>
      <div className="px-1 py-1 rounded-2xl z-15 bg-slate-100 border-2 border-slate-100 hover:border-gray-300 cursor-pointer outline-0 flex justify-center items-center max-h-100">
        <ContentPreview item={content} size="detail" />
      </div>
      <div className="ml-6 flex flex-col justify-around relative">
        <div className="mb-6 w-[90%]">
          <div>
            <p className="text-sm font-bold text-gray-500">
              {content.type.toUpperCase()}
            </p>
            <p className="text-sm mb-3 text-gray-500">
              {new Date(content.createdAt).toLocaleDateString("en-US", {
                weekday: "short",
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </p>
            {content.archivedAt && <div className="mb-3 flex items-center gap-3">
              <ArchivedBadge />
              <button type="button" className="min-h-11 cursor-pointer text-sm text-orange-700 underline" disabled={!token || restore.isPending} onClick={() => { void handleRestore(); }}>Restore to Library</button>
            </div>}
            <h1 className="text-4xl font-advercase">{displayTitle(content)}</h1>
            <h1 className="text-md whitespace-pre-wrap">{content.notes}</h1>
            <IntentEditor key={content._id} content={content} />
            <AddToTrail key={`trail:${content._id}`} item={content} />
            {!!content.palette?.length && <PaletteChips palette={content.palette} onPick={onPickColor} />}
            {content.meta?.description && <p className="mt-3">{content.meta.description}</p>}
            {content.meta?.author && <p className="mt-2 text-sm">By {content.meta.author}</p>}
            {content.meta?.siteName && <p className="text-sm">{content.meta.siteName}</p>}
            {source && <p className="mt-2 break-all text-sm">Source: <a href={source.href} target="_blank" rel="noopener noreferrer" className="text-orange-700 underline">{source.hostname}</a></p>}
            {content.link && <button type="button" className="mt-3 rounded-md border border-orange-600 px-3 py-2 text-sm text-orange-700"
              disabled={!token || refresh.isPending || content.enrichment?.status === "pending"}
              onClick={async () => { if (!token) return; setError(""); try { await refresh.mutateAsync({ token, contentId: content._id }); } catch (error) { setError(error instanceof Error ? error.message : "Unable to refresh preview."); } }}>
              {refresh.isPending || content.enrichment?.status === "pending" ? "Refreshing preview..." : "Refresh preview"}
            </button>}
          </div>
          {content.tags.length > 0 && (
            <div>
              <h1 className="font-bold text-md mb-1">TAGS</h1>
              <div className="flex flex-wrap gap-2">
                {content.tags &&
                  content.tags.map((tag: Tag) => (
                    <div key={tag._id} className="text-on-accent bg-accent-fill rounded-full px-4 text-center font-semibold text-sm py-1 flex w-fit">
                      {tag.title}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center">
          <div>
            {content.link && (
              <div className="w-fit relative group mr-2">
                <a href={content.link} className="text-orange-700">
                  visit resource
                </a>
                <div className="border-2 z-10 border-orange-600 absolute w-full -left-30 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
              </div>
            )}
          </div>
          {content.link && <h1 className="text-sm text-orange-700">⬤</h1>}
          <button
            className="w-fit relative group ml-2 cursor-pointer"
            aria-label="Delete content" disabled={deleteContentMutation.isPending}
            onClick={() => handleDelete(content)}
          >
            <Trash className="w-4 text-orange-700" />
            <div className="border-2 border-orange-600 absolute w-full -right-4 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
          </button>
          <h1 className="text-sm text-orange-700 ml-2">⬤</h1>
          <button
            className="w-fit relative group ml-2 cursor-pointer"
            aria-label="Toggle visibility" disabled={visibility.isPending}
            onClick={() => handlePublic(content._id)}
          >
            <h1 className="text-orange-700">{pubOrPriv}</h1>
            <div className="border-2 border-orange-600 absolute w-full -right-4 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
          </button>
        </div>
        <div className="absolute top-0 right-12">
          <button
            className="bg-accent-fill hover:scale-104 transition-all duration-100 rounded-full p-2 cursor-pointer shadow-orange-500 shadow-xl font-semibold flex justify-center items-center text-on-accent text-4xl mr-2"
            aria-label="Edit content" onClick={handleEdit}
          >
            <Edit2Icon />
          </button>
        </div>
      </div>
      <RelatedItems key={content._id} contentId={content._id} onOpenItem={onOpenItem} />
    </div>
  );
};

export default ContentCard;
