import type { PreviewProps } from "../../types";
import { parse } from "../spotify";

const SpotifyBanner = ({ item, size }: PreviewProps) => {
  const embedUrl = parse(item.link);
  const height = size === "detail" ? "352" : "152";

  if (!embedUrl) return null;

  return (
    <div style={{ width: "100%", borderRadius: "12px", overflow: "hidden" }}>
      <iframe
        title={item.title}
        src={embedUrl}
        width="100%"
        height={height}
        frameBorder="0"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        loading="lazy"
        style={{ border: "none", margin: "0" }}
        scrolling="no"
      />
    </div>
  );
};

export default SpotifyBanner;
