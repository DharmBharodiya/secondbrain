import ResponsiveImage from "../components/ResponsiveImage";
import { useContext, useState } from "react";
import InputBox from "../components/auth/InputBox";
import { AiFeaturesField } from "../components/ui/AiFeatures";
import { BoardTaglineField } from "../components/ui/BoardTagline";
import { Link, NavLink, useNavigate } from "react-router";
import { AuthContext } from "../Context/AuthContext";
import Navbar from "../components/Navbar";
import { useSignup } from "../hooks/useContentQueries";

const SignupPage = () => {
  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [sharedQuote, setSharedQuote] = useState<string>("");
  const [aiFeaturesEnabled, setAiFeaturesEnabled] = useState(true);

  const navigate = useNavigate();

  const { theme } = useContext(AuthContext);

  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"success" | "error">("error");

  const signupMutation = useSignup();

  const handleSignup = async () => {
    if (signupMutation.isPending) return;
    signupMutation.mutate(
      { username, password, sharedQuote, aiFeaturesEnabled },
      {
        onSuccess: (result) => {
          setStatus("success");
          setMessage(
            result.message || "Signup successful! Redirecting to login...",
          );
          console.log("Signup Successful.");
          setTimeout(() => {
            navigate("/login");
          }, 1000);
        },
        onError: (err) => {
          setStatus("error");
          const errorMessage =
            err instanceof Error
              ? err.message
              : "Signup failed. Please try again.";
          setMessage(errorMessage);
        },
      },
    );
  };

  return (
    <>
      <Navbar />
      <div className="mt-30 md:mt-4 flex-col md:flex md:flex-row justify-center items-center">
        <div className="hidden md:block rounded-lg md:mb-0 mb-5">
          <ResponsiveImage className="w-80 h-80 rounded-lg" name="orange-3" sizes="(min-width: 768px) 320px, 100vw" alt="image" />
        </div>
        <div className="md:ml-10 w-80">
          <div className="flex justify-center items-center flex-col">
            <h1 className="font-advercase text-2xl ">Create your archive</h1>
            <p>Start collecting what matters</p>
          </div>
          <form className="flex flex-col mt-3" onSubmit={event => { event.preventDefault(); void handleSignup(); }}>
            <InputBox
              type="text"
              placeholder="Enter your username"
              name="username" autoComplete="username"
              value={username}
              changeEvent={(e) => setUsername(e.target.value)}
            />
            <InputBox
              type="password"
              placeholder="Enter your password"
              name="password" autoComplete="new-password"
              value={password}
              changeEvent={(e) => setPassword(e.target.value)}
            />
            <BoardTaglineField value={sharedQuote} onChange={setSharedQuote} />
            <AiFeaturesField optional checked={aiFeaturesEnabled} onChange={setAiFeaturesEnabled} />
            <Link to="/privacy" target="_blank" className="mb-4 text-sm text-center underline">How Archive handles your data (opens in a new tab)</Link>
            <button
              className={`${theme === "dark" ? "bg-white text-black" : "bg-black text-white"} px-6 py-2 rounded-lg font-semibold cursor-pointer`}
              type="submit" disabled={signupMutation.isPending}
            >
              Sign Up
            </button>
            <p className={`text-sm text-center ${status === "error" ? "text-red-700 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>{message}</p>
            <p className="text-sm text-center mt-2">
              already an user →
              <NavLink to="/login" className="text-accent-ink">
                login
              </NavLink>
            </p>
          </form>
        </div>
        <div className="block md:hidden mt-4 md:mt-0 rounded-lg md:mb-0 mb-5">
          <ResponsiveImage className="w-80 h-80 rounded-lg" name="orange-3" sizes="(min-width: 768px) 320px, 100vw" alt="image" />
        </div>
      </div>
    </>
  );
};

export default SignupPage;
