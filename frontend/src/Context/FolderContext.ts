import { createContext } from "react";

type FolderContextType = {
  folders: string | null;
  setFolders: React.Dispatch<React.SetStateAction<string | null>>;
};

export const FolderContent = createContext<FolderContextType>({
  folders: "all",
  setFolders: () => {},
});
