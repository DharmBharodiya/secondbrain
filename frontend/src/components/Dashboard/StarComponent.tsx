import { useContext, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { contentItems, contentKeys, type ContentData } from "../../api/contentCache";
import { AuthContext } from "../../Context/AuthContext";
import { useFetchStarredContent, useStarContent } from "../../hooks/useContentQueries";

const StarComponent = ({ contentId }: { contentId: string }) => {
  const { token } = useContext(AuthContext);
  useFetchStarredContent(token ?? "");
  const client = useQueryClient();
  const mutation = useStarContent();
  const starred = useSyncExternalStore(listener => client.getQueryCache().subscribe(listener), () =>
    contentKeys.some(prefix => client.getQueriesData<ContentData>({ queryKey: [prefix, token] }).some(([key, data]) =>
      key[0] === "starredContent" ? contentItems(data).some(item => item._id === contentId)
        : data?.pages.some(page => page.starredIds?.includes(contentId)) === true)));
  return <>
    <button aria-label={starred ? "Unstar content" : "Star content"} className={`text-2xl ${starred ? "text-amber-800 dark:text-amber-400" : ""}`}
      aria-pressed={starred} disabled={!token || mutation.isPending}
      onClick={() => { if (token) mutation.mutate({ token, contentId }); }}>★</button>
    {mutation.isError && <span role="alert">{mutation.error instanceof Error ? mutation.error.message : "Unable to update star."}</span>}
  </>;
};
export default StarComponent;
