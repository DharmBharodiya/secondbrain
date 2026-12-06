import { useCallback, useRef } from "react";
import type { PreviewProps } from "../../types";
import { parse } from "../instagram";
import { useWidget } from "../../useWidget";
import FallbackCard from "../../FallbackCard";

const InstagramImage = ({ item }: PreviewProps) => {
  const url = parse(item.link)!;
  const containerRef = useRef<HTMLDivElement>(null);
  const renderWidget = useCallback(() => {
    if (!window.instgrm) throw new Error("Instagram widget unavailable");
    window.instgrm.Embeds.process();
  }, []);
  const failed = useWidget("https://www.instagram.com/embed.js", containerRef, renderWidget);
  if (failed) return <FallbackCard item={item} />;

  return (
    <div
      ref={containerRef}
      style={{
        width: "100%",
        height: "100%",
        maxWidth: "500px",
        maxHeight: "100%",
        aspectRatio: "1 / 1", // Forces a square look
        overflow: "hidden", // This is the "Clipper"
        position: "relative",
        borderRadius: "12px",
        border: "1px solid #dbdbdb",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "-55px", // Pushes the Instagram Header out of the top
          left: "-1px",
          width: "calc(100% + 2px)",
        }}
      >
        <blockquote
          className="instagram-media"
          data-instgrm-permalink={url}
          data-instgrm-version="14"
          style={{
            background: "#FFF",
            border: "0",
            margin: "0",
            padding: "0",
            width: "100%",
          }}
        >
          {/* Fallback link */}
          <a href={url}>Loading...</a>
        </blockquote>
      </div>

      {/* Optional: A transparent "Shield" div on top to prevent 
         users from clicking the invisible links inside the iframe 
      */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 10,
          cursor: "default",
        }}
      />
    </div>
  );
};

export default InstagramImage;
