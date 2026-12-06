import type { PreviewProps } from "../../types";

const ImageDisplay = ({ item }: PreviewProps) => {
  return (
    <div className="w-fit h-fit rounded-lg flex justify-center items-center bg-gray-500 overflow-hidden">
      <img
        src={item.imageUrl} alt={item.title}
        className="rounded-lg max-h-96 max-w-96 w-full h-full object-cover"
      />
    </div>
  );
};

export default ImageDisplay;
