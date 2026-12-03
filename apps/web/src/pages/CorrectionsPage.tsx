import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock3, MapPin, MessageSquareText, X } from "lucide-react";
import { useState } from "react";
import type { CorrectionRequest } from "@fieldmark/shared";
import { api } from "../lib/api";
import { formatDateTime, formatTime } from "../lib/format";
import { useToast } from "../components/Toast";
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

type ReviewChoice = "approved" | "rejected";

export function CorrectionsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [selected, setSelected] = useState<CorrectionRequest | null>(null);
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<ReviewChoice | null>(null);
  const corrections = useQuery({
    queryKey: ["corrections", status],
    queryFn: () => api.corrections.list(status),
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
    }) => api.corrections.review(id, { status: nextStatus, reviewNote }),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["corrections"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      toast(
        `Correction ${variables.status === "approved" ? "approved" : "rejected"}.`,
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

  const rows = corrections.data?.items ?? [];
  const openReview = (item: CorrectionRequest) => {
    setSelected(item);
    setNote(item.reviewNote ?? "");
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Corrections"
        description="Review manual attendance changes before they affect reports."
      />
      <div className="toolbar-line">
        <div
          className="segmented"
          role="tablist"
          aria-label="Correction status"
        >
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
          {corrections.data?.total ?? 0} requests
        </span>
      </div>

      <section className="panel table-panel">
        {corrections.isLoading ? (
          <LoadingState label="Loading correction requests" />
        ) : corrections.isError ? (
          <ErrorState
            error={corrections.error}
            onRetry={() => void corrections.refetch()}
          />
        ) : rows.length ? (
          <div className="correction-list">
            {rows.map((item) => (
              <article className="correction-row" key={item.id}>
                <div className="correction-row__person">
                  <Avatar name={item.employeeName} />
                  <div>
                    <strong>{item.employeeName}</strong>
                    <span>{item.locationName}</span>
                  </div>
                </div>
                <div className="correction-row__times">
                  <div>
                    <span>Requested in</span>
                    <strong>{formatDateTime(item.requestedInTime)}</strong>
                  </div>
                  <span className="time-arrow">→</span>
                  <div>
                    <span>Requested out</span>
                    <strong>{formatDateTime(item.requestedOutTime)}</strong>
                  </div>
                </div>
                <div className="correction-row__reason">
                  <MessageSquareText size={15} />
                  <p>{item.reason}</p>
                </div>
                <div className="correction-row__status">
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
            title={`No ${status === "all" ? "" : `${status} `}requests`}
            description={
              status === "pending"
                ? "New employee requests will appear here for review."
                : "No correction requests match this status."
            }
          />
        )}
      </section>

      <Modal
        open={Boolean(selected)}
        title="Correction request"
        description={
          selected
            ? `Submitted ${formatDateTime(selected.createdAt)}`
            : undefined
        }
        onClose={() => setSelected(null)}
        width="lg"
      >
        {selected ? (
          <div className="correction-detail">
            <div className="correction-detail__head">
              <div className="person-cell">
                <Avatar name={selected.employeeName} />
                <div>
                  <strong>{selected.employeeName}</strong>
                  <span>{selected.locationName}</span>
                </div>
              </div>
              <StatusBadge value={selected.status} />
            </div>
            <div className="request-reason">
              <MessageSquareText size={18} />
              <div>
                <span>Employee reason</span>
                <p>{selected.reason}</p>
              </div>
            </div>
            <div className="comparison-grid">
              <div>
                <h3>Original record</h3>
                <p>
                  <Clock3 size={15} /> In{" "}
                  <strong>{formatTime(selected.originalInTime)}</strong>
                </p>
                <p>
                  <Clock3 size={15} /> Out{" "}
                  <strong>{formatTime(selected.originalOutTime)}</strong>
                </p>
              </div>
              <div className="comparison-grid__requested">
                <h3>Requested record</h3>
                <p>
                  <Clock3 size={15} /> In{" "}
                  <strong>{formatDateTime(selected.requestedInTime)}</strong>
                </p>
                <p>
                  <Clock3 size={15} /> Out{" "}
                  <strong>{formatDateTime(selected.requestedOutTime)}</strong>
                </p>
                <p>
                  <MapPin size={15} /> {selected.locationName}
                </p>
              </div>
            </div>
            {selected.status === "pending" ? (
              <label className="field">
                <span>
                  Review note <small>Required when rejecting</small>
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
                  <Check size={16} /> Approve correction
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(choice)}
        title={
          choice === "approved"
            ? "Approve this correction?"
            : "Reject this correction?"
        }
        description={
          choice === "approved"
            ? "The requested times will replace the attendance record and the change will be written to the audit log."
            : "The attendance record will remain unchanged. Your review decision will be written to the audit log."
        }
        confirmLabel={
          choice === "approved" ? "Approve correction" : "Reject request"
        }
        tone={choice === "approved" ? "primary" : "danger"}
        busy={review.isPending}
        onClose={() => setChoice(null)}
        onConfirm={() => {
          if (!selected || !choice) return;
          if (choice === "rejected" && !note.trim()) {
            toast("Add a review note before rejecting this request.", "error");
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
