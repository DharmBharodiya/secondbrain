import { useState } from "react";
import TrailEditor from "./TrailEditor";
import TrailList from "./TrailList";

export default function TrailsView({ onBack }: { onBack: () => void }) {
  const [openId, setOpenId] = useState<string>();
  const [returned, setReturned] = useState(false);
  return openId ? <TrailEditor key={openId} id={openId} onClose={() => { setReturned(true); setOpenId(undefined); }} />
    : <TrailList focusHeading={returned} onOpen={setOpenId} onBack={onBack} />;
}
