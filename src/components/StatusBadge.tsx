type BadgeVariant =
  | "available"
  | "on_loan"
  | "overdue"
  | "pending"
  | "approved"
  | "declined"
  | "returned";

const CONFIG: Record<
  BadgeVariant,
  { label: string; pillClass: string; dotClass: string }
> = {
  available: {
    label: "Available",
    pillClass: "bg-ok-soft text-ok",
    dotClass: "bg-ok",
  },
  on_loan: {
    label: "On loan",
    pillClass: "bg-warn-soft text-warn",
    dotClass: "bg-warn",
  },
  overdue: {
    label: "Overdue",
    pillClass: "bg-danger-soft text-danger",
    dotClass: "bg-danger",
  },
  pending: {
    label: "Pending",
    pillClass: "bg-pending-soft text-pending",
    dotClass: "bg-pending",
  },
  approved: {
    label: "Approved",
    pillClass: "bg-ok-soft text-ok",
    dotClass: "bg-ok",
  },
  declined: {
    label: "Declined",
    pillClass: "bg-surface text-ink-2",
    dotClass: "bg-ink-3",
  },
  returned: {
    label: "Returned",
    pillClass: "bg-surface text-ink-2",
    dotClass: "bg-ink-3",
  },
};

export function StatusBadge({ variant }: { variant: BadgeVariant }) {
  const { label, pillClass, dotClass } = CONFIG[variant];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-[background-color,color] duration-150 ease-[var(--ease-out-quart)] ${pillClass}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full shrink-0 ${dotClass}`}
      />
      {label}
    </span>
  );
}
