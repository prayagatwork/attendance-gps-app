import {
  Activity,
  Building2,
  CalendarCheck2,
  CalendarOff,
  ChevronDown,
  ClipboardCheck,
  FileBarChart,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Avatar } from "./UI";

const navigation = [
  { to: "/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/attendance", label: "Attendance", icon: CalendarCheck2 },
  { to: "/corrections", label: "Corrections", icon: ClipboardCheck },
  { to: "/leaves", label: "Leave requests", icon: CalendarOff },
  { to: "/locations", label: "Locations", icon: Building2 },
  { to: "/people", label: "People", icon: Users },
  { to: "/reports", label: "Reports", icon: FileBarChart },
];

const systemNavigation = [
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/audit", label: "Audit log", icon: History },
];

function Brand() {
  return (
    <div className="brand">
      <span className="brand__mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>Fieldmark</span>
    </div>
  );
}

function NavItems() {
  return (
    <>
      <div className="side-nav__group">
        <span className="side-nav__label">Operations</span>
        {navigation.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `side-nav__link${isActive ? " is-active" : ""}`
            }
          >
            <Icon size={18} /> <span>{label}</span>
          </NavLink>
        ))}
      </div>
      <div className="side-nav__group side-nav__group--system">
        <span className="side-nav__label">System</span>
        {systemNavigation.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `side-nav__link${isActive ? " is-active" : ""}`
            }
          >
            <Icon size={18} /> <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const location = useLocation();
  const { user, logout } = useAuth();
  useEffect(() => setMobileOpen(false), [location.pathname]);
  const current = [...navigation, ...systemNavigation].find((item) =>
    location.pathname.startsWith(item.to),
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav className="side-nav" aria-label="Primary navigation">
          <NavItems />
        </nav>
        <div className="sidebar__health">
          <Activity size={15} />
          <span>All systems operational</span>
        </div>
      </aside>

      {mobileOpen ? (
        <button
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      {mobileOpen ? (
        <aside className="mobile-drawer is-open">
          <div className="mobile-drawer__head">
            <Brand />
            <button
              className="icon-button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
            >
              <X size={20} />
            </button>
          </div>
          <nav className="side-nav" aria-label="Mobile navigation">
            <NavItems />
          </nav>
        </aside>
      ) : null}

      <div className="app-shell__main">
        <header className="topbar">
          <div className="topbar__title">
            <button
              className="icon-button topbar__menu"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <span>{current?.label ?? "Fieldmark"}</span>
          </div>
          <div className="topbar__right">
            <span className="live-chip">
              <i /> Live
            </span>
            <div className="profile-menu">
              <button
                className="profile-trigger"
                onClick={() => setProfileOpen((value) => !value)}
                aria-expanded={profileOpen}
              >
                <Avatar name={user?.name ?? "Admin"} size="sm" />
                <span>
                  <strong>{user?.name ?? "Admin"}</strong>
                  <small>Administrator</small>
                </span>
                <ChevronDown size={15} />
              </button>
              {profileOpen ? (
                <div className="profile-popover">
                  <p>{user?.email}</p>
                  <button onClick={logout}>
                    <LogOut size={16} /> Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
