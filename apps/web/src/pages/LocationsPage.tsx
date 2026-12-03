import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Crosshair,
  LocateFixed,
  MapPin,
  Plus,
  Search,
  Trash2,
  UsersRound,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { GeofenceLocation } from "@fieldmark/shared";
import { api, type LocationInput } from "../lib/api";
import { useToast } from "../components/Toast";
import { FieldMap } from "../components/FieldMap";
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SearchInput,
  StatusBadge,
} from "../components/UI";

const blankLocation: LocationInput = {
  name: "",
  address: "",
  latitude: 12.9716,
  longitude: 77.5946,
  radiusM: 120,
  isActive: true,
  breakStart: "13:00",
  breakEnd: "14:00",
};

export function LocationsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: api.locations.list,
  });
  const people = useQuery({ queryKey: ["people"], queryFn: api.people.list });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [personSearch, setPersonSearch] = useState("");
  const [draft, setDraft] = useState<LocationInput>(blankLocation);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [geocoding, setGeocoding] = useState(false);

  const selected =
    locations.data?.find((item) => item.id === selectedId) ?? null;
  useEffect(() => {
    if (!locations.data?.length || selectedId || creating) return;
    setSelectedId(locations.data[0]!.id);
  }, [creating, locations.data, selectedId]);
  useEffect(() => {
    if (!selected || creating) return;
    const {
      name,
      address,
      latitude,
      longitude,
      radiusM,
      isActive,
      breakStart,
      breakEnd,
    } = selected;
    setDraft({
      name,
      address,
      latitude,
      longitude,
      radiusM,
      isActive,
      breakStart,
      breakEnd,
    });
    setAssignedIds(
      (people.data ?? [])
        .filter((person) => person.locationIds.includes(selected.id))
        .map((person) => person.id),
    );
  }, [creating, people.data, selected]);

  const save = useMutation({
    mutationFn: async () => {
      if (draft.radiusM < 50)
        throw new Error("Geofence radius must be at least 50 metres.");
      const result =
        creating || !selectedId
          ? await api.locations.create(draft)
          : await api.locations.update(selectedId, draft);
      await api.locations.assign(result.id, assignedIds);
      return result;
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      void queryClient.invalidateQueries({ queryKey: ["people"] });
      toast(creating ? "Location created." : "Location changes saved.");
      setCreating(false);
      setSelectedId(result.id);
    },
    onError: (error) =>
      toast(
        error instanceof Error ? error.message : "Location could not be saved.",
        "error",
      ),
  });
  const remove = useMutation({
    mutationFn: () => api.locations.remove(selectedId!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      toast("Location deleted.");
      setSelectedId(null);
      setDeleteOpen(false);
    },
    onError: (error) =>
      toast(
        error instanceof Error
          ? error.message
          : "Location could not be deleted.",
        "error",
      ),
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.locations.update(id, { isActive }),
    onSuccess: (_, input) => {
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      toast(input.isActive ? "Location activated." : "Location deactivated.");
    },
    onError: (error) =>
      toast(
        error instanceof Error ? error.message : "Status could not be updated.",
        "error",
      ),
  });

  const filtered = (locations.data ?? []).filter((item) =>
    `${item.name} ${item.address}`.toLowerCase().includes(search.toLowerCase()),
  );
  const filteredPeople = useMemo(
    () =>
      (people.data ?? []).filter((person) =>
        `${person.name} ${person.email}`
          .toLowerCase()
          .includes(personSearch.toLowerCase()),
      ),
    [people.data, personSearch],
  );

  function createNew() {
    setCreating(true);
    setSelectedId(null);
    setDraft(blankLocation);
    setAssignedIds([]);
  }

  async function findAddress() {
    if (!draft.address.trim())
      return toast("Enter an address to locate it.", "info");
    setGeocoding(true);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(draft.address)}`,
        { headers: { Accept: "application/json" } },
      );
      const results = (await response.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
      }>;
      if (!results[0]) throw new Error("No matching address was found.");
      setDraft((value) => ({
        ...value,
        latitude: Number(results[0]!.lat),
        longitude: Number(results[0]!.lon),
        address: results[0]!.display_name,
      }));
      toast("Map moved to the matching address.", "info");
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "Address search failed.",
        "error",
      );
    } finally {
      setGeocoding(false);
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation)
      return toast("This browser does not support location access.", "error");
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setDraft((value) => ({
          ...value,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        })),
      () =>
        toast(
          "Current location could not be read. Check browser permission.",
          "error",
        ),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <div className="page-stack locations-page">
      <PageHeader
        title="Locations"
        description="Define the approved areas where automatic attendance can be recorded."
        actions={
          <button className="button button--primary" onClick={createNew}>
            <Plus size={16} /> New location
          </button>
        }
      />
      {locations.isLoading ? (
        <LoadingState label="Loading locations" />
      ) : locations.isError ? (
        <ErrorState
          error={locations.error}
          onRetry={() => void locations.refetch()}
        />
      ) : (
        <section className="location-workspace">
          <div className="location-list-pane">
            <div className="location-list-pane__head">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search locations"
              />
              <span>{locations.data?.length ?? 0} total</span>
            </div>
            <div className="location-list">
              {filtered.map((location) => (
                <div
                  key={location.id}
                  className={`location-list__item${selectedId === location.id && !creating ? " is-selected" : ""}`}
                >
                  <button
                    type="button"
                    className="location-list__select"
                    onClick={() => {
                      setCreating(false);
                      setSelectedId(location.id);
                    }}
                    aria-label={`Edit ${location.name}`}
                  >
                    <span className="location-list__icon">
                      <Building2 size={18} />
                    </span>
                    <span className="location-list__copy">
                      <strong>{location.name}</strong>
                      <small>{location.address}</small>
                      <span>
                        <b>{location.radiusM} m</b> · {location.employeeCount}{" "}
                        assigned
                      </span>
                    </span>
                  </button>
                  <span className="location-list__control">
                    <label
                      className="switch"
                      title={
                        location.isActive
                          ? "Deactivate location"
                          : "Activate location"
                      }
                    >
                      <input
                        type="checkbox"
                        checked={location.isActive}
                        onChange={(event) =>
                          toggle.mutate({
                            id: location.id,
                            isActive: event.target.checked,
                          })
                        }
                      />
                      <span />
                    </label>
                  </span>
                </div>
              ))}
              {!filtered.length ? (
                <EmptyState
                  title="No matching locations"
                  description="Clear the search or create a new location."
                />
              ) : null}
            </div>
          </div>

          <div className="location-map-pane">
            <FieldMap
              locations={locations.data ?? []}
              selectedId={creating ? null : selectedId}
              editableCenter={[draft.latitude, draft.longitude]}
              editableRadius={draft.radiusM}
              onSelect={(id) => {
                setCreating(false);
                setSelectedId(id);
              }}
              onPick={(latitude, longitude) =>
                setDraft((value) => ({ ...value, latitude, longitude }))
              }
            />
            <div
              className="map-instruction"
              title="Select a point on the map to change the center"
            >
              <Crosshair size={15} /> Center placement
            </div>
          </div>

          <form className="location-editor" onSubmit={submit}>
            <div className="location-editor__head">
              <div>
                <span>{creating ? "Create geofence" : "Edit geofence"}</span>
                <h2>
                  {creating ? "New location" : (selected?.name ?? "Location")}
                </h2>
              </div>
              {!creating && selected ? (
                <StatusBadge
                  value={selected.isActive ? "active" : "inactive"}
                />
              ) : null}
            </div>
            <div className="location-editor__scroll">
              <label className="field">
                <span>Location name</span>
                <input
                  required
                  value={draft.name}
                  onChange={(event) =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                  placeholder="e.g. North warehouse"
                />
              </label>
              <label className="field">
                <span>Address</span>
                <div className="input-with-action">
                  <input
                    required
                    value={draft.address}
                    onChange={(event) =>
                      setDraft({ ...draft, address: event.target.value })
                    }
                    placeholder="Search or enter an address"
                  />
                  <button
                    type="button"
                    onClick={findAddress}
                    disabled={geocoding}
                    aria-label="Find address on map"
                  >
                    <Search size={17} />
                  </button>
                </div>
              </label>
              <button
                className="button button--secondary button--sm location-current"
                type="button"
                onClick={useCurrentLocation}
              >
                <LocateFixed size={15} /> Use current location
              </button>
              <div className="coordinate-grid">
                <label className="field">
                  <span>Latitude</span>
                  <input
                    type="number"
                    step="0.000001"
                    required
                    value={draft.latitude}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        latitude: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Longitude</span>
                  <input
                    type="number"
                    step="0.000001"
                    required
                    value={draft.longitude}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        longitude: Number(event.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <div className="radius-control">
                <div>
                  <label htmlFor="radius">Geofence radius</label>
                  <output>{draft.radiusM} m</output>
                </div>
                <input
                  id="radius"
                  type="range"
                  min="50"
                  max="500"
                  step="10"
                  value={draft.radiusM}
                  onChange={(event) =>
                    setDraft({ ...draft, radiusM: Number(event.target.value) })
                  }
                />
                <div className="radius-control__scale">
                  <span>50 m minimum</span>
                  <span>500 m</span>
                </div>
              </div>
              <div className="coordinate-grid">
                <label className="field">
                  <span>Break starts</span>
                  <input
                    type="time"
                    value={draft.breakStart ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        breakStart: event.target.value || null,
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Break ends</span>
                  <input
                    type="time"
                    value={draft.breakEnd ?? ""}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        breakEnd: event.target.value || null,
                      })
                    }
                  />
                </label>
              </div>
              <label className="toggle-field">
                <div>
                  <strong>Active geofence</strong>
                  <span>Allow assigned employees to check in here</span>
                </div>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(event) =>
                      setDraft({ ...draft, isActive: event.target.checked })
                    }
                  />
                  <span />
                </span>
              </label>
              <div className="assignment-editor">
                <div className="assignment-editor__head">
                  <div>
                    <UsersRound size={16} />
                    <span>Assigned employees</span>
                  </div>
                  <strong>{assignedIds.length}</strong>
                </div>
                <SearchInput
                  value={personSearch}
                  onChange={setPersonSearch}
                  placeholder="Find employee"
                />
                <div className="assignment-list">
                  {filteredPeople.map((person) => (
                    <label key={person.id}>
                      <input
                        type="checkbox"
                        checked={assignedIds.includes(person.id)}
                        onChange={(event) =>
                          setAssignedIds((ids) =>
                            event.target.checked
                              ? [...ids, person.id]
                              : ids.filter((id) => id !== person.id),
                          )
                        }
                      />
                      <span>{person.name}</span>
                      <small>{person.email}</small>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="location-editor__actions">
              {!creating && selected ? (
                <button
                  className="icon-button icon-button--danger"
                  type="button"
                  onClick={() => setDeleteOpen(true)}
                  aria-label="Delete location"
                >
                  <Trash2 size={18} />
                </button>
              ) : (
                <span />
              )}
              <div>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setSelectedId(locations.data?.[0]?.id ?? null);
                  }}
                >
                  Cancel
                </button>
                <button
                  className="button button--primary"
                  type="submit"
                  disabled={save.isPending}
                >
                  <MapPin size={16} />{" "}
                  {save.isPending
                    ? "Saving..."
                    : creating
                      ? "Create location"
                      : "Save changes"}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}
      <ConfirmDialog
        open={deleteOpen}
        title="Delete this location?"
        description="The location will be removed from future assignments. Existing attendance records will keep the location name for audit history."
        confirmLabel="Delete location"
        busy={remove.isPending}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
