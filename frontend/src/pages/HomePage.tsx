import { useContext } from "react";
import { useLocation } from "react-router";
import Footer from "../components/Footer";
import Hero from "../components/Hero";
import HeroCardMaster from "../components/HeroCardMaster";
import { motion } from "framer-motion";
import { AuthContext } from "../Context/AuthContext";
import Navbar from "../components/Navbar";

const container = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.08, // delay between each child
    },
  },
};

const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0 },
};

const HomePage = () => {
  const { theme } = useContext(AuthContext);
  const accountDeleted = (useLocation().state as { accountDeleted?: boolean } | null)?.accountDeleted === true;

  return (
    <div className="w-full h-screen">
      <Navbar />
      {accountDeleted && <p role="status" className="absolute left-1/2 top-32 z-10 w-max max-w-[90vw] -translate-x-1/2 rounded-md bg-green-100 px-4 py-3 text-center text-green-800">
        Your account has been deleted. Your remaining data is being removed.
      </p>}
      <motion.div
        className={`${theme === "dark" ? "text-white bg-black" : "bg-white text-black"} w-full min-h-screen relative flex flex-col justify-center items-center`}
        variants={container}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
      >
        <motion.div variants={item}>
          <Hero />
        </motion.div>
        <HeroCardMaster />
        <Footer />
      </motion.div>
    </div>
  );
};

export default HomePage;
