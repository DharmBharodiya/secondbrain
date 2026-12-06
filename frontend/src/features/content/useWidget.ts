import { useEffect, useState, type RefObject } from "react";
import { loadScriptOnce } from "./loadScriptOnce";
export function useWidget(src: string, container: RefObject<HTMLDivElement | null>, renderWidget: () => void) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const fail = () => { if (active) setFailed(true); };
    const timer = window.setTimeout(fail, 8000);
    const observer = new MutationObserver(() => {
      if (container.current?.querySelector("iframe")) window.clearTimeout(timer);
    });
    if (container.current) observer.observe(container.current, { childList: true, subtree: true });
    loadScriptOnce(src).then(() => { if (active) renderWidget(); }).catch(fail);
    return () => { active = false; window.clearTimeout(timer); observer.disconnect(); };
  }, [src, container, renderWidget]);
  return failed;
}
