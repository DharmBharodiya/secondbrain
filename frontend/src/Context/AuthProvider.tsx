import type { ContentItem } from "../api/types";
import { useState, useCallback } from "react";
import { AuthContext } from "./AuthContext";

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("token") || "");
  const [loggedIn, setLoggedIn] = useState(() => !!localStorage.getItem("token"));
  const [editData, setEditData] = useState<ContentItem>({
    title: "",
    type: "default",
    link: "",
    tags: [],
    notes: "",
    _id: "", imageUrl: "", sharing: "private", createdAt: "", updatedAt: "",
  });
  const [settingsOpened, setSettingsOpened] = useState(false);

  const [theme, setThemeState] = useState<"light" | "dark">(() => {
    const storedTheme = localStorage.getItem("theme") as "light" | "dark" | null;
    return storedTheme || "light";
  });
  const [starredOpened, setStarredOpenedState] = useState(false);

  // Wrapper for setTheme that also saves to localStorage
  const setTheme = useCallback((value: "light" | "dark") => {
    localStorage.setItem("theme", value);
    setThemeState(value);
  }, []);

  // Memoized wrapper to update state with logging
  const setStarredOpened = useCallback((value: boolean) => {
    console.log("setStarredOpened called with:", value);
    setStarredOpenedState(value);
  }, []);

  function logOut() {
    localStorage.removeItem("token");
    setToken("");
    setLoggedIn(false);
  }

  return (
    <AuthContext.Provider
      value={{
        token,
        setToken,
        loggedIn,
        setLoggedIn,
        logOut,
        editData,
        setEditData,
        theme,
        setTheme,
        starredOpened,
        setStarredOpened,
        settingsOpened,
        setSettingsOpened,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
