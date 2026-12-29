import { useParams } from "react-router";
import { ApiError } from "../api/client";
import Button from "../components/Button";
import Navbar from "../components/Navbar";
import Markdown from "../components/ui/Markdown";
import ContentPreview from "../features/content/ContentPreview";
import { usePublicTrail } from "../hooks/useTrails";
import { displayTitle } from "../lib/content";

function Unavailable({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const status = error instanceof ApiError ? error.status : 0;
  const [title, text] = status === 403 ? ["This trail is private", "Its owner has not published it, or has taken it down."]
    : status === 404 ? ["Trail not found", "Check the link. The trail may have been deleted."]
    : ["Unable to load this trail", "Something went wrong on the way."];
  return <div role="alert" className="text-center">
    <h1 className="mb-2 font-advercase text-3xl">{title}</h1><p>{text}</p>
    {status !== 403 && status !== 404 && <button type="button" className="mt-2 min-h-11 cursor-pointer underline" onClick={onRetry}>Try again</button>}
  </div>;
}

export default function PublicTrailPage() {
  const { slug = "" } = useParams();
  const { data: trail, isPending, error, refetch } = usePublicTrail(slug);
  return <>
    <Navbar />
    <main className="min-h-screen w-full max-w-2xl min-w-0 px-4 pt-32 pb-20 md:px-6">
      {/* A trail that is taken down while it is open disappears with the next refresh. */}
      {error && !(trail && !(error instanceof ApiError && [403, 404].includes(error.status))) ? <Unavailable error={error} onRetry={() => { void refetch(); }} />
        : isPending || !trail ? <p role="status" className="text-center">Loading trail...</p>
        : <article>
          <header className="mb-10">
            <h1 className="font-advercase text-3xl wrap-anywhere md:text-4xl">{trail.title}</h1>
            <p className="mt-2 text-sm">A trail by <span className="font-semibold wrap-anywhere">{trail.username}</span></p>
            {trail.description.trim() && <Markdown className="mt-5">{trail.description}</Markdown>}
          </header>
          {trail.steps.length ? <ol className="flex flex-col gap-12">
            {trail.steps.map(({ item, note }, index) => <li key={item._id} className="min-w-0">
              <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold"><span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-fill text-on-accent">{index + 1}</span><span className="min-w-0 wrap-anywhere">{displayTitle(item)}</span></h2>
              <div className="flex w-full justify-center rounded-2xl border-2 border-slate-100 bg-slate-100 px-1 py-1"><ContentPreview item={item} size="board" /></div>
              {note.trim() && <Markdown className="mt-3">{note}</Markdown>}
            </li>)}
          </ol> : <p>There is nothing to see in this trail right now.</p>}
        </article>}
      {!isPending && <div className="mt-16 text-center"><Button to="/signup" variant="orange" text="Create your own archive" extraStyles="shadow-orange-500 shadow-xl transition-all duration-75" /></div>}
    </main>
  </>;
}
