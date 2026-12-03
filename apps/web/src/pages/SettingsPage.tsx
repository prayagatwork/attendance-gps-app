import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calculator,
  CalendarPlus,
  Clock3,
  MapPinned,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { AttendancePolicy, NotificationSchedule } from "@fieldmark/shared";
import { api } from "../lib/api";
import { useToast } from "../components/Toast";
import {
  ErrorState,
  LoadingState,
  PageHeader,
  SectionHeader,
} from "../components/UI";

const weekdays = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

export function SettingsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });
  const notificationSchedules = useQuery({
    queryKey: ["notification-schedules"],
    queryFn: api.notificationSchedules.list,
  });
  const [form, setForm] = useState<AttendancePolicy | null>(null);
  const [reminderForms, setReminderForms] = useState<NotificationSchedule[]>(
    [],
  );
  const [newReminder, setNewReminder] = useState({
    time: "09:00",
    message: "",
  });
  const [holidayInput, setHolidayInput] = useState("");
  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);
  useEffect(() => {
    if (notificationSchedules.data)
      setReminderForms(notificationSchedules.data);
  }, [notificationSchedules.data]);
  const save = useMutation({
    mutationFn: (input: AttendancePolicy) => api.settings.update(input),
    onSuccess: (result) => {
      setForm(result);
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      toast("Attendance policy saved.");
    },
    onError: (error) =>
      toast(
        error instanceof Error ? error.message : "Settings could not be saved.",
        "error",
      ),
  });
  const createReminder = useMutation({
    mutationFn: api.notificationSchedules.create,
    onSuccess: (result) => {
      setReminderForms((current) => [...current, result]);
      setNewReminder({ time: "09:00", message: "" });
      void queryClient.invalidateQueries({
        queryKey: ["notification-schedules"],
      });
      toast("Shared reminder created.");
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Reminder could not be created.",
        "error",
      ),
  });
  const updateReminder = useMutation({
    mutationFn: (schedule: NotificationSchedule) =>
      api.notificationSchedules.update(schedule.id, {
        time: schedule.time,
        message: schedule.message,
        isActive: schedule.isActive,
      }),
    onSuccess: (result) => {
      setReminderForms((current) =>
        current.map((item) => (item.id === result.id ? result : item)),
      );
      void queryClient.invalidateQueries({
        queryKey: ["notification-schedules"],
      });
      toast("Shared reminder updated.");
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Reminder could not be updated.",
        "error",
      ),
  });
  const deleteReminder = useMutation({
    mutationFn: api.notificationSchedules.remove,
    onSuccess: (_result, id) => {
      setReminderForms((current) => current.filter((item) => item.id !== id));
      void queryClient.invalidateQueries({
        queryKey: ["notification-schedules"],
      });
      toast("Shared reminder deleted.");
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Reminder could not be deleted.",
        "error",
      ),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (form) save.mutate(form);
  }

  if (settings.isError || notificationSchedules.isError)
    return (
      <>
        <PageHeader
          title="Settings"
          description="Company defaults for attendance, geofencing and efficiency."
        />
        <ErrorState
          error={settings.error ?? notificationSchedules.error}
          onRetry={() => {
            void settings.refetch();
            void notificationSchedules.refetch();
          }}
        />
      </>
    );
  if (settings.isLoading || notificationSchedules.isLoading || !form)
    return (
      <>
        <PageHeader
          title="Settings"
          description="Company defaults for attendance, geofencing and efficiency."
        />
        <LoadingState label="Loading policy" />
      </>
    );
  return (
    <form className="page-stack settings-page" onSubmit={submit}>
      <PageHeader
        title="Settings"
        description="Company defaults for attendance, geofencing and efficiency."
        actions={
          <button className="button button--primary" disabled={save.isPending}>
            <Save size={16} /> {save.isPending ? "Saving..." : "Save policy"}
          </button>
        }
      />
      <section className="settings-layout">
        <div className="settings-main">
          <section className="settings-section">
            <SectionHeader
              title="Company and schedule"
              description="Shift times are interpreted in this company timezone."
            />
            <div className="settings-grid">
              <label className="field field--wide">
                <span>Company name</span>
                <input
                  required
                  value={form.companyName}
                  onChange={(event) =>
                    setForm({ ...form, companyName: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Timezone</span>
                <select
                  value={form.timezone}
                  onChange={(event) =>
                    setForm({ ...form, timezone: event.target.value })
                  }
                >
                  <option value="Asia/Kolkata">Asia/Kolkata</option>
                  <option value="Asia/Dubai">Asia/Dubai</option>
                  <option value="Europe/London">Europe/London</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="America/Los_Angeles">
                    America/Los_Angeles
                  </option>
                </select>
              </label>
              <label className="field">
                <span>Shift starts</span>
                <input
                  type="time"
                  value={form.shiftStart}
                  onChange={(event) =>
                    setForm({ ...form, shiftStart: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Shift ends</span>
                <input
                  type="time"
                  value={form.shiftEnd}
                  onChange={(event) =>
                    setForm({ ...form, shiftEnd: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Unpaid break starts</span>
                <input
                  type="time"
                  value={form.breakStart}
                  onChange={(event) =>
                    setForm({ ...form, breakStart: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Unpaid break ends</span>
                <input
                  type="time"
                  value={form.breakEnd}
                  onChange={(event) =>
                    setForm({ ...form, breakEnd: event.target.value })
                  }
                />
              </label>
            </div>
            <fieldset className="workdays">
              <legend>Scheduled workdays</legend>
              <div>
                {weekdays.map((day) => (
                  <label
                    key={day.value}
                    className={
                      form.workDays.includes(day.value) ? "is-selected" : ""
                    }
                  >
                    <input
                      type="checkbox"
                      checked={form.workDays.includes(day.value)}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          workDays: event.target.checked
                            ? [...form.workDays, day.value]
                            : form.workDays.filter(
                                (value) => value !== day.value,
                              ),
                        })
                      }
                    />
                    <span>{day.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="holiday-editor">
              <div className="holiday-editor__head">
                <label className="field">
                  <span>Company holiday</span>
                  <input
                    type="date"
                    value={holidayInput}
                    onChange={(event) => setHolidayInput(event.target.value)}
                  />
                </label>
                <button
                  className="button button--secondary"
                  type="button"
                  disabled={
                    !holidayInput || form.holidayDates.includes(holidayInput)
                  }
                  onClick={() => {
                    setForm({
                      ...form,
                      holidayDates: [...form.holidayDates, holidayInput].sort(),
                    });
                    setHolidayInput("");
                  }}
                >
                  <CalendarPlus size={16} /> Add holiday
                </button>
              </div>
              <div className="holiday-list">
                {form.holidayDates.length ? (
                  form.holidayDates.map((date) => (
                    <span key={date}>
                      {date}
                      <button
                        type="button"
                        className="icon-button icon-button--sm"
                        aria-label={`Remove holiday ${date}`}
                        title="Remove holiday"
                        onClick={() =>
                          setForm({
                            ...form,
                            holidayDates: form.holidayDates.filter(
                              (value) => value !== date,
                            ),
                          })
                        }
                      >
                        <X size={14} />
                      </button>
                    </span>
                  ))
                ) : (
                  <em>No company holidays configured</em>
                )}
              </div>
            </div>
          </section>
          <section className="settings-section">
            <SectionHeader
              title="Geofence behavior"
              description="Controls confirmation stability and missing exit handling."
            />
            <div className="settings-grid">
              <label className="field">
                <span>Entry/exit dwell time</span>
                <div className="input-suffix">
                  <input
                    type="number"
                    min="60"
                    max="300"
                    value={form.dwellSeconds}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        dwellSeconds: Number(event.target.value),
                      })
                    }
                  />
                  <span>seconds</span>
                </div>
                <small>60–90 seconds reduces GPS boundary jitter.</small>
              </label>
              <label className="field">
                <span>Default location radius</span>
                <div className="input-suffix">
                  <input
                    type="number"
                    min={form.minRadiusM}
                    max="5000"
                    value={form.defaultRadiusM}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        defaultRadiusM: Number(event.target.value),
                      })
                    }
                  />
                  <span>metres</span>
                </div>
              </label>
              <label className="field">
                <span>Minimum radius</span>
                <div className="input-suffix">
                  <input
                    type="number"
                    min="50"
                    value={form.minRadiusM}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        minRadiusM: Math.max(50, Number(event.target.value)),
                      })
                    }
                  />
                  <span>metres</span>
                </div>
                <small>Product minimum is 50 metres.</small>
              </label>
              <label className="field">
                <span>Auto-close open sessions</span>
                <select
                  value={form.autoCloseMode}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      autoCloseMode: event.target
                        .value as AttendancePolicy["autoCloseMode"],
                    })
                  }
                >
                  <option value="shift_end">At shift end</option>
                  <option value="midnight">At midnight</option>
                </select>
              </label>
              <label className="field">
                <span>Device considered stale after</span>
                <div className="input-suffix">
                  <input
                    type="number"
                    min="5"
                    value={form.trackabilityStaleMinutes}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        trackabilityStaleMinutes: Number(event.target.value),
                      })
                    }
                  />
                  <span>minutes</span>
                </div>
              </label>
            </div>
          </section>
          <section className="settings-section">
            <SectionHeader
              title="Shared employee reminders"
              description="Create multiple daily reminders. Active schedules are synced to every employee phone and work while Fieldmark is closed."
            />
            <div className="page-stack">
              {reminderForms.map((schedule) => (
                <div className="settings-grid" key={schedule.id}>
                  <label className="field">
                    <span>Time</span>
                    <input
                      type="time"
                      value={schedule.time}
                      onChange={(event) =>
                        setReminderForms((current) =>
                          current.map((item) =>
                            item.id === schedule.id
                              ? { ...item, time: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="field field--wide">
                    <span>Message</span>
                    <input
                      maxLength={500}
                      value={schedule.message}
                      onChange={(event) =>
                        setReminderForms((current) =>
                          current.map((item) =>
                            item.id === schedule.id
                              ? { ...item, message: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="field">
                    <span>
                      <input
                        type="checkbox"
                        checked={schedule.isActive}
                        onChange={(event) =>
                          setReminderForms((current) =>
                            current.map((item) =>
                              item.id === schedule.id
                                ? { ...item, isActive: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />{" "}
                      Active
                    </span>
                  </label>
                  <div className="table-actions">
                    <button
                      className="button button--secondary"
                      type="button"
                      disabled={updateReminder.isPending}
                      onClick={() => updateReminder.mutate(schedule)}
                    >
                      <Save size={16} /> Save reminder
                    </button>
                    <button
                      className="button button--text"
                      type="button"
                      disabled={deleteReminder.isPending}
                      onClick={() => deleteReminder.mutate(schedule.id)}
                    >
                      <Trash2 size={16} /> Delete
                    </button>
                  </div>
                </div>
              ))}
              <div className="settings-grid">
                <label className="field">
                  <span>New reminder time</span>
                  <input
                    type="time"
                    value={newReminder.time}
                    onChange={(event) =>
                      setNewReminder({
                        ...newReminder,
                        time: event.target.value,
                      })
                    }
                  />
                </label>
                <label className="field field--wide">
                  <span>New reminder message</span>
                  <input
                    maxLength={500}
                    placeholder="Reminder message shared with all employees"
                    value={newReminder.message}
                    onChange={(event) =>
                      setNewReminder({
                        ...newReminder,
                        message: event.target.value,
                      })
                    }
                  />
                </label>
                <button
                  className="button button--secondary"
                  type="button"
                  disabled={
                    !newReminder.message.trim() || createReminder.isPending
                  }
                  onClick={() =>
                    createReminder.mutate({
                      ...newReminder,
                      message: newReminder.message.trim(),
                      isActive: true,
                    })
                  }
                >
                  <Plus size={16} />
                  {createReminder.isPending ? "Adding..." : "Add reminder"}
                </button>
              </div>
            </div>
          </section>
          <section className="settings-section">
            <SectionHeader
              title="Efficiency"
              description="This formula is applied consistently to dashboard and report totals."
            />
            <label className="field settings-cap">
              <span>
                Maximum reported efficiency{" "}
                <small>Leave blank for no cap</small>
              </span>
              <div className="input-suffix">
                <input
                  type="number"
                  min="100"
                  max="300"
                  value={form.overtimeCapPercent ?? ""}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      overtimeCapPercent: event.target.value
                        ? Number(event.target.value)
                        : null,
                    })
                  }
                />
                <span>%</span>
              </div>
            </label>
            <div className="policy-formula">
              <Calculator size={20} />
              <div>
                <strong>
                  Efficient Time = geofenced time in shift − unpaid break −
                  excluded segments
                </strong>
                <span>
                  Efficiency % = Efficient Time ÷ Scheduled Shift Duration × 100
                </span>
              </div>
            </div>
          </section>
        </div>
        <aside className="settings-aside">
          <div>
            <Clock3 size={18} />
            <span>Current shift</span>
            <strong>
              {form.shiftStart}–{form.shiftEnd}
            </strong>
            <small>{form.timezone}</small>
          </div>
          <div>
            <MapPinned size={18} />
            <span>Boundary confirmation</span>
            <strong>{form.dwellSeconds} seconds</strong>
            <small>{form.defaultRadiusM} m default radius</small>
          </div>
          <div>
            <ShieldCheck size={18} />
            <span>Privacy standard</span>
            <strong>Event-only location</strong>
            <small>Continuous GPS trails are never stored.</small>
          </div>
        </aside>
      </section>
    </form>
  );
}
