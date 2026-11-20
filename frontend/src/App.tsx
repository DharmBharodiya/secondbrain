import { Routes, Route } from "react-router";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import SignupPage from "./pages/SignupPage";
import Dashboard from "./pages/Dashboard";
import ProtectedRoute from "./routes/ProtectedRoute";
import PublicRoute from "./routes/PublicRoute";
import ShareBoard from "./pages/Shareboard";
import NotFound from "./pages/NotFound";
import { useContext, useEffect } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { configureUnauthorized } from "./services/authFetch";
import { AuthContext } from "./Context/AuthContext";
import InfoPage from "./pages/InfoPage";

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

      <Routes>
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
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route path="/brain/:shareId" element={<ShareBoard />} />

        <Route path="/*" element={<NotFound />} />

        {/* Add more routes here */}
      </Routes>
    </div>
  );
}

export default App;
