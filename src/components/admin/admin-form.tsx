"use client";

import { useRouter } from "next/navigation";
import { createContext, useActionState, useContext, useEffect, useId } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import type { ActionResult, FieldErrors } from "@/lib/action-result";

const ErrorsContext = createContext<FieldErrors>({});
export const useFieldError = (name: string) => useContext(ErrorsContext)[name]?.[0];

/** Field ids are scoped per form so several forms on one page never share ids. */
const FormIdContext = createContext<string>("f");
export const useFieldId = (name: string) => {
  const scope = useContext(FormIdContext);
  return scope === "f" ? `f-${name}` : `f${scope}-${name}`;
};

export type FormAction = (prev: ActionResult<{ id?: string; setupLink?: string; redirectTo?: string }> | null, fd: FormData) => Promise<ActionResult<{ id?: string; setupLink?: string; redirectTo?: string }>>;

/**
 * Admin form shell: progressive-enhancement <form action>, server-side zod
 * validation, field errors via context, toast on success, optional redirect.
 */
export function AdminForm({
  action,
  children,
  submitLabel = "Save",
  className,
  footer,
  disabled = false,
  compact = false,
  onSuccess,
}: {
  action: FormAction;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  footer?: React.ReactNode;
  disabled?: boolean;
  /** Secondary forms (several per page): inline save bar instead of a sticky one. */
  compact?: boolean;
  onSuccess?: (data?: { id?: string; setupLink?: string; redirectTo?: string }) => void;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, null);
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message ?? "Saved");
      onSuccess?.(state.data);
      if (state.data?.redirectTo) router.push(state.data.redirectTo);
      else router.refresh();
    } else {
      toast.error(state.error);
    }
  }, [state, router, onSuccess]);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const formId = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <FormIdContext.Provider value={compact ? formId : "f"}>
    <ErrorsContext.Provider value={errors}>
      <form action={formAction} className={className} noValidate>
        {state && !state.ok ? (
          <Alert tone="danger" className="mb-6">
            {state.error}
            {Object.keys(errors).length ? (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {Object.entries(errors).map(([k, v]) => (v?.[0] ? <li key={k}><span className="font-mono">{k}</span>: {v[0]}</li> : null))}
              </ul>
            ) : null}
          </Alert>
        ) : null}
        <fieldset disabled={disabled || pending} className="contents">
          {children}
        </fieldset>
        <div className={compact ? "mt-4 flex flex-wrap items-center justify-end gap-3" : "glass-chrome sticky bottom-3 z-10 mt-8 flex flex-wrap items-center justify-end gap-3 rounded-[1.25rem] px-4 py-3 sm:rounded-full sm:py-2 sm:pr-2 sm:pl-5"}>
          {footer}
          {!disabled ? (
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          ) : (
            <p className="text-sm text-muted">Read-only — you don&apos;t have permission to edit.</p>
          )}
        </div>
      </form>
    </ErrorsContext.Provider>
    </FormIdContext.Provider>
  );
}
