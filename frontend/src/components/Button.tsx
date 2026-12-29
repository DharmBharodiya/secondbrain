import { motion } from "framer-motion";
import { NavLink } from "react-router";
const MotionLink = motion.create(NavLink);

type ButtonProps = {
  to?: string;
  text: string;
  variant: "orange" | "normal" | "white" | "dark" | "black";
  extraStyles?: string;
  children?: React.ReactNode;
  clickEvent?: () => void;
};

const styles = {
  base: "px-4 py-2 rounded-full cursor-pointer",
  orange: "bg-accent-fill text-on-accent",
  normal: "bg-transparent text-ink",
  white: "bg-white text-orange-500",
  cta: "bg-orange-500 text-white",
  dark: "text-white bg-transparent",
  black: "bg-black text-white",
};

const Button = ({
  text,
  variant,
  extraStyles,
  children,
  clickEvent,
  to,
}: ButtonProps) => {
  const variantStyles = styles[variant];
  if (to) return <MotionLink to={to}
    className={`${styles.base} ${variantStyles} ${extraStyles ?? ""} whitespace-nowrap inline-flex items-center`}
    whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>{text}{children}</MotionLink>;
  return (
    <motion.button
      className={`${styles.base} ${variantStyles} ${extraStyles && extraStyles} whitespace-nowrap`}
      onClick={clickEvent}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
    >
      {text}
      {children}
    </motion.button>
  );
};

export default Button;
