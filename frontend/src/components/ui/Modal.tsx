import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ReactNode, type ReactElement, type RefObject } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean; onOpenChange: (open: boolean) => void; title: string;
  children: ReactNode; trigger?: ReactElement; className?: string;
  // For content that focuses itself on mount, which hides the earlier focus from this component.
  returnFocus?: RefObject<HTMLElement | null>;
  // Runs after focus has returned, so another dialog opened here restores focus to the same place.
  onClosed?: () => void;
}
export default function Modal({ open, onOpenChange, title, children, trigger, className, returnFocus, onClosed }: ModalProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 bg-black/70 z-[50000]" />
      <Dialog.Content aria-describedby={undefined}
        className={className ?? "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[90vw] max-w-5xl max-h-[90dvh] overflow-auto rounded-2xl bg-white text-black p-4 z-[50001]"}
        onOpenAutoFocus={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
        onCloseAutoFocus={event => {
          if (!trigger) {
            event.preventDefault();
            const previous = (returnFocus ?? previousFocus).current;
            const target = previous?.isConnected ? previous
              : document.querySelector<HTMLElement>("[data-focus-fallback]") ?? document.querySelector<HTMLElement>('[aria-label="Open menu"]');
            target?.focus();
          }
          onClosed?.();
        }}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        <Dialog.Close asChild><button type="button" aria-label={`Close ${title}`} className="absolute top-2 right-2 z-50 rounded-full bg-accent-fill text-on-accent p-2"><X size={18} /></button></Dialog.Close>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
