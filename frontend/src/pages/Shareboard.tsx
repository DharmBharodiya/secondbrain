import { displayTitle } from "../lib/content";
import { itemCount } from "../lib/trails";
import { lazy, Suspense } from "react";
import Loading from "../components/Loading";
import Modal from "../components/ui/Modal";
import ContentPreview from "../features/content/ContentPreview";
import { ApiError } from "../api/client";
import { useContext, useState } from "react";
import { Link, useParams, useNavigate } from "react-router";
import { ArrowUpRight, MessageCircle } from "lucide-react";
import Button from "../components/Button";
import { motion } from "framer-motion";
import Navbar from "../components/Navbar";
import { useShareBoard } from "../hooks/useContentQueries";
import { AuthContext } from "@/Context/AuthContext";

import type { ContentItem } from "../api/types";

const CommentsPage = lazy(() => import("./CommentsPage"));

const ShareBoard = () => {
  const navigate = useNavigate();
  const { shareId } = useParams();
  const { theme } = useContext(AuthContext);
  const [commentsOpen, setCommentsOpen] = useState(false);

  const { data: result, isPending, isError, error, refetch } = useShareBoard(shareId);

  const userContent = result?.content;
  const userData = result?.shareQuote;
  const tagline = userData?.sharedQuote?.trim();




  const container = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.08,
      },
    },
  };

  const item = {
    hidden: { opacity: 0, y: 10 },
    show: { opacity: 1, y: 0 },
  };

  return (
    <>
      <Navbar />
      <div
        className={`w-full min-h-screen pt-20 md:pt-24 ${theme === "dark" ? "bg-black text-white" : "bg-white text-black"} overflow-x-hidden`}
      >
        <div className="px-4 md:px-6 py-8 md:py-12 text-center">
          <h1 className="text-xl md:text-3xl font-advercase mb-2">
            {userData?.username}'s Shared Archive
          </h1>
          {tagline && <p className="text-sm md:text-base mb-4">{tagline}</p>}
          <Button
            variant="orange"
            text="Create your own archive like this"
            clickEvent={() => navigate("/signup")}
            extraStyles="shadow-orange-500 shadow-xl transition-all duration-75 mt-3"
          />
        </div>

        <Modal open={commentsOpen} onOpenChange={setCommentsOpen} title="Board comments"
          className="fixed bottom-20 md:bottom-24 right-4 md:right-6 w-[calc(100vw-2rem)] md:w-96 h-96 bg-white text-black rounded-lg shadow-2xl z-[50001] flex flex-col overflow-hidden"
          trigger={<button className="bg-accent-fill rounded-full p-3 flex gap-2 items-center fixed bottom-6 right-4 md:bottom-10 md:right-6 shadow-xl z-50 text-on-accent"><MessageCircle className="w-6 h-6" />Comments</button>}>
          <div className="bg-accent-fill text-on-accent p-4"><h2 className="font-semibold">Comments</h2></div>
          <div className="flex-1 min-h-0 overflow-auto">{shareId && <Suspense fallback={<Loading message="Loading panel..." />}><CommentsPage shareId={shareId} /></Suspense>}</div>
        </Modal>

        {!!result?.trails?.length && <section aria-labelledby="board-trails" className="mx-auto w-full max-w-6xl px-4 md:px-6 pb-8">
          <h2 id="board-trails" className="mb-3 font-advercase text-xl">Trails</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {result.trails.map(trail => <li key={trail.slug} className="min-w-0"><Link to={`/t/${trail.slug}`} className="flex h-full min-h-14 flex-col justify-center rounded-2xl border border-gray-500 px-4 py-3 hover:border-accent-ink">
              <span className="font-semibold wrap-anywhere">{trail.title}</span>{" "}<span className="text-sm">{itemCount(trail.stepCount)}</span>
            </Link></li>)}
          </ul>
        </section>}

        <div className="w-full flex justify-center items-center px-4 md:px-6 pb-8 md:pb-12">
          {isError ? (
            <div role="alert">
              <p>{error instanceof ApiError && error.status === 403 ? "This board is private."
                : error instanceof ApiError && error.status === 404 ? "Board not found." : "Unable to load this board."}</p>
              <button onClick={() => { void refetch(); }}>Retry</button>
            </div>
          ) : isPending ? <p role="status">Loading board...</p> : userContent && userContent.length > 0 ? (
            <motion.div
              className="w-full max-w-6xl columns-1 sm:columns-2 md:columns-3 lg:columns-4 gap-4"
              variants={container}
              initial="show"
              animate="show"
            >
              {userContent.map((content: ContentItem) => (
                <motion.div
                  key={content._id}
                  className="break-inside-avoid relative group mb-4"
                  variants={item}
                >
                  <div>
                    <div className="px-1 py-1 rounded-2xl bg-slate-100 border-2 border-slate-100 hover:border-gray-300 cursor-pointer outline-0 flex justify-center w-full">
                      <ContentPreview item={content} size="board" />
      </div>
                    <div className="flex justify-between px-2 md:px-3 items-center mt-1 gap-2">
                      <h1
                        className={`text-xs truncate ${theme === "dark" ? "text-slate-300" : "text-slate-600"}`}
                      >
                        {displayTitle(content).slice(0, 14) + ".."}
                      </h1>
                      <h1
                        className={`text-xs flex-shrink-0 ${theme === "dark" ? "text-slate-300" : "text-slate-600"}`}
                      >
                        {new Date(content.createdAt).toLocaleDateString(
                          "en-US",
                          {
                            weekday: "short",
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          },
                        )}
                      </h1>
                    </div>
                    {content.link ? (
                      <div className="w-fit bottom-10 right-4 absolute flex md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 card-actions justify-center items-center bg-accent-fill text-on-accent rounded-lg text-xs pr-10 py-2 px-3">
                        <a href={content.link} target="_blank">
                          {content.link.slice(8, 18)}...
                          <ArrowUpRight className="w-4 float-right absolute top-1 right-4" />
                        </a>
                      </div>
                    ) : null}
                  </div>
                </motion.div>
              ))}
            </motion.div>
          ) : (
            <p className="font-advercase text-lg md:text-xl text-center py-12">
              No links yet. Start building your archive
            </p>
          )}
        </div>
      </div>
    </>
  );
};

export default ShareBoard;
