import "./TeamManagement.css";
import React, { useEffect, useState } from "react";
import {
  Users,
  Plus,
  Pencil,
  Trash2,
  X,
  LoaderCircle,
  RefreshCw,
  Crown,
  UsersRound,
} from "lucide-react";
import { apiFetch } from "../../services/apiClient";
import { invalidateTeamsCache } from "../../services/teamService";

const EMPTY_FORM = {
  name: "",
  type: "core",
  description: "",
};

function getErrorMessage(error) {
  if (error?.code === "CONFLICT") {
    return error.message || "A team with this name already exists.";
  }
  if (error?.code === "FORBIDDEN") {
    return "Only Faculty can manage teams.";
  }
  if (error?.code === "NOT_FOUND") {
    return "Team not found. Please refresh and try again.";
  }
  if (error?.code === "VALIDATION_ERROR") {
    return error.message || "Please check the entered details.";
  }
  return error?.message || "Something went wrong. Please try again.";
}

export default function TeamManagement({
  teams = [],
  isFaculty = false,
  onRefresh,
}) {
  const [showModal, setShowModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");

  const openAddModal = () => {
    setEditingTeam(null);
    setForm({ ...EMPTY_FORM });
    setModalError("");
    setShowModal(true);
  };

  const openEditModal = (team) => {
    setEditingTeam(team);
    setForm({
      name: team.name || "",
      type: team.type || "core",
      description: team.description || "",
    });
    setModalError("");
    setShowModal(true);
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditingTeam(null);
    setForm({ ...EMPTY_FORM });
    setModalError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setModalError("");

    if (!isFaculty) {
      setModalError("Only Faculty can manage teams.");
      return;
    }

    if (!form.name.trim()) {
      setModalError("Team name is required.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      type: form.type,
      description: form.description.trim(),
    };

    setSaving(true);

    try {
      if (editingTeam) {
        await apiFetch(`/api/v1/teams/${editingTeam.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch("/api/v1/teams", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }

      setShowModal(false);
      setEditingTeam(null);
      setForm({ ...EMPTY_FORM });
      setError("");
      invalidateTeamsCache();
      await onRefresh?.();
    } catch (err) {
      setModalError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const deleteTeam = async (team) => {
    if (!isFaculty) return;

    const confirmed = window.confirm(
      `Are you sure you want to delete "${team.name}"? This will also remove its member assignments.`,
    );

    if (!confirmed) return;

    setDeletingId(team.id);
    setError("");

    try {
      await apiFetch(`/api/v1/teams/${team.id}`, {
        method: "DELETE",
      });

      invalidateTeamsCache();
      await onRefresh?.();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="um-panel um-team-panel">
      <div className="um-panel-heading">
        <div>
          <span className="um-eyebrow">TEAM DIRECTORY</span>
          <h2>Team Management</h2>
          <p className="um-team-subtitle">Create and manage TechSpace teams.</p>
        </div>

        <div className="um-team-heading-actions">
          <span className="um-count">{teams.length} Teams</span>

          {isFaculty && (
            <button className="um-primary-btn" onClick={openAddModal}>
              <Plus size={15} />
              Add New Team
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="um-feedback um-error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="um-team-scroll">
        <div className="um-team-grid">
          {teams.length === 0 ? (
            <div className="um-team-empty">
              <UsersRound size={30} />
              <strong>No teams created yet</strong>
              <span>Create your first team to get started.</span>
            </div>
          ) : (
            teams.map((team) => (
              <article className="um-team-card" key={team.id}>
                <div className="um-team-card-top">
                  <div className="um-team-icon">
                    <Users size={20} />
                  </div>

                  <span className={`um-team-type ${team.type}`}>
                    {team.type === "subclub" ? "Subclub" : "Core"}
                  </span>
                </div>

                <h3>{team.name}</h3>

                <p className="um-team-description">
                  {team.description || "No description added."}
                </p>

                <div className="um-team-meta">
                  <span>
                    <UsersRound size={14} />
                    {team.memberCount ?? 0} Members
                  </span>

                  <span>
                    <Crown size={14} />
                    {team.leads?.length ?? 0} Leads
                  </span>
                </div>

                {isFaculty && (
                  <div className="um-team-card-actions">
                    <button type="button" onClick={() => openEditModal(team)}>
                      <Pencil size={14} />
                      Edit
                    </button>

                    <button
                      type="button"
                      className="um-team-delete"
                      disabled={deletingId === team.id}
                      onClick={() => deleteTeam(team)}
                    >
                      {deletingId === team.id ? (
                        <LoaderCircle className="um-spin" size={14} />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      Delete
                    </button>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      {showModal && (
        <div
          className="um-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div className="um-modal">
            <div className="um-modal-heading">
              <div>
                <span className="um-eyebrow">TEAM DETAILS</span>
                <h2>{editingTeam ? "Edit Team" : "Create New Team"}</h2>
                <p>Add the details of your TechSpace team.</p>
              </div>

              <button className="um-close" type="button" onClick={closeModal}>
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div className="um-feedback um-error" role="alert">
                {modalError}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <label>
                Team Name
                <input
                  required
                  minLength={1}
                  maxLength={100}
                  value={form.name}
                  placeholder="e.g. Web Development"
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      name: event.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Team Type
                <select
                  value={form.type}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      type: event.target.value,
                    }))
                  }
                >
                  <option value="core">Core Team</option>
                  <option value="subclub">Subclub</option>
                </select>
              </label>

              <label>
                Description (Optional)
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={form.description}
                  placeholder="Describe the purpose of this team..."
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      description: event.target.value,
                    }))
                  }
                />
              </label>

              <div className="um-modal-actions">
                <button
                  type="button"
                  className="um-cancel"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="um-primary-btn"
                  disabled={saving}
                >
                  {saving ? (
                    <>
                      <LoaderCircle className="um-spin" size={15} />
                      Saving...
                    </>
                  ) : editingTeam ? (
                    "Save Changes"
                  ) : (
                    "Create Team"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
