import Modal from "./ui/Modal";
import Button from "./Button";
import { useState, useEffect, useContext } from "react";
import { Menu, X, Sun, Moon } from "lucide-react";
import { NavLink, useNavigate } from "react-router";
import { AuthContext } from "../Context/AuthContext";
import BlackLogo from "../assets/images/black-logo.PNG";
import WhiteLogo from "../assets/images/white-logo.PNG";

interface NavbarProps {
  scrollElement?: HTMLElement | null;
}

const Navbar = ({ scrollElement }: NavbarProps) => {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const list = ["Explore", "Why Archive", "How it works", "What's New"];
  const colors = [
    "bg-blue-500",
    "bg-green-500",
    "bg-pink-500",
    "bg-yellow-500",
  ];

  const navigate = useNavigate();

  const { theme, setTheme } = useContext(AuthContext);

  const { loggedIn, logOut } = useContext(AuthContext);

  useEffect(() => {
    const handleScroll = () => {
      if (scrollElement) {
        setScrolled(scrollElement.scrollTop > 20);
      } else {
        setScrolled(window.scrollY > 20);
      }
    };

    const element = scrollElement || window;
    element.addEventListener("scroll", handleScroll);
    return () => element.removeEventListener("scroll", handleScroll);
  }, [scrollElement]);

  const handleLogout = () => {
    logOut();
    setMenuOpen(false);
    navigate("/");
  };

  const handleTheme = () => {
    if (theme === "light") {
      setTheme("dark");
    } else {
      setTheme("light");
    }
  };

  return (
    <div
      className={` fixed top-10 left-1/2 -translate-x-1/2 rounded-full z-10000 px-3 py-3 ${scrolled ? "bg-white/70 backdrop-blur-sm shadow-md py-3 w-[90%] md:w-[60%] flex justify-between items-center ml-auto mr-auto" : "w-[80%] flex justify-between items-center"}`}
    >
      <div className="ml-4 flex justify-center items-center">
        <NavLink to="/" className="flex justify-center items-center">
          <img
            src={theme === "dark" ? WhiteLogo : BlackLogo}
            className="w-7 h-7 mr-2"
            alt="logo"
          />{" "}
          <h1
            className={`${theme === "dark" ? "text-white" : "text-black"} font-advercase text-2xl`}
          >
            Archive
          </h1>
        </NavLink>
      </div>

      <div className="hidden xl:flex justify-center items-center gap-6">
        {list.map((ls, idx) => (
          <NavLink to={`/info/${ls}`} key={idx}>
            <div className="flex justify-center items-center gap-2 group cursor-pointer whitespace-nowrap">
              <div
                className={`w-2 h-2 ${colors[idx]} rounded-full relative`}
              ></div>

              <div className="relative">
                <p className="text-sm font-semibold md:text-sm text-center">
                  {ls}
                </p>
                <div className="absolute -bottom-1 left-0 w-0 h-0.5 bg-current group-hover:w-full transition-all duration-300"></div>
              </div>
            </div>
          </NavLink>
        ))}
      </div>

      <div className="hidden md:flex justify-center items-center">
        {!loggedIn ? (
          <>
            <Button to="/login"
                text={"Log in"}
                variant={theme === "dark" ? "dark" : "normal"}
              />
            <Button to="/signup"
                text={"Sign Up"}
                variant="orange"
                extraStyles=" hover:shadow-orange-500 hover:shadow-xl transition-all duration-75"
              />
            <button aria-label="Toggle theme" className="ml-3 cursor-pointer" onClick={handleTheme}>
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
          </>
        ) : (
          <>
            <Button
              text={"Log Out"}
              variant="orange"
              clickEvent={handleLogout}
              extraStyles="hover:shadow-orange-500 hover:shadow-xl transition-all duration-75"
            />
            <button aria-label="Toggle theme" className="ml-3 cursor-pointer" onClick={handleTheme}>
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
          </>
        )}
      </div>

      <div className="flex justify-center items-center md:hidden relative">
        <button aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((prev) => !prev)}
          className="cursor-pointer"
        >
          {!menuOpen ? (
            <Menu className="text-orange-600 font-bold self-center" />
          ) : (
            <X className="text-orange-600 font-bold self-center justify-center" />
          )}
        </button>



        <Modal open={menuOpen} onOpenChange={setMenuOpen} title="Navigation" className="fixed right-4 top-24 z-[50001] rounded-2xl bg-white text-black p-8">
          <div
            className={`absolute -right-2 top-10 px-4 rounded-full bg-white/50 backdrop-blur-md shadow-md py-3 min-w-max flex  flex-col justify-between items-center `}
          >
            <div className="md:hidden flex justify-center items-center whitespace-nowrap">
              {!loggedIn ? (
                <>
                  <Button to="/login"
                      text={"Log in"}
                      variant="normal"
                      extraStyles="w-full"
                    />
                  <Button to="/signup"
                      text={"Sign Up"}
                      variant="orange"
                      extraStyles="w-full hover:shadow-orange-500 hover:shadow-xl transition-all duration-75"
                    />
                  <button aria-label="Toggle theme"
                    className="ml-3 cursor-pointer w-full"
                    onClick={handleTheme}
                  >
                    {theme === "dark" ? <Sun /> : <Moon />}
                  </button>
                </>
              ) : (
                <>
                  <Button
                    text={"Log Out"}
                    variant="orange"
                    clickEvent={handleLogout}
                    extraStyles="hover:shadow-orange-500 hover:shadow-xl transition-all duration-75"
                  />
                  <button aria-label="Toggle theme" className="ml-3 cursor-pointer" onClick={handleTheme}>
                    {theme === "dark" ? <Sun /> : <Moon />}
                  </button>
                </>
              )}
            </div>
          </div>
        </Modal>
      </div>
    </div>
  );
};

export default Navbar;
