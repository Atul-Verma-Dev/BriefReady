import { forwardRef, useId } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "../../lib/utils";

function FieldShell({ id, label, icon: Icon, hint, error, required, children }) {
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="field-label">
          {label}
          {required && <span className="ml-1 text-accent-violet">*</span>}
        </label>
      )}
      <div className={cn("field-glow-wrap relative", error && "ring-1 ring-accent-rose/40 rounded-xl")}>
        {Icon && (
          <Icon
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
            aria-hidden="true"
          />
        )}
        {children(Icon ? "pl-10" : "")}
      </div>
      {error ? (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-accent-rose">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : (
        hint && <p className="mt-2 text-[11.5px] leading-relaxed text-ink-400">{hint}</p>
      )}
    </div>
  );
}

export const TextField = forwardRef(function TextField(
  { label, icon, hint, error, required, className = "", id, ...props },
  ref
) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <FieldShell
      id={fieldId}
      label={label}
      icon={icon}
      hint={hint}
      error={error}
      required={required}
    >
      {(padding) => (
        <input
          ref={ref}
          id={fieldId}
          className={cn("field h-11", padding, className)}
          aria-invalid={Boolean(error)}
          required={required}
          {...props}
        />
      )}
    </FieldShell>
  );
});

export const TextAreaField = forwardRef(function TextAreaField(
  { label, icon, hint, error, required, className = "", id, rows = 4, ...props },
  ref
) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <FieldShell
      id={fieldId}
      label={label}
      icon={icon}
      hint={hint}
      error={error}
      required={required}
    >
      {(padding) => (
        <textarea
          ref={ref}
          id={fieldId}
          rows={rows}
          className={cn("field resize-none leading-relaxed", icon && "pl-10", className)}
          aria-invalid={Boolean(error)}
          required={required}
          {...props}
        />
      )}
    </FieldShell>
  );
});
