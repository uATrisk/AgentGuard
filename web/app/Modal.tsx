import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    const trigger = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="modal-title"
    >
      <div className="bar">
        <h2 id="modal-title">{title}</h2>
        <button
          className="icon"
          onClick={close}
          aria-label={
            title === "Event details" ? "Close event details" : "Close"
          }
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
