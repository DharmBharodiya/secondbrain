import { useContext } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { useFetchStarredContent, useStarContent } from "../../hooks/useContentQueries";

const StarComponent = ({ contentId }: { contentId: string }) => {
  const { token } = useContext(AuthContext);
  const { data: items = [] } = useFetchStarredContent(token ?? "");
  const mutation = useStarContent();
  const starred = items.some(item => item?._id === contentId);
  return <>
    <button aria-label={starred ? "Unstar content" : "Star content"} className={`text-2xl ${starred ? "text-amber-800" : "text-blacks"}`}
      aria-pressed={starred} disabled={!token || mutation.isPending}
      onClick={() => { if (token) mutation.mutate({ token, contentId }); }}>★</button>
    {mutation.isError && <span role="alert">{mutation.error instanceof Error ? mutation.error.message : "Unable to update star."}</span>}
  </>;
};
export default StarComponent;
