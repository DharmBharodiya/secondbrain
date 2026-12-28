import { startTransition, useContext, useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { AuthContext } from "../Context/AuthContext";
import { DeleteAccountService } from "../services/AuthService";
import Modal from "./ui/Modal";

const CONFIRMATION = "delete my account";
const field = "mt-1 w-full rounded-md border border-gray-400 bg-white p-2 text-black";

function DeleteAccountForm({ onCancel }: { onCancel: () => void }) {
  const { token, logOut, setSettingsOpened } = useContext(AuthContext);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const id = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const deletion = useMutation({
    mutationFn: (values: { token: string; password: string; confirmation: string }) => DeleteAccountService(values),
    onSuccess: () => {
      // One transition, like the router's own update: signing out first would let ProtectedRoute redirect to /login.
      startTransition(() => {
        navigate("/", { replace: true, state: { accountDeleted: true } });
        logOut();
        setSettingsOpened(false);
      });
      queryClient.clear();
    },
  });
  const ready = !!token && !!password && confirmation.trim() === CONFIRMATION && !deletion.isPending;

  return <form className="flex flex-col gap-4" onSubmit={event => {
    event.preventDefault();
    if (ready) deletion.mutate({ token, password, confirmation: confirmation.trim() });
  }}>
    <h2 className="pr-10 text-xl font-semibold text-red-700">Delete your account?</h2>
    <p>You will be signed out everywhere and your account and data will be permanently deleted. This can't be undone.</p>
    <div>
      <label htmlFor={`${id}-password`}>Your password</label>
      <input id={`${id}-password`} type="password" name="password" autoComplete="current-password" required
        className={field} value={password} onChange={event => setPassword(event.target.value)} />
    </div>
    <div>
      <label htmlFor={`${id}-confirmation`}>Type <strong>{CONFIRMATION}</strong> to confirm</label>
      <input id={`${id}-confirmation`} type="text" name="confirmation" autoComplete="off" autoCapitalize="none" spellCheck={false} required
        className={field} value={confirmation} onChange={event => setConfirmation(event.target.value)} />
    </div>
    {deletion.isError && <p role="alert" className="text-red-700">{deletion.error.message}</p>}
    <div className="flex flex-wrap justify-end gap-3">
      <button type="button" onClick={onCancel} className="cursor-pointer rounded-md border border-gray-400 px-4 py-2">Cancel</button>
      <button type="submit" disabled={!ready}
        className="cursor-pointer rounded-md bg-red-700 px-4 py-2 text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50">
        {deletion.isPending ? "Deleting..." : "Permanently delete"}</button>
    </div>
  </form>;
}

export default function DeleteAccount({ onGoToExport }: { onGoToExport: () => void }) {
  const [open, setOpen] = useState(false);
  return <section className="ml-10 mb-12 max-w-md rounded-xl border border-red-600 p-4">
    <h2 className="mb-3 text-lg font-semibold text-red-600">Delete account</h2>
    <p>This permanently deletes your account: everything you saved, your uploaded images, stars, comments, public board with all its comments, and settings. It can't be undone.</p>
    <p className="my-3">Want a copy? <a href="#export-data" className="underline" onClick={event => { event.preventDefault(); onGoToExport(); }}>Export my data</a> first.</p>
    <Modal open={open} onOpenChange={setOpen} title="Delete account"
      className="fixed left-1/2 top-1/2 z-[50001] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-white p-6 text-black"
      trigger={<button type="button" className="cursor-pointer rounded-md bg-red-700 px-4 py-2 text-white transition-colors hover:bg-red-800">Delete account</button>}>
      <DeleteAccountForm onCancel={() => setOpen(false)} />
    </Modal>
  </section>;
}
