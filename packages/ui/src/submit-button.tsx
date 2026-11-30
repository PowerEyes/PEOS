"use client";

import { Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "./design-system";

type ButtonProps = React.ComponentProps<typeof Button>;

export type SubmitButtonProps = Omit<ButtonProps, "type" | "children"> & {
  children?: React.ReactNode;
  pendingLabel?: React.ReactNode;
  /** Override form status (useful for non-form async actions). */
  pending?: boolean;
};

/** Submit button that reflects `useFormStatus` or an explicit pending state. */
export function SubmitButton({
  children,
  pendingLabel = "Saving…",
  pending,
  disabled,
  className = "",
  ...props
}: SubmitButtonProps) {
  const { pending: formPending } = useFormStatus();
  const busy = pending ?? formPending;

  return (
    <Button
      type="submit"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={className}
      {...props}
    >
      {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
      <span>{busy ? pendingLabel : children}</span>
    </Button>
  );
}
