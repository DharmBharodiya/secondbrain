import { createContext } from "react";

import type { ContentItem } from "../api/types";

type AuthContextType = {
  token: string | null;
  setToken: (token: string | null) => void;
  loggedIn: boolean;
  setLoggedIn: (loggedIn: boolean) => void;
  logOut: () => void;
  editData: ContentItem;
  setEditData: (value: ContentItem) => void;
  theme: "light" | "dark";
  setTheme: (value: "light" | "dark") => void;
  starredOpened: boolean;
  setStarredOpened: (value: boolean) => void;
  inboxOpened: boolean;
  setInboxOpened: (value: boolean) => void;
  revisitOpened: boolean;
  setRevisitOpened: (value: boolean) => void;
  trailsOpened: boolean;
  setTrailsOpened: (value: boolean) => void;
  settingsOpened: boolean;
  setSettingsOpened: (value: boolean) => void;
};

export const AuthContext = createContext<AuthContextType>({
  token: null,
  setToken: () => {},
  loggedIn: false,
  setLoggedIn: () => {},
  logOut: () => {},
  editData: {
    title: "",
    type: "default",
    link: "",
    tags: [],
    notes: "",
    _id: "", imageUrl: "", sharing: "private", createdAt: "", updatedAt: "",
  },
  setEditData: () => {},
  theme: "light",
  setTheme: () => {},
  starredOpened: false,
  setStarredOpened: () => {},
  inboxOpened: false,
  setInboxOpened: () => {},
  revisitOpened: false,
  setRevisitOpened: () => {},
  trailsOpened: false,
  setTrailsOpened: () => {},
  settingsOpened: false,
  setSettingsOpened: () => {},
});
