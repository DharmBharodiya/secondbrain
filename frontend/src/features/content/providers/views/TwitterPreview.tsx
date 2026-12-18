import { useCallback, useEffect, useRef, useState } from "react";
import type { PreviewProps } from "../../types";
import { parse } from "../twitter";
import { useWidget } from "../../useWidget";
import FallbackCard from "../../FallbackCard";

const TwitterEmbed = ({ item }: PreviewProps) => {
  const url = parse(item.link)!;
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const scaleTimer = useRef<number | undefined>(undefined);

  // Function to handle scaling based on container width
  const updateScale = () => {
    if (wrapperRef.current) {
      const containerWidth = wrapperRef.current.offsetWidth;
      // Twitter's minimum internal width is roughly 250px
      const minTwitterWidth = 250;

      if (containerWidth < minTwitterWidth) {
        setScale(containerWidth / minTwitterWidth);
      } else {
        setScale(1);
      }
    }
  };

  const renderTweet = useCallback(() => {
    if (!window.twttr?.widgets) throw new Error("X widget unavailable");
    window.twttr.widgets.load(containerRef.current);
    scaleTimer.current = window.setTimeout(updateScale, 500);
  }, []);
  const failed = useWidget("https://platform.twitter.com/widgets.js", containerRef, renderTweet);
  useEffect(() => {
    window.addEventListener("resize", updateScale);
    return () => { window.removeEventListener("resize", updateScale); window.clearTimeout(scaleTimer.current); };
  }, []);

  if (failed) return <FallbackCard item={item} />;

  return (
    <div
      ref={wrapperRef}
      className="w-full flex justify-center items-start"
      style={{
        display: "flex",
        justifyContent: "center",
        width: "100%",
      }}
    >
      <div
        ref={containerRef}
        style={{
          width: "100%",
          maxWidth: scale < 1 ? "250px" : "600px",
          transform: `scale(${scale})`,
          transformOrigin: "top center",
          transition: "transform 0.2s ease-out",
          boxSizing: "border-box",
        }}
      >
        <blockquote
          className="twitter-tweet"
          data-theme="light"
          data-dnt="true"
        >
          <a href={url}>View {item.title} on X</a>
        </blockquote>
      </div>
    </div>
  );
};

export default TwitterEmbed;
