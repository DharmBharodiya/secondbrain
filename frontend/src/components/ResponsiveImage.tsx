import type { ComponentProps } from "react";
import { optimizedImages, type OptimizedImageName } from "../assets/optimizedImages";

type Props = Omit<ComponentProps<"img">, "src" | "srcSet"> & {
  name: OptimizedImageName; sizes: string; priority?: boolean; pictureClassName?: string;
};
export default function ResponsiveImage({ name, sizes, priority = false, pictureClassName, ...props }: Props) {
  const image = optimizedImages[name];
  const srcSet = (format: "avif" | "webp") => image[format].map(asset => `${asset.src} ${asset.width}w`).join(", ");
  const fallback = image.webp[0];
  return <picture data-image={name} className={pictureClassName}>
    <source type="image/avif" srcSet={srcSet("avif")} sizes={sizes} />
    <source type="image/webp" srcSet={srcSet("webp")} sizes={sizes} />
    <img {...props} src={fallback.src} srcSet={srcSet("webp")} sizes={sizes}
      width={fallback.width} height={fallback.height} loading={priority ? "eager" : props.loading ?? "lazy"}
      decoding="async" fetchPriority={priority ? "high" : undefined} />
  </picture>;
}
