import ResponsiveImage from "../../../../components/ResponsiveImage";
import type { PreviewProps } from "../../types";
import { useContext } from "react";
import { AuthContext } from "../../../../Context/AuthContext";

const Article = ({ item: content, size }: PreviewProps) => {
  const { theme } = useContext(AuthContext);

  return (
    <div
      className={`w-full text-center flex justify-center flex-col items-center ${theme === "dark" ? "text-black" : "text-black"}`}
    >
      <ResponsiveImage className="w-13" name="quotes" sizes="52px" loading={size === "detail" ? "eager" : "lazy"} alt="" />
      <h1 className="font-advercase text-2xl">{content.title}</h1>
      <ResponsiveImage className="w-13" name="quotes-2" sizes="52px" loading={size === "detail" ? "eager" : "lazy"} alt="" />
    </div>
  );
};

export default Article;
