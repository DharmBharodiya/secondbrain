import { createContext } from "react";

type Tags = {
  _id: string;
  title: string;
};

export type UserContent = {
  title: string;
  type:
    | "youtube"
    | "twitter"
    | "spotify"
    | "default"
    | "article"
    | "quote"
    | "note"
    | "instagram"
    | "pinterest"
    | "image"
    | string;
  link: string;
  notes: string;
  _id: string;
  tags: Tags[];
  imageUrl?: string;
};

type AuthContextType = {
  token: string | null;
  setToken: (token: string | null) => void;
  loggedIn: boolean;
  setLoggedIn: (loggedIn: boolean) => void;
  logOut: () => void;
  editData: UserContent;
  setEditData: (value: UserContent) => void;
  theme: "light" | "dark";
  setTheme: (value: "light" | "dark") => void;
  starredOpened: boolean;
  setStarredOpened: (value: boolean) => void;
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
    type: "",
    link: "",
    tags: [],
    notes: "",
    _id: "",
  },
  setEditData: () => {},
  theme: "light",
  setTheme: () => {},
  starredOpened: false,
  setStarredOpened: () => {},
  settingsOpened: false,
  setSettingsOpened: () => {},
});
