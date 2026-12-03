import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  KeyRound,
  IndianRupee,
  MapPin,
  MoreHorizontal,
  Plus,
  UserPlus,
  UserRoundCheck,
  UserRoundX,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import type { UserSummary } from "@fieldmark/shared";
import { api, type PersonInput } from "../lib/api";
import { formatDate } from "../lib/format";
import { useToast } from "../components/Toast";
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  SearchInput,
  StatusBadge,
} from "../components/UI";

const blankPerson: PersonInput = {
  name: "",
  email: "",
  phone: "",
  locationIds: [],
  monthlySalary: 0,
  salaryCurrency: "INR",
};

export function PeoplePage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const people = useQuery({ queryKey: ["people"], queryFn: api.people.list });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: api.locations.list,
  });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState<PersonInput>(blankPerson);
  const [selected, setSelected] = useState<UserSummary | null>(null);
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [monthlySalary, setMonthlySalary] = useState("");
  const [salaryCurrency, setSalaryCurrency] = useState("INR");
  const [resetOpen, setResetOpen] = useState(false);
  const [credentialResult, setCredentialResult] = useState<{
    name: string;
    temporaryPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const salary = useQuery({
    queryKey: ["people-salary", selected?.id],
    queryFn: () => api.people.salary(selected!.id),
    enabled: Boolean(selected),
  });

  const rows = useMemo(
    () =>
      (people.data ?? []).filter((person) => {
        const matchesSearch =
          `${person.name} ${person.email} ${person.phone ?? ""}`
            .toLowerCase()
            .includes(search.toLowerCase());
        return matchesSearch && (status === "all" || person.status === status);
      }),
    [people.data, search, status],
  );

  const create = useMutation({
    mutationFn: () => api.people.create(invite),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["people"] });
      toast("Employee account created.");
      setInviteOpen(false);
      setInvite(blankPerson);
      setCredentialResult({
        name: result.employee.name,
        temporaryPassword: result.temporaryPassword,
      });
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Invitation could not be sent.",
        "error",
      ),
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<UserSummary> }) =>
      api.people.update(id, input),
    onSuccess: (person) => {
      void queryClient.invalidateQueries({ queryKey: ["people"] });
      setSelected(person);
      toast("Employee status updated.");
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Employee could not be updated.",
        "error",
      ),
  });
  const assign = useMutation({
    mutationFn: () => api.people.assign(selected!.id, locationIds),
    onSuccess: (person) => {
      void queryClient.invalidateQueries({ queryKey: ["people"] });
      setSelected(person);
      toast("Location assignments saved.");
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Assignments could not be saved.",
        "error",
      ),
  });
  const saveSalary = useMutation({
    mutationFn: () =>
      api.people.update(selected!.id, {
        monthlySalary: Number(monthlySalary),
        salaryCurrency,
      }),
    onSuccess: (person) => {
      void queryClient.invalidateQueries({ queryKey: ["people"] });
      void queryClient.invalidateQueries({
        queryKey: ["people-salary", person.id],
      });
      setSelected(person);
      toast("Salary settings saved.");
    },
    onError: (error) =>
      toast(
        error instanceof Error ? error.message : "Salary could not be saved.",
        "error",
      ),
  });
  const reset = useMutation({
    mutationFn: () => api.people.resetCredentials(selected!.id),
    onSuccess: (result) => {
      toast("Employee credentials reset.");
      setResetOpen(false);
      setCredentialResult({
        name: selected?.name ?? "Employee",
        temporaryPassword: result.temporaryPassword,
      });
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Reset email could not be sent.",
        "error",
      ),
  });

  function openPerson(person: UserSummary) {
    setSelected(person);
    setLocationIds(person.locationIds);
    setMonthlySalary(String(person.monthlySalary));
    setSalaryCurrency(person.salaryCurrency);
  }

  function submitInvite(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="People"
        description="Add employees, manage account access and assign approved work locations."
        actions={
          <button
            className="button button--primary"
            onClick={() => setInviteOpen(true)}
          >
            <Plus size={16} /> Add employee
          </button>
        }
      />
      <section className="filter-band filter-band--people">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search name, email or phone"
        />
        <label className="compact-field">
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">All accounts</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="invited">Invited</option>
          </select>
        </label>
        <div className="people-count">
          <strong>{rows.length}</strong>
          <span>employees</span>
        </div>
      </section>

      <section className="panel table-panel">
        {people.isLoading ? (
          <LoadingState label="Loading employees" />
        ) : people.isError ? (
          <ErrorState
            error={people.error}
            onRetry={() => void people.refetch()}
          />
        ) : rows.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Phone</th>
                  <th>Assigned locations</th>
                  <th>Monthly salary</th>
                  <th>Joined</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((person) => (
                  <tr key={person.id}>
                    <td>
                      <button
                        className="person-cell person-cell--button"
                        onClick={() => openPerson(person)}
                      >
                        <Avatar name={person.name} />
                        <div>
                          <strong>{person.name}</strong>
                          <span>{person.email}</span>
                        </div>
                      </button>
                    </td>
                    <td>{person.phone || "--"}</td>
                    <td>
                      <div className="assignment-chips">
                        {person.locationIds.length ? (
                          person.locationIds.slice(0, 2).map((id) => (
                            <span key={id}>
                              <MapPin size={12} />
                              {locations.data?.find(
                                (location) => location.id === id,
                              )?.name ?? "Location"}
                            </span>
                          ))
                        ) : (
                          <em>Not assigned</em>
                        )}
                        {person.locationIds.length > 2 ? (
                          <b>+{person.locationIds.length - 2}</b>
                        ) : null}
                      </div>
                    </td>
                    <td className="tabular">
                      {formatMoney(person.monthlySalary, person.salaryCurrency)}
                    </td>
                    <td>{formatDate(person.createdAt)}</td>
                    <td>
                      <StatusBadge value={person.status} />
                    </td>
                    <td>
                      <button
                        className="icon-button"
                        onClick={() => openPerson(person)}
                        aria-label={`Manage ${person.name}`}
                      >
                        <MoreHorizontal size={18} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No employees found"
            description="Adjust the filters or add an employee to get started."
            action={
              <button
                className="button button--primary button--sm"
                onClick={() => setInviteOpen(true)}
              >
                <UserPlus size={15} /> Add employee
              </button>
            }
          />
        )}
      </section>

      <Modal
        open={inviteOpen}
        title="Add employee"
        description="Create an account and choose the locations where attendance is allowed."
        onClose={() => setInviteOpen(false)}
      >
        <form onSubmit={submitInvite} className="form-stack">
          <div className="coordinate-grid">
            <label className="field">
              <span>Full name</span>
              <input
                required
                value={invite.name}
                onChange={(event) =>
                  setInvite({ ...invite, name: event.target.value })
                }
                placeholder="Employee name"
              />
            </label>
            <label className="field">
              <span>Phone</span>
              <input
                value={invite.phone ?? ""}
                onChange={(event) =>
                  setInvite({ ...invite, phone: event.target.value })
                }
                placeholder="+91 00000 00000"
              />
            </label>
          </div>
          <label className="field">
            <span>Work email</span>
            <input
              type="email"
              required
              value={invite.email}
              onChange={(event) =>
                setInvite({ ...invite, email: event.target.value })
              }
              placeholder="name@company.com"
            />
          </label>
          <div className="coordinate-grid">
            <label className="field">
              <span>Monthly salary</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={invite.monthlySalary}
                onChange={(event) =>
                  setInvite({
                    ...invite,
                    monthlySalary: Number(event.target.value),
                  })
                }
              />
            </label>
            <label className="field">
              <span>Currency</span>
              <select
                value={invite.salaryCurrency}
                onChange={(event) =>
                  setInvite({ ...invite, salaryCurrency: event.target.value })
                }
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="GBP">GBP</option>
                <option value="EUR">EUR</option>
              </select>
            </label>
          </div>
          <fieldset className="check-fieldset">
            <legend>Approved locations</legend>
            <div>
              {locations.data?.map((location) => (
                <label key={location.id}>
                  <input
                    type="checkbox"
                    checked={invite.locationIds.includes(location.id)}
                    onChange={(event) =>
                      setInvite({
                        ...invite,
                        locationIds: event.target.checked
                          ? [...invite.locationIds, location.id]
                          : invite.locationIds.filter(
                              (id) => id !== location.id,
                            ),
                      })
                    }
                  />
                  <span>
                    <strong>{location.name}</strong>
                    <small>{location.address}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="modal__actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setInviteOpen(false)}
            >
              Cancel
            </button>
            <button
              className="button button--primary"
              disabled={create.isPending}
            >
              <UserPlus size={16} />{" "}
              {create.isPending ? "Creating..." : "Create employee"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(selected)}
        title="Manage employee"
        description={selected?.email}
        onClose={() => setSelected(null)}
        width="lg"
      >
        {selected ? (
          <div className="person-detail">
            <div className="person-detail__identity">
              <Avatar name={selected.name} size="lg" />
              <div>
                <h3>{selected.name}</h3>
                <p>{selected.email}</p>
                <StatusBadge value={selected.status} />
              </div>
            </div>
            <section>
              <h3>Account access</h3>
              <div className="account-actions">
                <button
                  className="button button--secondary"
                  onClick={() => setResetOpen(true)}
                >
                  <KeyRound size={16} /> Reset credentials
                </button>
                {selected.status === "active" ? (
                  <button
                    className="button button--danger-quiet"
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate({
                        id: selected.id,
                        input: { status: "inactive" },
                      })
                    }
                  >
                    <UserRoundX size={16} /> Deactivate account
                  </button>
                ) : (
                  <button
                    className="button button--secondary"
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate({
                        id: selected.id,
                        input: { status: "active" },
                      })
                    }
                  >
                    <UserRoundCheck size={16} /> Activate account
                  </button>
                )}
              </div>
            </section>
            <section className="salary-admin-section">
              <div className="section-header">
                <div>
                  <h3>Salary and attendance projection</h3>
                  <p>
                    Approved full-day leave deducts one daily rate; half-day
                    leave deducts 50%.
                  </p>
                </div>
                <IndianRupee size={20} />
              </div>
              <div className="salary-input-row">
                <label className="field">
                  <span>Monthly salary</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={monthlySalary}
                    onChange={(event) => setMonthlySalary(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Currency</span>
                  <select
                    value={salaryCurrency}
                    onChange={(event) => setSalaryCurrency(event.target.value)}
                  >
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="GBP">GBP</option>
                    <option value="EUR">EUR</option>
                  </select>
                </label>
                <button
                  className="button button--secondary"
                  disabled={
                    saveSalary.isPending ||
                    !Number.isFinite(Number(monthlySalary)) ||
                    Number(monthlySalary) < 0
                  }
                  onClick={() => saveSalary.mutate()}
                >
                  {saveSalary.isPending ? "Saving..." : "Save salary"}
                </button>
              </div>
              {salary.isLoading ? (
                <LoadingState label="Calculating salary projection" />
              ) : salary.data ? (
                <div className="salary-projection">
                  <div className="salary-projection__primary">
                    <span>Estimated payable this month</span>
                    <strong>
                      {formatMoney(
                        salary.data.projectedPayable,
                        salary.data.currency,
                      )}
                    </strong>
                    <small>
                      of{" "}
                      {formatMoney(
                        salary.data.monthlySalary,
                        salary.data.currency,
                      )}{" "}
                      full salary
                    </small>
                  </div>
                  <div>
                    <span>Projected deduction</span>
                    <strong>
                      {formatMoney(
                        salary.data.projectedDeduction,
                        salary.data.currency,
                      )}
                    </strong>
                  </div>
                  <div>
                    <span>Daily rate</span>
                    <strong>
                      {formatMoney(salary.data.dailyRate, salary.data.currency)}
                    </strong>
                  </div>
                  <div>
                    <span>Approved leave</span>
                    <strong>
                      {salary.data.approvedFullDayLeaves} full ·{" "}
                      {salary.data.approvedHalfDayLeaves} half
                    </strong>
                  </div>
                  <div>
                    <span>Payable days</span>
                    <strong>
                      {salary.data.payableDayEquivalent} /{" "}
                      {salary.data.workingDays}
                    </strong>
                  </div>
                  <div>
                    <span>Off days</span>
                    <strong>{salary.data.weeklyOffDays}</strong>
                  </div>
                  <div>
                    <span>Public holidays</span>
                    <strong>{salary.data.publicHolidays}</strong>
                  </div>
                  {salary.data.pendingLeavePotentialDeduction > 0 ? (
                    <p>
                      Pending leave could reduce pay by up to{" "}
                      {formatMoney(
                        salary.data.pendingLeavePotentialDeduction,
                        salary.data.currency,
                      )}{" "}
                      after approval.
                    </p>
                  ) : null}
                </div>
              ) : salary.isError ? (
                <ErrorState
                  error={salary.error}
                  onRetry={() => void salary.refetch()}
                />
              ) : null}
            </section>
            <section>
              <div className="section-header">
                <div>
                  <h3>Approved locations</h3>
                  <p>Check-ins are accepted only from these geofences.</p>
                </div>
                <span>{locationIds.length} selected</span>
              </div>
              <div className="assignment-grid">
                {locations.data?.map((location) => (
                  <label
                    key={location.id}
                    className={
                      locationIds.includes(location.id) ? "is-selected" : ""
                    }
                  >
                    <input
                      type="checkbox"
                      checked={locationIds.includes(location.id)}
                      onChange={(event) =>
                        setLocationIds((ids) =>
                          event.target.checked
                            ? [...ids, location.id]
                            : ids.filter((id) => id !== location.id),
                        )
                      }
                    />
                    <span className="location-list__icon">
                      <MapPin size={16} />
                    </span>
                    <span>
                      <strong>{location.name}</strong>
                      <small>{location.address}</small>
                    </span>
                  </label>
                ))}
              </div>
            </section>
            <div className="modal__actions">
              <button
                className="button button--secondary"
                onClick={() => setSelected(null)}
              >
                Close
              </button>
              <button
                className="button button--primary"
                disabled={assign.isPending}
                onClick={() => assign.mutate()}
              >
                {assign.isPending ? "Saving..." : "Save assignments"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={resetOpen}
        title="Reset employee credentials?"
        description="The current password will stop working, all signed-in devices will be logged out, and a new one-time temporary password will be shown."
        confirmLabel="Reset credentials"
        tone="primary"
        busy={reset.isPending}
        onClose={() => setResetOpen(false)}
        onConfirm={() => reset.mutate()}
      />

      <Modal
        open={Boolean(credentialResult)}
        title="Temporary password"
        description={
          credentialResult
            ? `Account credentials for ${credentialResult.name}`
            : undefined
        }
        onClose={() => {
          setCredentialResult(null);
          setCopied(false);
        }}
        width="sm"
      >
        {credentialResult ? (
          <div className="credential-result">
            <p>
              This password is shown once. Give it to the employee through an
              approved secure channel.
            </p>
            <div>
              <code>{credentialResult.temporaryPassword}</code>
              <button
                className="button button--secondary button--sm"
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(
                    credentialResult.temporaryPassword,
                  );
                  setCopied(true);
                  toast("Temporary password copied.");
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="modal__actions">
              <button
                className="button button--primary"
                onClick={() => {
                  setCredentialResult(null);
                  setCopied(false);
                }}
              >
                Done
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function formatMoney(value: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}
