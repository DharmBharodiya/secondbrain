import { useState } from "react";
import { FolderContent } from "./FolderContext";

export const FolderProvider = ({ children }: { children: React.ReactNode }) => {
  const [folders, setFolders] = useState<string | null>("all");

  return (
    <FolderContent.Provider value={{ folders, setFolders }}>
      {children}
    </FolderContent.Provider>
  );
};
