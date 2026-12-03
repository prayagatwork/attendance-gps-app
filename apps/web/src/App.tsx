import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { lazy, Suspense } from "react";
import { useAuth } from "./lib/auth";
import { Shell } from "./components/Shell";
import { LoginPage } from "./pages/LoginPage";

const OverviewPage = lazy(() =>
  import("./pages/OverviewPage").then((module) => ({
    default: module.OverviewPage,
  })),
);
const AttendancePage = lazy(() =>
  import("./pages/AttendancePage").then((module) => ({
    default: module.AttendancePage,
  })),
);
const CorrectionsPage = lazy(() =>
  import("./pages/CorrectionsPage").then((module) => ({
    default: module.CorrectionsPage,
  })),
);
const LeavesPage = lazy(() =>
  import("./pages/LeavesPage").then((module) => ({
    default: module.LeavesPage,
  })),
);
const LocationsPage = lazy(() =>
  import("./pages/LocationsPage").then((module) => ({
    default: module.LocationsPage,
  })),
);
const PeoplePage = lazy(() =>
  import("./pages/PeoplePage").then((module) => ({
    default: module.PeoplePage,
  })),
);
const ReportsPage = lazy(() =>
  import("./pages/ReportsPage").then((module) => ({
    default: module.ReportsPage,
  })),
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((module) => ({
    default: module.SettingsPage,
  })),
);
const AuditPage = lazy(() =>
  import("./pages/AuditPage").then((module) => ({ default: module.AuditPage })),
);

function RouteLoading() {
  return (
    <div className="state-block" role="status">
      <LoaderCircle className="spin" size={22} />
      <p>Loading view</p>
    </div>
  );
}

function ProtectedRoutes() {
  const { user, initializing } = useAuth();
  const location = useLocation();
  if (initializing)
    return (
      <div className="app-loading">
        <span className="brand__mark">
          <i />
          <i />
          <i />
        </span>
        <LoaderCircle className="spin" size={22} />
        <span>Loading Fieldmark</span>
      </div>
    );
  if (!user)
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return (
    <Shell>
      <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route path="/overview" element={<OverviewPage />} />
          <Route path="/attendance" element={<AttendancePage />} />
          <Route path="/corrections" element={<CorrectionsPage />} />
          <Route path="/leaves" element={<LeavesPage />} />
          <Route path="/locations" element={<LocationsPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/*" element={<ProtectedRoutes />} />
    </Routes>
  );
}
