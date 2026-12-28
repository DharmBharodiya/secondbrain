import ResponsiveImage from "./ResponsiveImage";
import Button from "./Button";
import { ArrowUpRightIcon } from "lucide-react";

import { useContext } from "react";
import { Link } from "react-router";
import { AuthContext } from "../Context/AuthContext";

const Footer = () => {
  const { theme } = useContext(AuthContext);
  return (
    <div
      className={`md:mt-20 h-[90vh] md:h-[80vh] w-full md:w-[95%] md:mb-9 px-8 py-8 flex flex-col gap-5 md:flex-row md:gap-0 justify-center items-around md:rounded-4xl md:border-3 ${theme === "dark" ? "bg-[#0e0d0d] md:border-[#333333]" : "bg-[#F8F3EE] md:border-[#eae1d8]"}`}
    >
      <div className="w-full h-full flex flex-col justify-center items-center bg-white rounded-4xl mr-5">
        <h1
          className={`font-advercase font-semibold text-4xl md:text-6xl mb-2 text-center ${theme === "dark" ? "text-black" : "text-black"}`}
        >
          A home for <br /> your{" "}
          <span className="italic text-orange-500">mind.</span>
        </h1>
        <p
          className={`mb-6 text-center w-[55%] md:w-[45%] mt-3 text-sm md:text-md ${theme === "dark" ? "text-black" : "text-black"}`}
        >
          Join the archive of thousands who have found a better way to think.
        </p>
        <Button to={"/dashboard"}
            text="Start your archive"
            variant="black"
            extraStyles={
              "bg-black text-white shadow-xl font-semibold flex justify-center items-center"
            }
          >
            <div className="ml-2">
              <ArrowUpRightIcon />
            </div>
          </Button>
        <Link to="/privacy" className="mt-5 text-sm text-black underline">Privacy</Link>
      </div>
      <div
        className="md:h-[95%] md:w-[95%] w-[100%] h-full md:rounded-4xl"
      >
        <ResponsiveImage name={theme === "dark" ? "darkfooter" : "footerImage"} sizes="(min-width: 768px) 45vw, 100vw" alt="" pictureClassName="block w-full h-full overflow-hidden md:rounded-4xl" className="w-full h-full object-cover object-top" />
      </div>
    </div>
  );
};

export default Footer;
