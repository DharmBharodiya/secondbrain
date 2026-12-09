import ResponsiveImage from "../../../../components/ResponsiveImage";
import type { PreviewProps } from "../../types";
import { useContext } from "react";
import { AuthContext } from "../../../../Context/AuthContext";

const Article = ({ item: content }: PreviewProps) => {
  const { theme } = useContext(AuthContext);

  return (
    <div
      className={`w-full text-center flex justify-center flex-col items-center ${theme === "dark" ? "text-black" : "text-black"}`}
    >
      <ResponsiveImage className="w-13" name="quotes" sizes="(min-width: 768px) 320px, 100vw" alt="" />
      <h1 className="font-advercase text-2xl">{content.title}</h1>
      <ResponsiveImage className="w-13" name="quotes-2" sizes="(min-width: 768px) 320px, 100vw" alt="" />
    </div>
  );
};

export default Article;
