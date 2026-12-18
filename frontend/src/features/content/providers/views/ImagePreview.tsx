import type { PreviewProps } from "../../types";
import { imageURL } from "../../imageURL";

const ImageDisplay = ({ item, size }: PreviewProps) => {
  return (
    <div className="w-fit h-fit rounded-lg flex justify-center items-center bg-gray-500 overflow-hidden">
      <img
        src={imageURL(item.imageUrl, size)} alt={item.title}
        loading={size === "detail" ? "eager" : "lazy"} decoding="async"
        className="rounded-lg max-h-96 max-w-96 w-full h-full object-cover"
      />
    </div>
  );
};

export default ImageDisplay;
