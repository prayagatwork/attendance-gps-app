import { useQuery } from "@tanstack/react-query";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  FileClock,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import { formatDateTime, humanize } from "../lib/format";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Pagination,
} from "../components/UI";

export function AuditPage() {
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const audit = useQuery({
    queryKey: ["audit", action, page],
    queryFn: () => api.audit({ action, page: String(page), pageSize: "50" }),
  });
  const rows = audit.data?.items ?? [];
  return (
    <div className="page-stack">
      <PageHeader
        title="Audit log"
        description="A tamper-evident history of attendance, access and configuration changes."
      />
      <section className="filter-band filter-band--audit">
        <label className="compact-field">
          <span>Action</span>
          <select
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All actions</option>
            <option value="correction">Corrections</option>
            <option value="location">Locations</option>
            <option value="employee">Employees</option>
            <option value="session">Sessions</option>
          </select>
        </label>
        <span className="audit-retention">
          <FileClock size={15} /> Records are retained for compliance
        </span>
      </section>
      <section className="panel table-panel">
        {audit.isLoading ? (
          <LoadingState label="Loading audit events" />
        ) : audit.isError ? (
          <ErrorState
            error={audit.error}
            onRetry={() => void audit.refetch()}
          />
        ) : rows.length ? (
          <>
            <div className="audit-list">
              <div className="audit-list__head">
                <span>Time</span>
                <span>Actor</span>
                <span>Action</span>
                <span>Target</span>
                <span />
              </div>
              {rows.map((item) => (
                <div
                  className={`audit-row${expanded === item.id ? " is-expanded" : ""}`}
                  key={item.id}
                >
                  <button
                    className="audit-row__main"
                    onClick={() =>
                      setExpanded(expanded === item.id ? null : item.id)
                    }
                    aria-expanded={expanded === item.id}
                  >
                    <time>
                      {formatDateTime(item.createdAt, { year: "numeric" })}
                    </time>
                    <span className="audit-actor">
                      {item.actorId ? (
                        <UserRound size={15} />
                      ) : (
                        <Bot size={15} />
                      )}
                      <strong>{item.actorName}</strong>
                    </span>
                    <span className="audit-action">
                      {humanize(item.action.replace(".", " "))}
                    </span>
                    <span>
                      <strong>{item.targetType}</strong>
                      <small>{item.targetId}</small>
                    </span>
                    {expanded === item.id ? (
                      <ChevronDown size={17} />
                    ) : (
                      <ChevronRight size={17} />
                    )}
                  </button>
                  {expanded === item.id ? (
                    <div className="audit-row__metadata">
                      <span>Recorded metadata</span>
                      <pre>{JSON.stringify(item.metadata, null, 2)}</pre>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <Pagination
              page={page}
              total={audit.data?.total ?? rows.length}
              pageSize={audit.data?.pageSize ?? 50}
              onChange={setPage}
            />
          </>
        ) : (
          <EmptyState
            title="No audit events found"
            description="Adjust the filters to view recorded changes."
          />
        )}
      </section>
    </div>
  );
}
