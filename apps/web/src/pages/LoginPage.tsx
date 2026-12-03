import {
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  MapPinCheck,
  ShieldCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(api.isDemo ? "admin@fieldmark.demo" : "");
  const [password, setPassword] = useState(api.isDemo ? "demo1234" : "");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to="/overview" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(email, password, remember);
      const destination =
        (location.state as { from?: string } | null)?.from ?? "/overview";
      navigate(destination, { replace: true });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Sign in failed. Check your credentials and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel" aria-labelledby="login-title">
        <div className="brand brand--login">
          <span className="brand__mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>Fieldmark</span>
        </div>
        <div className="login-panel__body">
          <div className="login-heading">
            <span>Admin console</span>
            <h1 id="login-title">Sign in to operations</h1>
            <p>Manage attendance, locations and workforce exceptions.</p>
          </div>
          <form onSubmit={submit} className="login-form">
            {error ? (
              <div className="form-error" role="alert">
                {error}
              </div>
            ) : null}
            <label className="field">
              <span>Work email</span>
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
              />
            </label>
            <label className="field">
              <span>Password</span>
              <div className="input-with-action">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <span>Keep me signed in</span>
            </label>
            <button
              className="button button--primary button--lg login-submit"
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle className="spin" size={18} />
              ) : (
                <LockKeyhole size={18} />
              )}
              Sign in
              {!busy ? <ArrowRight size={18} /> : null}
            </button>
          </form>
          {api.isDemo ? (
            <p className="demo-note">
              Demo workspace is enabled. The credentials are prefilled.
            </p>
          ) : null}
        </div>
        <footer className="login-footer">
          <ShieldCheck size={15} /> Protected workforce data
        </footer>
      </section>
      <aside className="login-context" aria-label="Fieldmark platform summary">
        <div className="login-context__top">
          <span>Live operations</span>
          <i>Connected</i>
        </div>
        <div className="login-context__center">
          <MapPinCheck size={32} />
          <p>
            24 people are on site.
            <br />3 records need review.
          </p>
        </div>
        <div className="login-context__rows">
          <div>
            <span>Site status</span>
            <strong>3 active</strong>
          </div>
          <div>
            <span>Device alerts</span>
            <strong>2 unresolved</strong>
          </div>
          <div>
            <span>Last sync</span>
            <strong>Just now</strong>
          </div>
        </div>
      </aside>
    </main>
  );
}
