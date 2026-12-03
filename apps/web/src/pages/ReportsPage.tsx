import { useQuery } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Gauge,
  Timer,
  Users,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../lib/api";
import { formatDuration, todayInput } from "../lib/format";
import { useToast } from "../components/Toast";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Metric,
  PageHeader,
  SectionHeader,
} from "../components/UI";

export function ReportsPage() {
  const toast = useToast();
  const [filters, setFilters] = useState({
    from: todayInput(1 - new Date().getDate()),
    to: todayInput(),
    employeeId: "",
    locationId: "",
    status: "",
  });
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);
  const attendance = useQuery({
    queryKey: ["attendance", "reports", filters],
    queryFn: () => api.attendance.list({ ...filters, pageSize: "100" }),
  });
  const reportSummary = useQuery({
    queryKey: ["report-summary", filters],
    queryFn: () => api.reports.summary(filters),
  });
  const people = useQuery({ queryKey: ["people"], queryFn: api.people.list });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: api.locations.list,
  });

  const sampledSummary = useMemo(() => {
    const items = attendance.data?.items ?? [];
    const totalDuration = items.reduce(
      (sum, item) =>
        sum +
        (item.outTime
          ? Math.max(
              0,
              (new Date(item.outTime).getTime() -
                new Date(item.inTime).getTime()) /
                1000,
            )
          : item.efficientSeconds + item.excludedSeconds),
      0,
    );
    const efficient = items.reduce(
      (sum, item) => sum + item.efficientSeconds,
      0,
    );
    return {
      sessions: attendance.data?.total ?? 0,
      employees: new Set(items.map((item) => item.userId)).size,
      duration: totalDuration,
      efficient,
      efficiency: items.length
        ? Math.round(
            items.reduce((sum, item) => sum + item.efficiencyPercent, 0) /
              items.length,
          )
        : 0,
    };
  }, [attendance.data]);

  const locationChart = useMemo(() => {
    const groups = new Map<
      string,
      { name: string; sessions: number; efficiency: number }
    >();
    for (const item of attendance.data?.items ?? []) {
      const current = groups.get(item.locationId) ?? {
        name: item.locationName,
        sessions: 0,
        efficiency: 0,
      };
      current.sessions += 1;
      current.efficiency += item.efficiencyPercent;
      groups.set(item.locationId, current);
    }
    return [...groups.values()].map((group) => ({
      name: group.name.replace(" Site", "").replace(" Warehouse", ""),
      sessions: group.sessions,
      efficiency: Math.round(group.efficiency / group.sessions),
    }));
  }, [attendance.data]);

  async function download(format: "csv" | "pdf") {
    setExporting(format);
    try {
      const blob = await api.reports.export(format, filters);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `fieldmark-report-${filters.from}-${filters.to}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast(`${format.toUpperCase()} report downloaded.`);
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Report export failed.",
        "error",
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Reports"
        description="Review monthly attendance and export salary-ready working day, leave, holiday and pay totals."
        actions={
          <div className="button-group">
            <button
              className="button button--secondary"
              onClick={() => download("csv")}
              disabled={Boolean(exporting)}
            >
              <FileSpreadsheet size={16} />{" "}
              {exporting === "csv" ? "Preparing..." : "Export CSV"}
            </button>
            <button
              className="button button--primary"
              onClick={() => download("pdf")}
              disabled={Boolean(exporting)}
            >
              <FileText size={16} />{" "}
              {exporting === "pdf" ? "Preparing..." : "Export PDF"}
            </button>
          </div>
        }
      />
      <section className="report-filter-band">
        <div>
          <label className="compact-field">
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              max={filters.to}
              onChange={(event) =>
                setFilters({ ...filters, from: event.target.value })
              }
            />
          </label>
          <label className="compact-field">
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              min={filters.from}
              onChange={(event) =>
                setFilters({ ...filters, to: event.target.value })
              }
            />
          </label>
        </div>
        <label className="compact-field">
          <span>Employee</span>
          <select
            value={filters.employeeId}
            onChange={(event) =>
              setFilters({ ...filters, employeeId: event.target.value })
            }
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
            onChange={(event) =>
              setFilters({ ...filters, locationId: event.target.value })
            }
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
            onChange={(event) =>
              setFilters({ ...filters, status: event.target.value })
            }
          >
            <option value="">All statuses</option>
            <option value="closed">Closed</option>
            <option value="auto_closed">Auto-closed</option>
            <option value="corrected">Corrected</option>
            <option value="disputed">Disputed</option>
          </select>
        </label>
      </section>

      {attendance.isLoading ? (
        <LoadingState label="Calculating report" />
      ) : attendance.isError ? (
        <ErrorState
          error={attendance.error}
          onRetry={() => void attendance.refetch()}
        />
      ) : (
        <>
          <section className="metrics-grid metrics-grid--five">
            <Metric
              label="Sessions"
              value={
                reportSummary.data?.totalSessions ?? sampledSummary.sessions
              }
              detail="In selected period"
              icon={Workflow}
            />
            <Metric
              label="Employees"
              value={
                reportSummary.data?.totalEmployees ?? sampledSummary.employees
              }
              detail="With attendance"
              icon={Users}
            />
            <Metric
              label="Time on site"
              value={formatDuration(
                reportSummary.data?.totalDurationSeconds ??
                  sampledSummary.duration,
              )}
              detail="Inside geofences"
              icon={Timer}
            />
            <Metric
              label="Efficient time"
              value={formatDuration(
                reportSummary.data?.totalEfficientSeconds ??
                  sampledSummary.efficient,
              )}
              detail="After exclusions"
              icon={Download}
              tone="good"
            />
            <Metric
              label="Avg. efficiency"
              value={`${Math.round(reportSummary.data?.averageEfficiencyPercent ?? sampledSummary.efficiency)}%`}
              detail="Against scheduled time"
              icon={Gauge}
            />
          </section>
          <section className="report-grid">
            <div className="panel report-chart-panel">
              <SectionHeader
                title="Location comparison"
                description="Recent session volume and efficiency; report totals above include every matching record."
              />
              {locationChart.length ? (
                <div className="report-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={locationChart}
                      margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="#e5e9e7" />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#68736f", fontSize: 11 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#68736f", fontSize: 11 }}
                      />
                      <Tooltip
                        contentStyle={{
                          border: "1px solid #dfe4e1",
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="efficiency"
                        name="Efficiency %"
                        fill="#13785b"
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="sessions"
                        name="Sessions"
                        fill="#82a99b"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  title="No report data"
                  description="No sessions were recorded in the selected period."
                />
              )}
            </div>
            <div className="panel report-method">
              <SectionHeader
                title="Calculation method"
                description="The policy used for every efficiency value in this report."
              />
              <div className="formula-large">
                <span>Efficient time</span>
                <p>Time inside an approved geofence during the shift</p>
                <b>− unpaid breaks</b>
                <b>− excluded or disputed segments</b>
              </div>
              <div className="formula-percent">
                <span>Efficiency %</span>
                <strong>Efficient time ÷ scheduled shift × 100</strong>
              </div>
              <p className="compliance-note">
                PDF and CSV exports include assigned income, working days, off
                days, public holidays, approved leave deductions and final pay,
                followed by auditable attendance detail.
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
