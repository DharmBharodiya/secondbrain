import { Routes, Route } from "react-router";
import ProtectedRoute from "./routes/ProtectedRoute";
import PublicRoute from "./routes/PublicRoute";
import { lazy, Suspense, useContext, useEffect } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { configureUnauthorized } from "./api/client";
import { AuthContext } from "./Context/AuthContext";

import Loading from "./components/Loading";
const HomePage = lazy(() => import("./pages/HomePage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const ShareBoard = lazy(() => import("./pages/Shareboard"));
const PublicTrailPage = lazy(() => import("./pages/PublicTrailPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const InfoPage = lazy(() => import("./pages/InfoPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));

function App() {
  const { theme, logOut } = useContext(AuthContext);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => configureUnauthorized({
    logOut,
    clear: () => queryClient.clear(),
    navigate: () => navigate("/login", { replace: true }),
  }), [logOut, queryClient, navigate]);

  return (
    <div
      className={`${theme === "dark" ? "bg-black text-white" : "bg-white text-black"} w-full min-h-screen flex flex-col justify-center items-center selection:bg-orange-600 selection:text-white`}
    >
      {/* <Navbar /> */}

      <Suspense fallback={<Loading message="Loading page..." />}><Routes>
        <Route path="/" element={<HomePage />} />
        <Route
          path="/login"
          element={
            <PublicRoute>
              <LoginPage />
            </PublicRoute>
          }
        />
        <Route
          path="/signup"
          element={
            <PublicRoute>
              <SignupPage />
            </PublicRoute>
          }
        />
        <Route path="/info/:topic" element={<InfoPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route path="/brain/:shareId" element={<ShareBoard />} />
        <Route path="/t/:slug" element={<PublicTrailPage />} />

        <Route path="/*" element={<NotFound />} />

        {/* Add more routes here */}
      </Routes></Suspense>
    </div>
  );
}

export default App;
