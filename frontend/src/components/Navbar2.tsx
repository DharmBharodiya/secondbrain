import ResponsiveImage from "./ResponsiveImage";
import Modal from "./ui/Modal";
import { useState, useEffect, useContext } from "react";
import type { RefObject } from "react";
import { Menu, X, Sun, Moon } from "lucide-react";
import { NavLink } from "react-router";
import { AuthContext } from "../Context/AuthContext";
import MobileSidebar from "./MobileSidebar";

interface NavbarProps {
  scrollElement?: RefObject<HTMLDivElement | HTMLElement | null>;
  settings?: boolean;
  setSettings?: (value: boolean) => void;
}

const Navbar2 = ({
  scrollElement,
  settings: propSettings,
  setSettings: propSetSettings,
}: NavbarProps) => {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settings, setSettings] = useState(false);

  // Use props if provided (from Dashboard), otherwise use local state
  const actualSettings = propSettings !== undefined ? propSettings : settings;
  const actualSetSettings = propSetSettings || setSettings;

  const { theme, setTheme } = useContext(AuthContext);

  useEffect(() => {
    const element = scrollElement?.current;
    const handleScroll = () => {
      if (scrollElement?.current) {
        setScrolled(scrollElement.current.scrollTop > 20);
      } else {
        setScrolled(window.scrollY > 20);
      }
    };

    if (element) {
      element.addEventListener("scroll", handleScroll);
      return () => element.removeEventListener("scroll", handleScroll);
    } else {
      window.addEventListener("scroll", handleScroll);
      return () => window.removeEventListener("scroll", handleScroll);
    }
  }, [scrollElement]);

  return <div className="dashboard-mobile-navigation" data-scrolled={scrolled}>
    <NavLink to="/" aria-label="Archive home" className="dashboard-brand">
      <ResponsiveImage name={theme === "dark" ? "white-logo" : "black-logo"} sizes="28px" className="w-7 h-7" alt="" />
      <span className="sr-only">Archive</span>
    </NavLink>
    <button type="button" className="dashboard-theme" aria-label="Toggle theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
      {theme === "dark" ? <Sun /> : <Moon />}
    </button>
    <button type="button" className="dashboard-menu" aria-label={menuOpen ? "Close menu" : "Open menu"} onClick={() => setMenuOpen(previous => !previous)}>
      {menuOpen ? <X /> : <Menu />}
    </button>
    <Modal open={menuOpen} onOpenChange={setMenuOpen} title="Navigation" className="fixed inset-0 z-[50001] bg-page text-ink overflow-auto">
      <MobileSidebar settings={actualSettings} setSettings={actualSetSettings} menuOpen={menuOpen} setMenuOpen={setMenuOpen} />
    </Modal>
  </div>;
};
export default Navbar2;
