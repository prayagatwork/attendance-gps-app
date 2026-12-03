import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  Gauge,
  MapPinned,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../lib/api";
import { formatDuration, formatTime } from "../lib/format";
import { FieldMap } from "../components/FieldMap";
import {
  Avatar,
  EmptyState,
  ErrorState,
  LoadingState,
  Metric,
  PageHeader,
  SectionHeader,
  StatusBadge,
} from "../components/UI";

function plural(count: number, label: string) {
  return `${count} ${label}${count === 1 ? "" : "s"}`;
}

export function OverviewPage() {
  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: api.dashboard,
    refetchInterval: 60_000,
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: api.locations.list,
  });

  if (dashboard.isLoading)
    return (
      <>
        <PageHeader
          title="Overview"
          description="Live workforce status and today's exceptions."
        />
        <LoadingState label="Loading today's operations" />
      </>
    );
  if (dashboard.isError || !dashboard.data)
    return (
      <>
        <PageHeader
          title="Overview"
          description="Live workforce status and today's exceptions."
        />
        <ErrorState
          error={dashboard.error}
          onRetry={() => void dashboard.refetch()}
        />
      </>
    );

  const data = dashboard.data;
  const presence = Object.fromEntries(
    data.locationPresence.map((item) => [item.locationId, item.count]),
  );
  const trend = data.dailyTrend.map((item) => ({
    ...item,
    label: new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(
      new Date(`${item.date}T12:00:00`),
    ),
  }));

  return (
    <div className="page-stack">
      <PageHeader
        title="Good morning"
        description="Here is the workforce picture for today. Live presence refreshes every minute."
        actions={
          <button
            className="button button--secondary"
            onClick={() => void dashboard.refetch()}
            disabled={dashboard.isFetching}
          >
            <RefreshCw
              className={dashboard.isFetching ? "spin" : ""}
              size={16}
            />{" "}
            Refresh
          </button>
        }
      />

      <section className="metrics-grid" aria-label="Today's summary">
        <Metric
          label="On site now"
          value={data.onSiteNow}
          detail={`${data.expectedToday} expected today`}
          icon={Users}
          tone="good"
        />
        <Metric
          label="Attendance"
          value={`${Math.round(data.attendancePercent)}%`}
          detail="Across scheduled employees"
          icon={UserCheck}
        />
        <Metric
          label="Avg. efficiency"
          value={`${Math.round(data.averageEfficiencyPercent)}%`}
          detail="Inside shift and geofence"
          icon={Gauge}
        />
        <Metric
          label="Needs attention"
          value={
            data.pendingCorrections +
            data.notTrackable +
            data.autoClosedNeedsReview
          }
          detail={`${plural(data.pendingCorrections, "correction")}, ${plural(data.notTrackable, "device")}, ${plural(data.autoClosedNeedsReview, "session")} to review`}
          icon={ShieldAlert}
          tone="warn"
        />
      </section>

      <section className="overview-grid">
        <div className="panel panel--map">
          <SectionHeader
            title="Live footprint"
            description="Current verified presence by active location."
            action={
              <Link className="text-link" to="/locations">
                Manage locations <ArrowRight size={15} />
              </Link>
            }
          />
          {locations.isLoading ? (
            <LoadingState label="Loading map" />
          ) : locations.isError ? (
            <ErrorState
              error={locations.error}
              onRetry={() => void locations.refetch()}
            />
          ) : locations.data?.length ? (
            <div className="overview-map-wrap">
              <FieldMap locations={locations.data} presence={presence} />
              <div className="map-legend">
                {data.locationPresence.map((item) => (
                  <div key={item.locationId}>
                    <i />
                    <span>{item.locationName}</span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState
              title="No active locations"
              description="Create a geofence to start seeing live presence."
            />
          )}
        </div>

        <div className="panel panel--trend">
          <SectionHeader
            title="Seven-day trend"
            description="Attendance and efficient time against schedule."
          />
          <div className="chart-legend">
            <span>
              <i className="legend-green" /> Attendance
            </span>
            <span>
              <i className="legend-blue" /> Efficiency
            </span>
          </div>
          <div
            className="trend-chart"
            aria-label="Attendance and efficiency trend chart"
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trend}
                margin={{ top: 12, right: 8, left: -24, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="#e5e9e7" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#68736f", fontSize: 12 }}
                />
                <YAxis
                  domain={[60, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#68736f", fontSize: 12 }}
                  tickFormatter={(value) => `${value}%`}
                />
                <Tooltip
                  formatter={(value) => `${Number(value)}%`}
                  contentStyle={{
                    border: "1px solid #dfe4e1",
                    borderRadius: 6,
                    boxShadow: "0 8px 24px rgba(20, 40, 34, .12)",
                    fontSize: 12,
                  }}
                />
                <Line
                  name="Attendance"
                  type="monotone"
                  dataKey="attendancePercent"
                  stroke="#13785b"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#13785b" }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  name="Efficiency"
                  type="monotone"
                  dataKey="efficiencyPercent"
                  stroke="#356dad"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#356dad" }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="trend-summary">
            <div>
              <span>Best attendance</span>
              <strong>
                {Math.max(...trend.map((item) => item.attendancePercent))}%
              </strong>
            </div>
            <div>
              <span>7-day efficiency</span>
              <strong>
                {Math.round(
                  trend.reduce((sum, item) => sum + item.efficiencyPercent, 0) /
                    Math.max(1, trend.length),
                )}
                %
              </strong>
            </div>
          </div>
        </div>
      </section>

      <section className="overview-bottom">
        <div className="panel">
          <SectionHeader
            title="Currently checked in"
            description={`${data.live.length} recent live sessions`}
            action={
              <Link className="text-link" to="/attendance">
                View attendance <ArrowRight size={15} />
              </Link>
            }
          />
          {data.live.length ? (
            <div className="table-wrap">
              <table className="data-table data-table--compact">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Location</th>
                    <th>Since</th>
                    <th>Elapsed</th>
                    <th>Tracking</th>
                  </tr>
                </thead>
                <tbody>
                  {data.live.map((row) => (
                    <tr key={row.sessionId}>
                      <td>
                        <div className="person-cell">
                          <Avatar name={row.employeeName} size="sm" />
                          <div>
                            <strong>{row.employeeName}</strong>
                            <span>{row.employeeEmail}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="location-cell">
                          <MapPinned size={15} />
                          <span>{row.locationName}</span>
                        </div>
                      </td>
                      <td>{formatTime(row.since)}</td>
                      <td className="tabular">
                        <Clock3 size={14} />{" "}
                        {formatDuration(row.elapsedSeconds)}
                      </td>
                      <td>
                        <StatusBadge value={row.trackability} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Nobody is checked in"
              description="Live sessions will appear here after a verified geofence entry."
            />
          )}
        </div>

        <div className="panel exceptions-panel">
          <SectionHeader
            title="Exceptions"
            description="Items that may affect today's records."
            action={
              <Link className="text-link" to="/corrections">
                Review <ArrowRight size={15} />
              </Link>
            }
          />
          {data.exceptions.length ? (
            <div className="exception-list">
              {data.exceptions.map((item) => (
                <div
                  className={`exception exception--${item.kind}`}
                  key={item.id}
                >
                  <span className="exception__icon">
                    <AlertTriangle size={16} />
                  </span>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                  </div>
                  <time>{formatTime(item.createdAt)}</time>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No exceptions"
              description="There are no attendance exceptions requiring action."
            />
          )}
        </div>
      </section>
    </div>
  );
}
