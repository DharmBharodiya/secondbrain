import { motion } from "framer-motion";
import { useContext } from "react";
import { NavLink } from "react-router";
import { AuthContext } from "../Context/AuthContext";

const NotFound = () => {
  const { theme } = useContext(AuthContext);
  return (
    <motion.div
      className={`w-full min-h-screen ${theme === "dark" ? "bg-black text-white" : "bg-white text-black"} flex justify-center items-center flex-col`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
    >
      <h1 className="m-0 inline text-orange-500 text-[160px] font-bold">404</h1>
      <h1 className="text-2xl">this is not in memory yet</h1>
      <NavLink to="/" className="mt-4 text-orange-500 underline">Go home</NavLink>
    </motion.div>
  );
};

export default NotFound;
