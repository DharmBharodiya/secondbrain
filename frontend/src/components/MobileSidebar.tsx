import ResponsiveImage from "./ResponsiveImage";
import { NavLink, useNavigate } from "react-router";

import { useContext, useState } from "react";
import Button from "./Button";
import InboxNavButton from "./Dashboard/InboxNavButton";
import RevisitNavButton from "./revisit/RevisitNavButton";
import TrailsNavButton from "./trails/TrailsNavButton";
import { AuthContext } from "@/Context/AuthContext";
import { Camera, FileImage, Moon, Quote, Sun, X } from "lucide-react";
import { FolderContent } from "@/Context/FolderContext";

const MobileSidebar = ({
  settings,
  setSettings,
  setMenuOpen,
}: {
  settings: boolean;
  setSettings: (value: boolean) => void;
  menuOpen: boolean;
  setMenuOpen: (value: boolean) => void;
}) => {
  const { theme, setTheme } = useContext(AuthContext);
  const {
    loggedIn,
    logOut,
    starredOpened,
    setStarredOpened,
    setSettingsOpened,
    settingsOpened,
    setInboxOpened,
    setRevisitOpened,
    setTrailsOpened,
  } = useContext(AuthContext);

  const navigate = useNavigate();
  const [subMenuOpen, setSubMenuOpen] = useState(false);

  const { folders, setFolders } = useContext(FolderContent);

  const handleLogout = () => {
    logOut();
    // setMenuOpen(false);
    navigate("/");
  };

  //   useEffect(() => {
  //     setStarredOpened(false);
  //   }, []);

  const handleTheme = () => {
    if (theme === "light") {
      setTheme("dark");
    } else {
      setTheme("light");
    }
  };
  const handleStarred = () => {
    setStarredOpened(!starredOpened);
    setSettingsOpened(false); // Close settings when opening starred
    setSettings(false); // Also close settings in Dashboard
    setMenuOpen(false); // Close the mobile menu
  };

  const handleSettings = () => {
    setSettingsOpened(!settingsOpened);
    setSettings(!settings);
    setStarredOpened(false); // Close starred when opening settings
    setMenuOpen(false); // Close the mobile menu
  };

  const handleFilterClick = (type: string) => {
    setInboxOpened(false); // Folders filter the library
    setRevisitOpened(false);
    setTrailsOpened(false);
    if (folders === type) {
      setFolders("all"); // deselect if already selected
    } else {
      setFolders(type); // select the new type
    }
    setMenuOpen(false); // Close the mobile menu after selection
  };

  return (
    <div
      className="fixed top-0 left-0 w-full h-screen bg-page text-ink px-4 py-3 flex flex-col justify-between items-center z-9999"
    >
      <div className="w-[80%] mt-6 flex justify-between items-center">
        <NavLink to="/" className="flex justify-center items-center">
          <ResponsiveImage
            name={theme === "dark" ? "white-logo" : "black-logo"} sizes="28px"
            className="w-7 h-7 mr-2"
            alt="logo"
          />{" "}
          <h1
            className="font-advercase text-2xl"
          >
            Archive
          </h1>
        </NavLink>
        <div className="flex justify-center items-center">
          <button aria-label="Close menu" onClick={() => setMenuOpen(false)} className="cursor-pointer">
            <X className="w-8 h-8 text-accent-ink" />
          </button>
        </div>
      </div>
      <div className="mb-20">
        <div className="w-fit ml-4 mb-4">
          <InboxNavButton className="text-3xl" onNavigate={() => { setSettingsOpened(false); setSettings(false); setMenuOpen(false); }} />
        </div>
        <div className="w-fit ml-4 mb-4">
          <RevisitNavButton className="text-3xl" onNavigate={() => { setSettingsOpened(false); setSettings(false); setMenuOpen(false); }} />
        </div>
        <div className="w-fit ml-4 mb-4">
          <TrailsNavButton className="text-3xl" onNavigate={() => { setSettingsOpened(false); setSettings(false); setMenuOpen(false); }} />
        </div>
        <div className="max-w-fit relative ml-4 mb-4">
          <div className="group max-w-fit ">
            <button
              className="hover:text-accent-ink transition-all duration-75 cursor-pointer font-semibold text-3xl"
              onClick={() => {
                setFolders("all");
                setSubMenuOpen((prev) => !prev);
              }}
            >
              <p>folders</p>
            </button>
            <div className="border-2 z-10 border-accent-ink absolute w-full -left-30 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
          </div>
          {subMenuOpen && (
            <div className="mt-3 ml-4 transition-all duration-300">
              <ul>
                <li>
                  <button
                    onClick={() => handleFilterClick("image")}
                    className="flex cursor-pointer"
                  >
                    <div className="flex justify-center items-center mr-1">
                      <FileImage className="size-4" />
                    </div>
                    <h1
                      className={
                        folders === "image" ? "text-accent-ink" : ""
                      }
                    >
                      images
                    </h1>
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => handleFilterClick("instagram")}
                    className="flex cursor-pointer"
                  >
                    <div className="flex justify-center items-center mr-1">
                      <Camera className="size-4" />
                    </div>
                    <h1
                      className={
                        folders === "instagram" ? "text-accent-ink" : ""
                      }
                    >
                      instagram
                    </h1>
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => handleFilterClick("twitter")}
                    className="flex cursor-pointer"
                  >
                    <div className="flex justify-center items-center mr-1">
                      <X className="size-4" />
                    </div>
                    <h1
                      className={folders === "twitter" ? "text-accent-ink" : ""}
                    >
                      twitter
                    </h1>
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => handleFilterClick("quote")}
                    className="flex cursor-pointer"
                  >
                    <div className="flex justify-center items-center mr-1">
                      <Quote className="size-4" />
                    </div>
                    <h1
                      className={folders === "quote" ? "text-accent-ink" : ""}
                    >
                      quotes
                    </h1>
                  </button>
                </li>
              </ul>
            </div>
          )}
        </div>
        <div className="w-fit relative group ml-4 mb-4">
          <button
            className="hover:text-accent-ink transition-all duration-75 cursor-pointer font-semibold text-3xl"
            onClick={handleStarred}
          >
            {starredOpened ? (
              <p className="text-accent-ink">back to dashboard</p>
            ) : (
              <p>starred</p>
            )}
          </button>
          <div className="border-2 z-10 border-accent-ink absolute w-full -left-30 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
        </div>
        <div className="w-fit relative group ml-4 mb-4">
          <button
            className="hover:text-accent-ink transition-all duration-75 cursor-pointer font-semibold text-3xl"
            onClick={handleSettings}
          >
            {settingsOpened ? (
              <p className="text-accent-ink">back to dashboard</p>
            ) : (
              <p>settings</p>
            )}
          </button>
          <div className="border-2 z-10 border-accent-ink absolute w-full -left-30 opacity-0 group-hover:left-0 group-hover:opacity-100 transition-all duration-400 "></div>
        </div>
        <button aria-label="Toggle theme" className="ml-3 cursor-pointer" onClick={handleTheme}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </button>
      </div>
      <div className="mb-10 ml-4">
        {" "}
        {!loggedIn ? (
          <>
            <Button to="/login" text={"Log in"} variant="normal" extraStyles="w-full" />
            <Button to="/signup"
                text={"Sign Up"}
                variant="orange"
                extraStyles="w-full hover:shadow-orange-500 hover:shadow-lg transition-all duration-75"
              />
          </>
        ) : (
          <>
            <Button
              text={"Log Out"}
              variant="orange"
              clickEvent={handleLogout}
              extraStyles="hover:shadow-orange-500 hover:shadow-lg transition-all duration-75 text-xl font-semibold px-6 py-3"
            />
          </>
        )}
      </div>
    </div>
  );
};

export default MobileSidebar;
