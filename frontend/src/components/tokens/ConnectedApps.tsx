import { useContext, useId, useState } from "react";
import { TOKEN_DEFAULT_DAYS, TOKEN_NAME_MAX, type TokenSummary } from "../../../../backend/src/shared/tokens";
import { BACKEND_URL } from "../../config/config";
import { AuthContext } from "../../Context/AuthContext";
import { useCreateToken, useRevokeToken, useTokens } from "../../hooks/useTokens";
import { formatContentDate } from "../../lib/dates";
import { field, primaryButton, secondaryButton } from "../trails/styles";
import Modal from "../ui/Modal";

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = String(TOKEN_DEFAULT_DAYS); // A token that never expires has to be chosen.
const code = "block rounded-md border border-gray-400 bg-gray-100 p-3 font-mono text-sm text-black wrap-anywhere select-all";
const connectCommand = `claude mcp add --transport http archive ${BACKEND_URL.replace(/\/+$/, "")}/mcp --header "Authorization: Bearer <your token>"`;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setMessage("Copied."); }
    catch { setMessage("Unable to copy. Select the text and copy it yourself."); }
  };
  return <div className="mt-2 flex flex-wrap items-center gap-3">
    <button type="button" className={secondaryButton} onClick={() => { void copy(); }}>{label}</button>
    <span aria-live="polite">{message}</span>
  </div>;
}

function TokenRow({ item, onRevoke }: { item: TokenSummary; onRevoke: () => void }) {
  const expired = !!item.expiresAt && new Date(item.expiresAt) <= new Date();
  return <li className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 py-3">
    <div className="min-w-0">
      <p className="font-semibold wrap-anywhere">{item.name}</p>
      <p><code className="font-mono">{item.prefix}…</code> · {item.scopes.includes("write") ? "Read and save" : "Read only"}</p>
      <p>Created: {formatContentDate(item.createdAt)} · Last used: {item.lastUsedAt ? formatContentDate(item.lastUsedAt) : "Never"}</p>
      {item.expiresAt && <p className={expired ? "font-semibold text-red-700" : undefined}>{expired ? "Expired" : "Expires"}: {new Date(item.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>}
    </div>
    <button type="button" className={secondaryButton} aria-label={`Revoke ${item.name}`} onClick={onRevoke}>Revoke</button>
  </li>;
}

export default function ConnectedApps() {
  const { token } = useContext(AuthContext);
  const session = token ?? "";
  const tokens = useTokens(session), creation = useCreateToken(), revocation = useRevokeToken();
  const [name, setName] = useState("");
  const [canSave, setCanSave] = useState(false);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [revoking, setRevoking] = useState<TokenSummary | null>(null);
  const id = useId();
  const created = creation.data;

  const create = () => {
    if (!session || !name.trim() || creation.isPending) return;
    creation.mutate({
      token: session, name: name.trim(), scopes: canSave ? ["read", "write"] : ["read"],
      ...(days ? { expiresAt: new Date(Date.now() + Number(days) * DAY_MS).toISOString() } : { neverExpires: true }),
    }, { onSuccess: () => { setName(""); setCanSave(false); setDays(DEFAULT_DAYS); } });
  };
  const closeRevoke = () => { setRevoking(null); revocation.reset(); };

  return <section aria-labelledby={`${id}-heading`} className="ml-10 mb-12 max-w-md">
    <h2 id={`${id}-heading`} className="text-orange-700 text-lg font-semibold mb-3">Connected apps:</h2>
    <div className="min-w-0 rounded-xl border border-gray-400/40 p-4 text-sm">
      <p>Let an AI assistant, such as Claude Code, use your archive. Each app needs its own access token. An app with a token can read everything you saved, including private items, and what it reads goes to the company behind it.</p>

      {created ? <div className="my-4 rounded-md border-2 border-orange-700 p-3">
        <h3 className="font-semibold wrap-anywhere">Token for {created.details.name}</h3>
        <p role="alert" className="my-2"><strong>Copy it now. You won't see it again.</strong> Treat it like a password: anyone who has it can {created.details.scopes.includes("write") ? "read and add to" : "read"} your archive.</p>
        <code aria-label="New access token" className={code}>{created.token}</code>
        <CopyButton text={created.token} label="Copy token" />
        <button type="button" className={`${primaryButton} mt-3`} onClick={() => creation.reset()}>I copied it</button>
      </div> : <form className="my-4 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); create(); }}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-name`} className="font-semibold">App name</label>
          <input id={`${id}-name`} type="text" name="tokenName" autoComplete="off" maxLength={TOKEN_NAME_MAX} placeholder="Claude Code on my laptop"
            className={field} value={name} onChange={event => setName(event.target.value)} />
        </div>
        <fieldset>
          <legend className="font-semibold">Access</legend>
          {([[false, "Read only"], [true, "Read and save new items"]] as const).map(([value, label]) => <label key={label} className="flex min-h-11 items-center gap-2">
            <input type="radio" name="tokenAccess" className="size-5 shrink-0 accent-orange-600" checked={canSave === value} onChange={() => setCanSave(value)} />{label}
          </label>)}
          <p>No app can edit or delete what you saved.</p>
        </fieldset>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-expiry`} className="font-semibold">Expires</label>
          <select id={`${id}-expiry`} name="tokenExpiry" className={field} value={days} onChange={event => setDays(event.target.value)}>
            <option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option><option value="">Never</option>
          </select>
        </div>
        {creation.isError && <p role="alert" className="text-red-700">{creation.error.message}</p>}
        <button type="submit" className={`${primaryButton} self-start`} disabled={!session || !name.trim() || creation.isPending}>{creation.isPending ? "Creating..." : "Create token"}</button>
      </form>}

      <h3 id={`${id}-list`} className="font-semibold">Your tokens</h3>
      {tokens.isError ? <p className="my-2">Unable to load your tokens. <button type="button" className="cursor-pointer underline" onClick={() => { void tokens.refetch(); }}>Try again</button></p>
        : !tokens.data ? <p className="my-2">Loading...</p>
        : !tokens.data.length ? <p className="my-2">No apps are connected.</p>
        : <ul aria-labelledby={`${id}-list`} className="mt-2">{tokens.data.map(item => <TokenRow key={item.id} item={item} onRevoke={() => setRevoking(item)} />)}</ul>}

      <h3 className="mt-4 font-semibold">Connect Claude Code</h3>
      <p className="my-2">Create a token, then run this in a terminal, with your token in place of <code>&lt;your token&gt;</code>:</p>
      <code aria-label="Command to connect Claude Code" className={code}>{connectCommand}</code>
      <CopyButton text={connectCommand} label="Copy command" />
    </div>

    <Modal open={!!revoking} onOpenChange={open => { if (!open) closeRevoke(); }} title="Revoke token"
      className="fixed left-1/2 top-1/2 z-[50001] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-white p-6 text-black">
      <h2 className="pr-10 text-xl font-semibold wrap-anywhere">Revoke {revoking?.name}?</h2>
      <p className="my-3">The app that uses this token loses access to your archive at once. This can't be undone, but you can create a new token.</p>
      {revocation.isError && <p role="alert" className="my-3 text-red-700">{revocation.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={closeRevoke}>Cancel</button>
        <button type="button" className={primaryButton} disabled={revocation.isPending}
          onClick={() => { if (revoking) revocation.mutate({ token: session, id: revoking.id }, { onSuccess: closeRevoke }); }}>{revocation.isPending ? "Revoking..." : "Revoke token"}</button>
      </div>
    </Modal>
  </section>;
}
