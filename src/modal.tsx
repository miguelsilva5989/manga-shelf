import { t } from "./i18n";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function useModal(open = true) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    // Keep the shelf in place when the scroll lock hides a desktop scrollbar.
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbar > 0)
      document.body.style.setProperty("--scrollbar-width", scrollbar + "px");
    dialog.showModal();
    return () => {
      dialog.close();
      if (scrollbar > 0) document.body.style.removeProperty("--scrollbar-width");
    };
  }, [open]);
  return ref;
}

export function Modal({
  title,
  close,
  children,
  wide,
  className,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const heading = useId();
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      className={className ?? (wide ? "wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby={heading}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="row modal-head">
          <h2 id={heading}>{title}</h2>
          <button className="icon" aria-label={t("Close")} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
