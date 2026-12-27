import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
// import App from "./App.tsx";
import App from "@/App.tsx";
import { BrowserRouter } from "react-router";
import { AuthProvider } from "./Context/AuthProvider.tsx";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "./api/queryClient.ts";
import { FolderProvider } from "./Context/FolderProvider.tsx";

const queryClient = createQueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <FolderProvider>
        <AuthProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AuthProvider>
      </FolderProvider>
    </QueryClientProvider>
  </StrictMode>,
);
