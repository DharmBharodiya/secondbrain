import type { ContentItem } from "../api/types";
import { useState, useCallback, useLayoutEffect } from "react";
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
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [starredOpened, setStarredOpenedState] = useState(false);
  const [inboxOpened, setInboxOpenedState] = useState(false);
  const [revisitOpened, setRevisitOpenedState] = useState(false);
  const [trailsOpened, setTrailsOpenedState] = useState(false);

  // Wrapper for setTheme that also saves to localStorage
  const setTheme = useCallback((value: "light" | "dark") => {
    localStorage.setItem("theme", value);
    setThemeState(value);
  }, []);

  // Memoized wrapper to update state with logging
  const setStarredOpened = useCallback((value: boolean) => {
    console.log("setStarredOpened called with:", value);
    setStarredOpenedState(value);
    if (value) { setInboxOpenedState(false); setRevisitOpenedState(false); setTrailsOpenedState(false); }
  }, []);
  // Starred, Inbox, Revisit and Trails are separate views, so opening one closes the others.
  const setInboxOpened = useCallback((value: boolean) => {
    setInboxOpenedState(value);
    if (value) { setStarredOpenedState(false); setRevisitOpenedState(false); setTrailsOpenedState(false); }
  }, []);
  const setRevisitOpened = useCallback((value: boolean) => {
    setRevisitOpenedState(value);
    if (value) { setStarredOpenedState(false); setInboxOpenedState(false); setTrailsOpenedState(false); }
  }, []);
  const setTrailsOpened = useCallback((value: boolean) => {
    setTrailsOpenedState(value);
    if (value) { setStarredOpenedState(false); setInboxOpenedState(false); setRevisitOpenedState(false); }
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
        inboxOpened,
        setInboxOpened,
        revisitOpened,
        setRevisitOpened,
        trailsOpened,
        setTrailsOpened,
        settingsOpened,
        setSettingsOpened,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
