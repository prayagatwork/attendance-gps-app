import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LeaveRequest } from "@fieldmark/shared";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  MessageSquareText,
  ShieldAlert,
  WalletCards,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
} from "../components/UI";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/format";

type ReviewChoice = "approved" | "rejected";

export function LeavesPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [selected, setSelected] = useState<LeaveRequest | null>(null);
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<ReviewChoice | null>(null);
  const leaves = useQuery({
    queryKey: ["leaves", status],
    queryFn: () => api.leaves.list(status),
  });
  const review = useMutation({
    mutationFn: ({
      id,
      status: nextStatus,
      reviewNote,
    }: {
      id: string;
      status: ReviewChoice;
      reviewNote: string;
    }) => api.leaves.review(id, { status: nextStatus, reviewNote }),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["leaves"] });
      void queryClient.invalidateQueries({ queryKey: ["people-salary"] });
      toast(
        `Leave ${variables.status === "approved" ? "approved" : "rejected"}.`,
      );
      setSelected(null);
      setChoice(null);
      setNote("");
    },
    onError: (error) =>
      toast(
        error instanceof Error ? error.message : "Review could not be saved.",
        "error",
      ),
  });

  const rows = leaves.data?.items ?? [];
  const sameDayPending = rows.filter(
    (item) => item.status === "pending" && item.leaveType === "same_day",
  ).length;
  const openReview = (item: LeaveRequest) => {
    setSelected(item);
    setNote(item.reviewNote ?? "");
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Leave requests"
        description="Approve planned and urgent leave before it changes attendance-based salary projections."
      />
      {sameDayPending > 0 ? (
        <div className="urgent-queue-banner" role="alert">
          <ShieldAlert size={20} />
          <div>
            <strong>
              {sameDayPending} same-day request{sameDayPending === 1 ? "" : "s"}{" "}
              need immediate review
            </strong>
            <span>
              These requests are not granted until an administrator records a
              decision.
            </span>
          </div>
        </div>
      ) : null}
      <div className="toolbar-line">
        <div className="segmented" role="tablist" aria-label="Leave status">
          {["pending", "approved", "rejected", "all"].map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={status === value}
              className={status === value ? "is-active" : ""}
              onClick={() => setStatus(value)}
            >
              {value[0]!.toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>
        <span className="toolbar-line__count">
          {leaves.data?.total ?? 0} requests
        </span>
      </div>

      <section className="panel table-panel">
        {leaves.isLoading ? (
          <LoadingState label="Loading leave requests" />
        ) : leaves.isError ? (
          <ErrorState
            error={leaves.error}
            onRetry={() => void leaves.refetch()}
          />
        ) : rows.length ? (
          <div className="leave-list">
            {rows.map((item) => (
              <article
                className={`leave-row${item.leaveType === "same_day" ? " leave-row--urgent" : ""}`}
                key={item.id}
              >
                <div className="leave-row__person">
                  <Avatar name={item.employeeName} />
                  <div>
                    <strong>{item.employeeName}</strong>
                    <span>{item.employeeEmail}</span>
                  </div>
                </div>
                <div className="leave-row__request">
                  <span
                    className={
                      item.leaveType === "same_day"
                        ? "leave-type leave-type--urgent"
                        : "leave-type"
                    }
                  >
                    {item.leaveType === "same_day" ? (
                      <ShieldAlert size={14} />
                    ) : (
                      <CalendarClock size={14} />
                    )}
                    {item.leaveType === "same_day" ? "Same-day" : "Planned"}
                  </span>
                  <strong>{item.leaveDate}</strong>
                  <small>
                    {item.duration === "half_day" ? "Half day" : "Full day"}
                  </small>
                </div>
                <div className="leave-row__impact">
                  <WalletCards size={16} />
                  <div>
                    <span>Salary impact</span>
                    <strong>
                      {item.duration === "half_day"
                        ? "50% daily pay"
                        : "100% daily pay"}
                    </strong>
                  </div>
                </div>
                <div className="leave-row__reason">
                  <MessageSquareText size={15} />
                  <p>{item.reason}</p>
                </div>
                <div className="leave-row__status">
                  <StatusBadge value={item.status} />
                  <button
                    className="button button--secondary button--sm"
                    onClick={() => openReview(item)}
                  >
                    {item.status === "pending" ? "Review" : "View"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title={`No ${status === "all" ? "" : `${status} `}leave requests`}
            description={
              status === "pending"
                ? "New employee leave requests will appear here for approval."
                : "No leave requests match this status."
            }
          />
        )}
      </section>

      <Modal
        open={Boolean(selected)}
        title={
          selected?.leaveType === "same_day"
            ? "Urgent same-day leave"
            : "Leave request"
        }
        description={
          selected
            ? `Submitted ${formatDateTime(selected.createdAt)}`
            : undefined
        }
        onClose={() => setSelected(null)}
        width="lg"
      >
        {selected ? (
          <div className="leave-detail">
            {selected.leaveType === "same_day" ? (
              <div className="leave-strict-warning" role="alert">
                <AlertTriangle size={20} />
                <div>
                  <strong>Strict review required</strong>
                  <span>
                    This employee has acknowledged that leave remains unapproved
                    until you decide. Add a review note for either outcome.
                  </span>
                </div>
              </div>
            ) : null}
            <div className="correction-detail__head">
              <div className="person-cell">
                <Avatar name={selected.employeeName} />
                <div>
                  <strong>{selected.employeeName}</strong>
                  <span>{selected.employeeEmail}</span>
                </div>
              </div>
              <StatusBadge value={selected.status} />
            </div>
            <div className="leave-facts">
              <div>
                <span>Date</span>
                <strong>{selected.leaveDate}</strong>
              </div>
              <div>
                <span>Notice type</span>
                <strong>
                  {selected.leaveType === "same_day"
                    ? "Same-day exception"
                    : "24-hour planned"}
                </strong>
              </div>
              <div>
                <span>Duration</span>
                <strong>
                  {selected.duration === "half_day" ? "Half day" : "Full day"}
                </strong>
              </div>
              <div>
                <span>Pay impact</span>
                <strong>
                  {selected.duration === "half_day"
                    ? "50% of daily rate"
                    : "100% of daily rate"}
                </strong>
              </div>
            </div>
            <div className="request-reason">
              <MessageSquareText size={18} />
              <div>
                <span>Employee reason</span>
                <p>{selected.reason}</p>
              </div>
            </div>
            {selected.status === "pending" ? (
              <label className="field">
                <span>
                  Review note{" "}
                  <small>
                    {selected.leaveType === "same_day"
                      ? "Required for same-day decisions"
                      : "Required when rejecting"}
                  </small>
                </span>
                <textarea
                  rows={3}
                  placeholder="Record the reason for this decision"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            ) : (
              <div className="review-record">
                <span>Review decision</span>
                <p>{selected.reviewNote || "No review note was added."}</p>
                <small>
                  {selected.reviewedByName} ·{" "}
                  {formatDateTime(selected.reviewedAt)}
                </small>
              </div>
            )}
            {selected.status === "pending" ? (
              <div className="modal__actions">
                <button
                  className="button button--secondary"
                  onClick={() => setChoice("rejected")}
                >
                  <X size={16} /> Reject
                </button>
                <button
                  className="button button--primary"
                  onClick={() => setChoice("approved")}
                >
                  <Check size={16} /> Approve leave
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(choice)}
        title={
          choice === "approved" ? "Approve this leave?" : "Reject this leave?"
        }
        description={
          choice === "approved"
            ? `Approval will apply a ${selected?.duration === "half_day" ? "50%" : "100%"} daily salary deduction and update the employee's projection.`
            : "The leave will not be granted and no leave deduction will be applied."
        }
        confirmLabel={
          choice === "approved" ? "Approve leave" : "Reject request"
        }
        tone={choice === "approved" ? "primary" : "danger"}
        busy={review.isPending}
        onClose={() => setChoice(null)}
        onConfirm={() => {
          if (!selected || !choice) return;
          if (
            (choice === "rejected" || selected.leaveType === "same_day") &&
            !note.trim()
          ) {
            toast("Add a review note before recording this decision.", "error");
            setChoice(null);
            return;
          }
          review.mutate({
            id: selected.id,
            status: choice,
            reviewNote: note.trim(),
          });
        }}
      />
    </div>
  );
}
