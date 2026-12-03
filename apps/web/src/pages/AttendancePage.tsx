import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  Download,
  Gauge,
  MapPin,
  Timer,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import type { AttendanceSession } from "@fieldmark/shared";
import { api } from "../lib/api";
import {
  formatDate,
  formatDuration,
  formatTime,
  todayInput,
} from "../lib/format";
import { useToast } from "../components/Toast";
import {
  Avatar,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  Pagination,
  ProgressBar,
  SearchInput,
  StatusBadge,
} from "../components/UI";

export function AttendancePage() {
  const toast = useToast();
  const [filters, setFilters] = useState({
    from: todayInput(-7),
    to: todayInput(),
    employeeId: "",
    locationId: "",
    status: "",
  });
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AttendanceSession | null>(null);
  const [exporting, setExporting] = useState(false);
  const attendance = useQuery({
    queryKey: ["attendance", filters, search, page],
    queryFn: () =>
      api.attendance.list({
        ...filters,
        search,
        page: String(page),
        pageSize: "50",
      }),
  });
  const people = useQuery({ queryKey: ["people"], queryFn: api.people.list });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: api.locations.list,
  });
  const rows = attendance.data?.items ?? [];
  const updateFilter = (key: keyof typeof filters, value: string) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const blob = await api.reports.export("csv", { ...filters, search });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `fieldmark-attendance-${filters.from}-${filters.to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast("Attendance export downloaded.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Export failed.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Attendance"
        description="Review each geofence session and the efficient time it contributed."
        actions={
          <button
            className="button button--secondary"
            onClick={exportCsv}
            disabled={exporting}
          >
            <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
          </button>
        }
      />
      <section className="filter-band" aria-label="Attendance filters">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search employee or email"
        />
        <label className="compact-field">
          <span>From</span>
          <input
            type="date"
            value={filters.from}
            max={filters.to}
            onChange={(event) => updateFilter("from", event.target.value)}
          />
        </label>
        <label className="compact-field">
          <span>To</span>
          <input
            type="date"
            value={filters.to}
            min={filters.from}
            onChange={(event) => updateFilter("to", event.target.value)}
          />
        </label>
        <label className="compact-field">
          <span>Employee</span>
          <select
            value={filters.employeeId}
            onChange={(event) => updateFilter("employeeId", event.target.value)}
          >
            <option value="">All employees</option>
            {people.data?.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="compact-field">
          <span>Location</span>
          <select
            value={filters.locationId}
            onChange={(event) => updateFilter("locationId", event.target.value)}
          >
            <option value="">All locations</option>
            {locations.data?.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
        <label className="compact-field">
          <span>Status</span>
          <select
            value={filters.status}
            onChange={(event) => updateFilter("status", event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="auto_closed">Auto-closed</option>
            <option value="corrected">Corrected</option>
            <option value="disputed">Disputed</option>
          </select>
        </label>
      </section>

      <section className="panel table-panel">
        {attendance.isLoading ? (
          <LoadingState label="Loading attendance records" />
        ) : attendance.isError ? (
          <ErrorState
            error={attendance.error}
            onRetry={() => void attendance.refetch()}
          />
        ) : rows.length ? (
          <>
            <div className="table-wrap">
              <table className="data-table attendance-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Date</th>
                    <th>Location</th>
                    <th>In</th>
                    <th>Out</th>
                    <th>Duration</th>
                    <th>Efficiency</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const totalSeconds = row.outTime
                      ? Math.max(
                          0,
                          (new Date(row.outTime).getTime() -
                            new Date(row.inTime).getTime()) /
                            1000,
                        )
                      : row.efficientSeconds + row.excludedSeconds;
                    return (
                      <tr
                        key={row.id}
                        className="clickable-row"
                        onClick={() => setSelected(row)}
                        tabIndex={0}
                        onKeyDown={(event) =>
                          event.key === "Enter" && setSelected(row)
                        }
                      >
                        <td>
                          <div className="person-cell">
                            <Avatar name={row.employeeName} size="sm" />
                            <div>
                              <strong>{row.employeeName}</strong>
                              <span>{row.employeeEmail}</span>
                            </div>
                          </div>
                        </td>
                        <td className="nowrap">{formatDate(row.inTime)}</td>
                        <td>
                          <div className="location-cell">
                            <MapPin size={14} />
                            <span>{row.locationName}</span>
                          </div>
                        </td>
                        <td className="tabular">{formatTime(row.inTime)}</td>
                        <td className="tabular">{formatTime(row.outTime)}</td>
                        <td className="tabular">
                          {formatDuration(totalSeconds)}
                        </td>
                        <td>
                          <div className="efficiency-cell">
                            <span>{Math.round(row.efficiencyPercent)}%</span>
                            <ProgressBar
                              value={row.efficiencyPercent}
                              tone={
                                row.efficiencyPercent >= 85
                                  ? "green"
                                  : row.efficiencyPercent >= 70
                                    ? "amber"
                                    : "red"
                              }
                            />
                          </div>
                        </td>
                        <td>
                          <StatusBadge value={row.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              total={attendance.data?.total ?? rows.length}
              pageSize={attendance.data?.pageSize ?? 50}
              onChange={setPage}
            />
          </>
        ) : (
          <EmptyState
            title="No sessions found"
            description="Adjust the date range or filters to view attendance records."
          />
        )}
      </section>

      <Modal
        open={Boolean(selected)}
        title="Attendance session"
        description={
          selected
            ? `${selected.employeeName} · ${formatDate(selected.inTime)}`
            : undefined
        }
        onClose={() => setSelected(null)}
        width="lg"
      >
        {selected ? <SessionDetail session={selected} /> : null}
      </Modal>
    </div>
  );
}

function SessionDetail({ session }: { session: AttendanceSession }) {
  const duration = session.outTime
    ? Math.max(
        0,
        (new Date(session.outTime).getTime() -
          new Date(session.inTime).getTime()) /
          1000,
      )
    : session.efficientSeconds + session.excludedSeconds;
  return (
    <div className="session-detail">
      <div className="detail-summary">
        <div>
          <UserRound size={17} />
          <span>Employee</span>
          <strong>{session.employeeName}</strong>
        </div>
        <div>
          <MapPin size={17} />
          <span>Location</span>
          <strong>{session.locationName}</strong>
        </div>
        <div>
          <Timer size={17} />
          <span>Total duration</span>
          <strong>{formatDuration(duration)}</strong>
        </div>
        <div>
          <Gauge size={17} />
          <span>Efficiency</span>
          <strong>{Math.round(session.efficiencyPercent)}%</strong>
        </div>
      </div>
      <div className="session-detail__columns">
        <section>
          <h3>Session timeline</h3>
          <div className="timeline">
            <div>
              <i className="timeline__dot timeline__dot--in" />
              <span>Entered geofence</span>
              <strong>{formatTime(session.inTime)}</strong>
              <small>
                {session.source === "auto"
                  ? "Verified automatically"
                  : "Recorded by admin"}
              </small>
            </div>
            <div>
              <i className="timeline__line" />
              <span>Inside approved location</span>
              <strong>{formatDuration(duration)}</strong>
              <small>{session.locationName}</small>
            </div>
            <div>
              <i className="timeline__dot timeline__dot--out" />
              <span>
                {session.outTime ? "Exited geofence" : "Session still open"}
              </span>
              <strong>{formatTime(session.outTime)}</strong>
              <small>
                {session.closeReason
                  ? `Close reason: ${session.closeReason.replaceAll("_", " ")}`
                  : "Awaiting exit event"}
              </small>
            </div>
          </div>
        </section>
        <section>
          <h3>Efficiency calculation</h3>
          <div className="formula-box">
            <div>
              <span>Time inside geofence</span>
              <strong>{formatDuration(duration)}</strong>
            </div>
            <div>
              <span>Excluded and unpaid time</span>
              <strong>− {formatDuration(session.excludedSeconds)}</strong>
            </div>
            <div className="formula-box__result">
              <span>Efficient work time</span>
              <strong>{formatDuration(session.efficientSeconds)}</strong>
            </div>
            <p>
              {formatDuration(session.efficientSeconds)} ÷{" "}
              {formatDuration(session.scheduledShiftSeconds)} scheduled ={" "}
              <b>{Math.round(session.efficiencyPercent)}%</b>
            </p>
          </div>
          <dl className="detail-list">
            <div>
              <dt>Status</dt>
              <dd>
                <StatusBadge value={session.status} />
              </dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{session.source.replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt>Timezone</dt>
              <dd>{session.timezone}</dd>
            </div>
            <div>
              <dt>Review</dt>
              <dd>{session.needsReview ? "Required" : "Not required"}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
