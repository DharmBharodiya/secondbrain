import type { PreviewProps } from "../../types";
import { parse } from "../youtube";
import { useState } from "react";

const YouTubeBanner = ({ item, size }: PreviewProps) => {
  const videoId = parse(item.link)!;
  const [isPlaying, setIsPlaying] = useState(false);

  // High-res thumbnail URL
  const thumbnailUrl = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;

  return (
    <div
      style={{
        width: "100%",
        aspectRatio: "16/9",
        borderRadius: "12px",
        overflow: "hidden",
        position: "relative",
        backgroundColor: "#000",
      }}
    >
      {!isPlaying ? (
        /* 1. THE FAKE BANNER (Just the image) */
        <button type="button" aria-label={`Play ${item.title}`}
          onClick={() => setIsPlaying(true)}
          style={{ cursor: "pointer", width: "100%", height: "100%" }}
        >
          <img
            src={thumbnailUrl}
            loading={size === "detail" ? "eager" : "lazy"} decoding="async"
            alt={item.title}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
          {/* Optional: Add a custom play icon here if you want one that matches YOUR design */}
        </button>
      ) : (
        /* 2. THE ACTUAL PLAYER (Swaps in on click) */
        <iframe
          style={{ width: "100%", height: "100%", border: "none" }}
          src={`https://www.youtube.com/embed/${videoId}?autoplay=1&modestbranding=1&rel=0`}
          title={item.title}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        ></iframe>
      )}
    </div>
  );
};

export default YouTubeBanner;
