import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { classNames, humanize, initials } from "../lib/format";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-header">
      <div>
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Avatar({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={`avatar avatar--${size}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export function StatusBadge({
  value,
  tone,
}: {
  value: string;
  tone?: "green" | "amber" | "red" | "blue" | "gray";
}) {
  const derived =
    tone ??
    {
      active: "green",
      open: "green",
      approved: "green",
      trackable: "green",
      closed: "gray",
      inactive: "gray",
      invited: "blue",
      corrected: "blue",
      pending: "amber",
      stale: "amber",
      auto_closed: "amber",
      disputed: "red",
      rejected: "red",
      permission_denied: "red",
      services_disabled: "red",
    }[value] ??
    "gray";
  return (
    <span className={`status-badge status-badge--${derived}`}>
      {humanize(value)}
    </span>
  );
}

export function Metric({
  label,
  value,
  detail,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon: LucideIcon;
  tone?: "default" | "good" | "warn" | "bad";
}) {
  return (
    <div className={`metric metric--${tone}`}>
      <div className="metric__label">
        <Icon size={17} aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="metric__value">{value}</div>
      {detail ? <div className="metric__detail">{detail}</div> : null}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="search-input">
      <Search size={17} aria-hidden="true" />
      <span className="sr-only">{placeholder}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
        >
          <X size={15} />
        </button>
      ) : null}
    </label>
  );
}

export function LoadingState({ label = "Loading data" }: { label?: string }) {
  return (
    <div className="state-block" role="status">
      <LoaderCircle className="spin" size={24} aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const message =
    error instanceof Error ? error.message : "This data could not be loaded.";
  return (
    <div className="state-block state-block--error" role="alert">
      <AlertTriangle size={24} aria-hidden="true" />
      <div>
        <strong>Unable to load this view</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <button
          className="button button--secondary button--sm"
          onClick={onRetry}
        >
          <RefreshCw size={15} /> Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-block state-block--empty">
      <Inbox size={25} aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function ProgressBar({
  value,
  tone = "green",
}: {
  value: number;
  tone?: "green" | "amber" | "red" | "blue";
}) {
  return (
    <div className="progress" aria-label={`${Math.round(value)} percent`}>
      <span
        className={`progress__bar progress__bar--${tone}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  width = "md",
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  width?: "sm" | "md" | "lg" | "xl";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.body.classList.add("modal-open");
    document.addEventListener("keydown", listener);
    window.setTimeout(() => ref.current?.focus(), 0);
    return () => {
      document.body.classList.remove("modal-open");
      document.removeEventListener("keydown", listener);
    };
  }, [onClose, open]);
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className={`modal modal--${width}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        ref={ref}
      >
        <header className="modal__header">
          <div>
            <h2 id="modal-title">{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={19} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "danger",
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose} width="sm">
      <p className="confirm-copy">{description}</p>
      <div className="modal__actions">
        <button
          className="button button--secondary"
          onClick={onClose}
          disabled={busy}
        >
          Cancel
        </button>
        <button
          className={classNames(
            "button",
            tone === "danger" ? "button--danger" : "button--primary",
          )}
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? <LoaderCircle className="spin" size={16} /> : null}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Pagination({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <span>{total} records</span>
      <div>
        <button
          className="icon-button icon-button--sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={17} />
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button
          className="icon-button icon-button--sm"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}

export function SavedNotice() {
  return (
    <span className="saved-notice">
      <CheckCircle2 size={15} /> All changes saved
    </span>
  );
}
