import DeleteAccount from "./DeleteAccount";
import ConnectedApps from "./tokens/ConnectedApps";
import { Input } from "./ui/Fields";
import RevisitFields from "./revisit/RevisitFields";
import { AiFeaturesField } from "./ui/AiFeatures";
import { BoardTaglineField } from "./ui/BoardTagline";
import { useMutation } from "@tanstack/react-query";
import { useContext, useEffect, useRef, useState } from "react";
import { AuthContext } from "../Context/AuthContext";
import { useUpdateAiFeatures, useUpdateUsername, useUpdateSharedQuote } from "../hooks/useContentQueries";
import { useUpdateRevisitSettings } from "../hooks/useRevisit";
import type { RevisitSettings } from "../../../backend/src/shared/revisit";
import { ExportData, UpdatePassword } from "../services/ContentService";
import { downloadExport } from "../api/downloadExport";
import { ApiError } from "../api/client";
import { isRateLimited } from "../api/queryClient";

type RevisitChoice = Pick<RevisitSettings, "revisitEnabled" | "revisitPerDay">;
const Settings = ({ username, aiFeaturesEnabled, revisit, startAt }: { username: string; aiFeaturesEnabled?: boolean; revisit?: RevisitChoice; startAt?: "tagline" | "ai" | "revisit" }) => {
  const [theUsername, setTheUsername] = useState(username);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"success" | "error">("error");
  const [sharedQuote, setSharedQuote] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const { token, theme, setToken } = useContext(AuthContext);

  const exportButton = useRef<HTMLButtonElement>(null);
  const taglineForm = useRef<HTMLFormElement>(null);
  const aiSection = useRef<HTMLElement>(null);
  const revisitSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!startAt) return;
    // Waits a frame so the dialog first records where to return focus when it closes.
    const frame = requestAnimationFrame(() => {
      const section = startAt === "ai" ? aiSection.current : startAt === "revisit" ? revisitSection.current : taglineForm.current;
      section?.querySelector("input")?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [startAt]);

  const updateMutation = useUpdateUsername();
  const quoteMutation = useUpdateSharedQuote();
  const aiMutation = useUpdateAiFeatures();
  const revisitMutation = useUpdateRevisitSettings();
  const passwordMutation = useMutation({ mutationFn: (values: { token: string; oldPassword: string; newPassword: string }) => UpdatePassword(values.token, values.oldPassword, values.newPassword) });
  const exportMutation = useMutation({ mutationFn: (token: string) => ExportData(token) });
  const handleExport = async () => {
    if (!token || exportMutation.isPending) return;
    setMessage("");
    try {
      const data = await exportMutation.mutateAsync(token);
      downloadExport(data);
      setStatus("success"); setMessage("Your archive has been exported.");
    } catch (error) {
      setStatus("error"); setMessage(error instanceof Error ? error.message : "Unable to export your archive.");
    }
  };

  const handleAiFeatures = async (enabled: boolean) => {
    if (!token || aiMutation.isPending) return;
    setMessage("");
    try {
      const result = await aiMutation.mutateAsync({ token, aiFeaturesEnabled: enabled });
      setStatus("success"); setMessage(result.message);
    } catch (error) {
      setStatus("error"); setMessage(error instanceof Error ? error.message : "Unable to update AI features.");
    }
  };

  const handleRevisit = async (settings: Partial<RevisitChoice>) => {
    if (!token || revisitMutation.isPending) return;
    setMessage("");
    try {
      const result = await revisitMutation.mutateAsync({ token, settings });
      setStatus("success"); setMessage(result.message);
    } catch (error) {
      setStatus("error"); setMessage(error instanceof Error ? error.message : "Unable to update Revisit.");
    }
  };

  const handleUpdate = async () => {
    if (updateMutation.isPending) return;
    setStatus("error");
    // Check if username is the same as current
    if (theUsername === username) {
      setMessage("Enter a new username.");
      return;
    }

    // Check if username is empty or only whitespace
    if (!theUsername.trim()) {
      setMessage("Username cannot be empty.");
      return;
    }

    // Check minimum length
    if (theUsername.trim().length < 3) {
      setMessage("Username must be at least 3 characters long.");
      return;
    }

    if (token) {
      try {
        const result = await updateMutation.mutateAsync({
          newUsername: theUsername.trim(),
          token,
        });

        setStatus("success");
        setMessage(result.message || "Username updated successfully!");
        console.log("Result: ", result.message);
      } catch (error: unknown) {
        // Display specific error messages
        let errorMsg = (error instanceof Error ? error.message : "") || "Failed to update username";

        // Detect 500 error (username duplicate/already exists)
        if (errorMsg.includes("400")) {
          errorMsg = "Username already exists.";
        }

        setMessage(errorMsg);
        console.error("Update error:", error);
      }
    }
  };

  const handleUpdateSharedQuote = async () => {
    if (quoteMutation.isPending) return;
    setStatus("error");

    if (token) {
      try {
        const result = await quoteMutation.mutateAsync({ token, sharedQuote: sharedQuote.trim() });
        setStatus("success");
        setMessage(result.message || "Board tagline updated successfully!");
      } catch (error: unknown) {
        setMessage((error instanceof Error ? error.message : "") || "Failed to update board tagline");
      }
    }
  };

  const handleUpdatePassword = async () => {
    if (passwordMutation.isPending) return;
    setStatus("error");
    if (!oldPassword.trim() || !newPassword.trim()) {
      setMessage("Both passwords are required.");
      return;
    }

    if (oldPassword.length < 6) {
      setMessage("Old password must be at least 6 characters.");
      return;
    }

    if (newPassword.length < 6) {
      setMessage("New password must be at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setMessage("New passwords do not match.");
      return;
    }

    if (oldPassword === newPassword) {
      setMessage("New password must be different from old password.");
      return;
    }

    if (token) {
      try {
        const result = await passwordMutation.mutateAsync({ token, oldPassword, newPassword });
        localStorage.setItem("token", result.token);
        setToken(result.token);
        setStatus("success");
        setMessage((result.message || "Password updated successfully!") + (result.appsDisconnected ? " Your connected apps were disconnected. Create new tokens to reconnect." : ""));
        setOldPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } catch (error: unknown) {
        setMessage(error instanceof ApiError && error.code === "wrong_password" ? "Your old password is incorrect. Your password was not changed."
          : isRateLimited(error) ? "Too many attempts to change your password. Wait 15 minutes and try again."
          : (error instanceof Error ? error.message : "") || "Failed to update password");
        console.error("Update error:", error);
      }
    }
  };

  return (
    <div className="p-6 pl-2 ml-0 md:ml-10 flex flex-col md:pt-10 pt-30 h-screen flex-1 w-full overflow-y-auto">
      <div className="mb-8 ml-10">
        <h1 className="font-advercase text-5xl">Settings</h1>
        <p>all things - you</p>
      </div>

      {/* Message Display */}
      {message && (
        <div role={status === "error" ? "alert" : "status"} className={`ml-10 mb-6 p-3 rounded-md ${status === "error" ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>
          {message}
        </div>
      )}

      <section id="export-data" className="ml-10 mb-12">
        <h2 className="text-orange-700 text-lg font-semibold mb-3">Your data:</h2>
        <button ref={exportButton} type="button" aria-label="Export my data" disabled={!token || exportMutation.isPending}
          className="text-on-accent bg-accent-fill px-4 py-2 rounded-md cursor-pointer hover:bg-orange-800 transition-colors"
          onClick={() => { void handleExport(); }}>{exportMutation.isPending ? "Exporting..." : "Export my data"}</button>
      </section>

      <section ref={aiSection} className="ml-10 mb-12 max-w-md">
        <h2 className="text-orange-700 text-lg font-semibold mb-3">AI features:</h2>
        {/* Disabled until the saved choice is known. */}
        <AiFeaturesField checked={aiMutation.isPending ? aiMutation.variables.aiFeaturesEnabled : aiFeaturesEnabled ?? false}
          disabled={!token || aiFeaturesEnabled === undefined || aiMutation.isPending} onChange={enabled => { void handleAiFeatures(enabled); }} />
      </section>

      <section ref={revisitSection} className="ml-10 mb-12 max-w-md">
        <h2 className="text-orange-700 text-lg font-semibold mb-3">Revisit:</h2>
        {/* Disabled until the saved choice is known. */}
        <RevisitFields value={{ revisitEnabled: false, revisitPerDay: 5, ...revisit, ...(revisitMutation.isPending ? revisitMutation.variables.settings : {}) }}
          disabled={!token || !revisit || revisitMutation.isPending} onChange={change => { void handleRevisit(change); }} />
      </section>

      {/* A new session starts afresh, so a token that no longer works does not stay on screen. */}
      <ConnectedApps key={token} />

      {/* Update Username Section */}
      <form className="ml-10 w-fit mb-12" onSubmit={event => { event.preventDefault(); void handleUpdate(); }}>
        <h2 className="text-orange-700 text-lg font-semibold mb-3">
          Update username:
        </h2>
        <Input label="Username"
          className={`${theme === "dark" ? "text-gray-300 bg-gray-900" : "text-gray-800 bg-white"} text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 font-garamond font-light placeholder-accent-ink`}
          type="text"
          placeholder="Username"
          name="username"
          value={theUsername}
          onChange={(e) => setTheUsername(e.target.value)}
        />
        <button
          className="text-on-accent bg-accent-fill w-full md:w-48 px-4 py-2 rounded-md cursor-pointer hover:bg-orange-800 transition-colors"
          type="submit" disabled={updateMutation.isPending}
        >
          Update Username
        </button>
      </form>

      {/* Update Shared Quote Section */}
      <form ref={taglineForm} className="ml-10 w-fit mb-12" onSubmit={event => { event.preventDefault(); void handleUpdateSharedQuote(); }}>
        <BoardTaglineField value={sharedQuote} onChange={setSharedQuote} />
        <button
          className="text-on-accent bg-accent-fill w-full md:w-48 px-4 py-2 rounded-md cursor-pointer hover:bg-orange-800 transition-colors"
          type="submit" disabled={quoteMutation.isPending}
        >
          Update Quote
        </button>
      </form>

      {/* Update Password Section */}
      <form className="ml-10 w-fit mb-12" onSubmit={event => { event.preventDefault(); void handleUpdatePassword(); }}>
        <h2 className="text-orange-700 text-lg font-semibold mb-3">
          Update password:
        </h2>
        <div className="space-y-3">
          <Input label="Old password"
            className={`${theme === "dark" ? "text-gray-300 bg-gray-900" : "text-gray-800 bg-white"} text-lg w-full border-b-2 border-orange-600 outline-0 mb-3 font-garamond font-light placeholder-accent-ink p-2`}
            type="password"
            placeholder="Old password"
            name="oldPassword" autoComplete="current-password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
          />
          <Input label="New password"
            className={`${theme === "dark" ? "text-gray-300 bg-gray-900" : "text-gray-800 bg-white"} text-lg w-full border-b-2 border-orange-600 outline-0 mb-3 font-garamond font-light placeholder-accent-ink p-2`}
            type="password"
            placeholder="New password"
            name="newPassword" autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Input label="Confirm new password"
            className={`${theme === "dark" ? "text-gray-300 bg-gray-900" : "text-gray-800 bg-white"} text-lg w-full border-b-2 border-orange-600 outline-0 mb-3 font-garamond font-light placeholder-accent-ink p-2`}
            type="password"
            placeholder="Confirm new password"
            name="confirmPassword" autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        <button
          className="text-on-accent bg-accent-fill w-full md:w-48 px-4 py-2 rounded-md cursor-pointer hover:bg-orange-800 transition-colors"
          type="submit" disabled={passwordMutation.isPending}
        >
          Update Password
        </button>
      </form>

      <DeleteAccount onGoToExport={() => exportButton.current?.focus()} />
    </div>
  );
};

export default Settings;
