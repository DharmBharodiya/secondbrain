import { useContext, useId, useRef, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { AuthContext } from "../../Context/AuthContext";

export function InfoHint({ title, label = "What is this?", children }: { title: string; label?: string; children: ReactNode }) {
  const { theme } = useContext(AuthContext);
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  return <Popover.Root>
    <Popover.Trigger ref={trigger} type="button" aria-label={label}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500">
      <span aria-hidden="true">i</span>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content aria-labelledby={titleId} sideOffset={8} collisionPadding={12}
        onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus(); }}
        className={`z-[50010] w-[280px] max-w-[calc(100vw-24px)] rounded-xl border p-4 text-sm leading-relaxed shadow-xl ${theme === "dark" ? "border-white/20 bg-neutral-900 text-white" : "border-gray-200 bg-white text-gray-900"}`}>
        <h2 id={titleId} className="mb-2 font-semibold">{title}</h2>
        <div>{children}</div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
