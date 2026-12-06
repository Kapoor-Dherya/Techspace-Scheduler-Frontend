import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Users,
  UserPlus,
  Search,
  Pencil,
  Trash2,
  X,
  ShieldCheck,
  Crown,
  UserRound,
  UsersRound,
  ChevronDown,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { apiFetch } from "../services/apiClient";
import { getCurrentUser } from "../services/authService";
import "./UserManagement.css";
import TeamManagement from "../components/dashboard/TeamManagement";
import {
  addOrUpdateTeamMember,
  removeTeamMember,
} from "../services/teamService";

const ROLE_OPTIONS = [
  { value: "faculty", label: "Faculty" },
  { value: "ob", label: "Office Bearer" },
  { value: "executive", label: "Executive" },
  { value: "team_lead", label: "Team Lead" },
  { value: "member", label: "Member" },
];

const EMPTY_FORM = {
  name: "",
  email: "",
  password: "",
  role: "member",
  obTitle: "",
  teams: [],
};

const roleLabel = (role) =>
  ROLE_OPTIONS.find((item) => item.value === role)?.label || role;
const roleClass = (role) =>
  role === "ob" ? "office-bearer" : role.replaceAll("_", "-");
const initials = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function getErrorMessage(error) {
  if (error?.code === "CONFLICT")
    return (
      error.message ||
      "This action conflicts with an existing record or team requirement."
    );
  if (error?.code === "FORBIDDEN")
    return "You do not have permission to perform this action.";
  if (error?.code === "NOT_FOUND")
    return "The selected user or team could not be found. Refresh and try again.";
  if (error?.code === "VALIDATION_ERROR") {
    const details = error?.data?.error?.details || error?.data?.details;
    if (Array.isArray(details) && details.length)
      return details.map((item) => `${item.field}: ${item.issue}`).join("; ");
  }
  return error?.message || "Something went wrong. Please try again.";
}

export default function UserManagement({ theme = "light" }) {
  const [users, setUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [teamMemberGroups, setTeamMemberGroups] = useState([]);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [memberMode, setMemberMode] = useState("existing");
  const [newMember, setNewMember] = useState({ name: "", email: "", password: "" });
  const [memberActionLoading, setMemberActionLoading] = useState(false);
  const [memberActionError, setMemberActionError] = useState("");
  const [memberActionSuccess, setMemberActionSuccess] = useState("");
  const [removingMemberId, setRemovingMemberId] = useState(null);

  const isFaculty = currentUser?.role === "faculty";

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const me = await getCurrentUser();
      setCurrentUser(me);

      // Team Lead: fetch only teams where they are lead/co-lead.
      if (me.role === "team_lead") {
        const ledTeams = (me.teams || []).filter(
          (team) => team.position === "lead" || team.position === "colead",
        );

        const userResult = await apiFetch("/api/v1/users?page=1&limit=100");
        setAvailableUsers(userResult?.items || userResult?.data?.items || []);

        const teamDetails = await Promise.all(
          ledTeams.map(async (team) => {
            const result = await apiFetch(`/api/v1/teams/${team.teamId}`);

            // Supports both wrapped and unwrapped API responses.
            const details =
              result?.data?.team ?? result?.data ?? result?.team ?? result;

            return {
              id: details.id || team.teamId,
              name: details.name || team.teamName,
              members: details.members || [],
            };
          }),
        );

        setTeamMemberGroups(teamDetails);
        setUsers([]);
        setTeams([]);
        return;
      }

      // Existing behavior for Faculty and other roles.
      const [userResult, teamResult] = await Promise.all([
        apiFetch("/api/v1/users?page=1&limit=100"),
        apiFetch("/api/v1/teams"),
      ]);

      setUsers(userResult?.items || []);
      setTeams(teamResult?.items || []);
      setTeamMemberGroups([]);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const openAddMember = (team) => {
    setSelectedTeam(team);
    setSelectedUserId("");
    setMemberMode("existing");
    setNewMember({ name: "", email: "", password: "" });
    setMemberActionError("");
    setShowAddMember(true);
  };

  const handleAddMember = async () => {
    if (!selectedTeam || !selectedUserId) {
      setMemberActionError("Please select a user.");
      return;
    }

    setMemberActionLoading(true);
    setMemberActionError("");

    try {
      await addOrUpdateTeamMember(
        selectedTeam.id,
        selectedUserId,
        "member",
      );
      setShowAddMember(false);
      setMemberActionSuccess("Member added successfully.");
      await loadData();
    } catch (err) {
      setMemberActionError(getErrorMessage(err));
    } finally {
      setMemberActionLoading(false);
    }
  };

  const handleCreateAndAddMember = async () => {
    if (!selectedTeam) return;
    const name = newMember.name.trim();
    const email = newMember.email.trim().toLowerCase();
    const password = newMember.password;

    if (!name || !email || !password) {
      setMemberActionError("Name, email and password are required.");
      return;
    }
    if (password.length < 8) {
      setMemberActionError("Password must be at least 8 characters.");
      return;
    }

    setMemberActionLoading(true);
    setMemberActionError("");
    try {
      await apiFetch("/api/v1/users", {
        method: "POST",
        body: JSON.stringify({
          name,
          email,
          password,
          role: "member",
          teams: [{ teamId: selectedTeam.id, position: "member" }],
        }),
      });
      setShowAddMember(false);
      setMemberActionSuccess("New member created and added to the team.");
      await loadData();
    } catch (err) {
      setMemberActionError(getErrorMessage(err));
    } finally {
      setMemberActionLoading(false);
    }
  };

  const handleRemoveMember = async (team, member) => {
    if (
      member.id === currentUser?.id ||
      member.position === "lead" ||
      member.position === "colead"
    ) {
      setMemberActionError("Team Leads can only remove regular members, not themselves or team Leads/Co-leads.");
      return;
    }

    if (
      !window.confirm(
        `Remove ${member.name} from ${team.name}? Their account will not be deleted.`,
      )
    )
      return;

    setRemovingMemberId(member.id);
    setMemberActionError("");

    try {
      await removeTeamMember(team.id, member.id);
      setMemberActionSuccess(`${member.name} removed from ${team.name}.`);
      await loadData();
    } catch (err) {
      setMemberActionError(getErrorMessage(err));
    } finally {
      setRemovingMemberId(null);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((user) => {
      const matchesSearch =
        !query ||
        user.name?.toLowerCase().includes(query) ||
        user.email?.toLowerCase().includes(query);
      const matchesRole = roleFilter === "all" || user.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [users, search, roleFilter]);

  const facultyCount = users.filter((user) => user.role === "faculty").length;
  const obCount = users.filter((user) => user.role === "ob").length;
  const teamLeadCount = users.filter(
    (user) => user.role === "team_lead",
  ).length;

  const openAddModal = () => {
    setEditingUser(null);
    setForm({ ...EMPTY_FORM, teams: [] });
    setModalError("");
    setShowModal(true);
  };

  const openEditModal = (user) => {
    setEditingUser(user);
    setForm({
      name: user.name || "",
      email: user.email || "",
      password: "",
      role: user.role,
      obTitle: user.obTitle || "",
      teams: (user.teams || []).map((team) => ({
        teamId: team.teamId,
        position: team.position || "member",
      })),
    });
    setModalError("");
    setShowModal(true);
  };

  const closeModal = () => {
    if (saving) return;
    setShowModal(false);
    setEditingUser(null);
    setForm({ ...EMPTY_FORM, teams: [] });
    setModalError("");
  };

  const toggleTeam = (teamId) => {
    setForm((prev) => {
      const exists = prev.teams.some((team) => team.teamId === teamId);
      return {
        ...prev,
        teams: exists
          ? prev.teams.filter((team) => team.teamId !== teamId)
          : [
              ...prev.teams,
              {
                teamId,
                position: prev.role === "team_lead" ? "lead" : "member",
              },
            ],
      };
    });
  };

  const updateTeamPosition = (teamId, position) => {
    setForm((prev) => ({
      ...prev,
      teams: prev.teams.map((team) =>
        team.teamId === teamId ? { ...team, position } : team,
      ),
    }));
  };

  const handleRoleChange = (role) => {
    setForm((prev) => ({
      ...prev,
      role,
      obTitle: role === "ob" ? prev.obTitle : "",
      teams: prev.teams.map((team) => ({
        ...team,
        position:
          role === "team_lead"
            ? team.position === "lead" || team.position === "colead"
              ? team.position
              : "lead"
            : "member",
      })),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setModalError("");
    if (!isFaculty) return setModalError("Only Faculty can manage users.");
    if (!form.name.trim() || !form.email.trim())
      return setModalError("Name and email are required.");
    if (!editingUser && form.password.length < 8)
      return setModalError("Password must be at least 8 characters.");
    if (
      form.role === "team_lead" &&
      !form.teams.some(
        (team) => team.position === "lead" || team.position === "colead",
      )
    ) {
      return setModalError(
        "A Team Lead must be assigned as Lead or Co-lead to at least one team.",
      );
    }

    const payload = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      role: form.role,
      teams: form.teams.map(({ teamId, position }) => ({ teamId, position })),
    };
    if (form.role === "ob") payload.obTitle = form.obTitle.trim();
    if (form.password.trim()) payload.password = form.password;

    setSaving(true);
    try {
      if (editingUser) {
        const changed = {};
        for (const key of [
          "name",
          "email",
          "role",
          "obTitle",
          "teams",
          "password",
        ]) {
          if (key === "password" && !payload.password) continue;
          if (key === "obTitle" && payload.role !== "ob") continue;
          const oldValue =
            key === "teams"
              ? (editingUser.teams || []).map(({ teamId, position }) => ({
                  teamId,
                  position,
                }))
              : key === "obTitle"
                ? editingUser.obTitle || ""
                : (editingUser[key] ?? "");
          const newValue =
            key === "teams"
              ? payload.teams
              : key === "obTitle"
                ? payload.obTitle || ""
                : payload[key];
          if (JSON.stringify(oldValue) !== JSON.stringify(newValue))
            changed[key] = newValue;
        }
        if (payload.role !== "ob" && editingUser.role === "ob")
          changed.role = payload.role;
        if (Object.keys(changed).length === 0) {
          setShowModal(false);
          setEditingUser(null);
          setForm({ ...EMPTY_FORM, teams: [] });
          return;
        }
        await apiFetch(`/api/v1/users/${editingUser.id}`, {
          method: "PATCH",
          body: JSON.stringify(changed),
        });
      } else {
        await apiFetch("/api/v1/users", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setShowModal(false);
      setEditingUser(null);
      setForm({ ...EMPTY_FORM, teams: [] });
      await loadData();
    } catch (err) {
      setModalError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const deleteUser = async (user) => {
    if (!isFaculty) return setError("Only Faculty can delete users.");
    if (
      !window.confirm(
        `Delete ${user.name}? This will disable their account and remove them from all teams.`,
      )
    )
      return;
    setDeletingId(user.id);
    setError("");
    try {
      await apiFetch(`/api/v1/users/${user.id}`, { method: "DELETE" });
      setUsers((prev) => prev.filter((item) => item.id !== user.id));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  if (currentUser?.role === "team_lead") {
    const totalMembers = teamMemberGroups.reduce(
      (total, team) => total + team.members.length,
      0,
    );

    return (
      <div
        className={`dashboard-page dashboard-minimal um-page ${
          theme === "dark" ? "dashboard-dark um-dark" : ""
        }`}
      >
        <div className="um-welcome">
          <div>
            <span className="um-kicker">TEAM WORKSPACE</span>
            <h1>Team Members Portal</h1>
            <p>View members of the teams you lead or co-lead.</p>
          </div>

          <button
            className="um-refresh"
            onClick={loadData}
            title="Refresh team members"
            disabled={loading}
          >
            <RefreshCw size={16} />
          </button>
        </div>

        {error && (
          <div className="um-feedback um-error" role="alert">
            {error}
            <button onClick={() => setError("")} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        )}

        {memberActionSuccess && (
          <div className="um-feedback um-success">
            {memberActionSuccess}
            <button onClick={() => setMemberActionSuccess("")}>
              <X size={14} />
            </button>
          </div>
        )}

        {memberActionError && (
          <div className="um-feedback um-error">
            {memberActionError}
            <button onClick={() => setMemberActionError("")}>
              <X size={14} />
            </button>
          </div>
        )}

        {loading ? (
          <section className="um-panel">
            <div className="um-empty">
              <LoaderCircle className="um-spin" size={24} />
              <strong>Loading team members...</strong>
            </div>
          </section>
        ) : teamMemberGroups.length === 0 ? (
          <section className="um-panel">
            <div className="um-empty">
              <Users size={26} />
              <strong>No teams assigned</strong>
              <span>You are not currently assigned as a Lead or Co-lead.</span>
            </div>
          </section>
        ) : (
          teamMemberGroups.map((team) => (
            <section className="um-panel" key={team.id}>
              <div className="um-panel-heading">
                <div>
                  <span className="um-eyebrow">YOUR TEAM</span>
                  <h2>{team.name}</h2>
                </div>
                <span className="um-role team-lead">
                  {team.members.length} Members
                </span>
                <button
                  className="um-primary-btn"
                  onClick={() => openAddMember(team)}
                >
                  <UserPlus size={15} />
                  Add Member
                </button>
              </div>

              <div className="um-table-wrap">
                <table className="um-table um-team-members-table">
                  <thead>
                    <tr>
                      <th>MEMBER</th>
                      <th>POSITION</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {team.members.length > 0 ? (
                      team.members.map((member) => (
                        <tr key={member.id}>
                          <td>
                            <div className="um-user">
                              <div className="um-avatar">
                                {initials(member.name)}
                              </div>
                              <div className="um-user-details">
                                <strong>{member.name}</strong>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="um-position-cell">
                              <span className={`um-position-label ${member.position || "member"}`}>
                                {{ member: "Member", lead: "Lead", colead: "Co-lead" }[member.position || "member"]}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="um-actions">
                              <button
                                type="button"
                                className="um-delete"
                                title={
                                  member.id === currentUser?.id
                                    ? "You cannot remove yourself"
                                    : member.position === "lead" || member.position === "colead"
                                      ? "Only Faculty/OB can remove Leads or Co-leads"
                                      : "Remove from team"
                                }
                                aria-label={`Remove ${member.name} from ${team.name}`}
                                disabled={
                                  removingMemberId === member.id ||
                                  member.id === currentUser?.id ||
                                  member.position === "lead" ||
                                  member.position === "colead"
                                }
                                onClick={() => handleRemoveMember(team, member)}
                              >
                                {removingMemberId === member.id ? (
                                  <LoaderCircle className="um-spin" size={15} />
                                ) : (
                                  <Trash2 size={15} />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="3" className="um-empty">
                          <strong>No members in this team yet.</strong>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ))
        )}

        {showAddMember && (
          <div
            className="um-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !memberActionLoading) {
                setShowAddMember(false);
              }
            }}
          >
            <div className="um-modal um-add-member-modal" role="dialog" aria-modal="true" aria-labelledby="um-add-member-title">
              <div className="um-modal-heading">
                <div>
                  <span className="um-eyebrow">TEAM MANAGEMENT</span>
                  <h2 id="um-add-member-title">Add Team Member</h2>
                  <p>Add a member to {selectedTeam?.name}</p>
                </div>
                <button type="button" className="um-close" onClick={() => setShowAddMember(false)} disabled={memberActionLoading} aria-label="Close">
                  <X size={18} />
                </button>
              </div>

              <div className="um-member-mode-switch">
                <button type="button" className={memberMode === "existing" ? "active" : ""} onClick={() => { setMemberMode("existing"); setMemberActionError(""); }} disabled={memberActionLoading}>
                  Existing User
                </button>
                <button type="button" className={memberMode === "new" ? "active" : ""} onClick={() => { setMemberMode("new"); setMemberActionError(""); }} disabled={memberActionLoading}>
                  Create New User
                </button>
              </div>

              {memberMode === "existing" ? (
                <div className="um-add-member-fields">
                  <label>
                    <span>Select User</span>
                    <select value={selectedUserId} disabled={memberActionLoading} onChange={(e) => setSelectedUserId(e.target.value)}>
                      <option value="">Choose an existing user</option>
                      {availableUsers
                        .filter((user) => !selectedTeam?.members.some((member) => member.id === user.id))
                        .map((user) => (
                          <option key={user.id} value={user.id}>
                            {user.name} · {roleLabel(user.role)}
                          </option>
                        ))}
                    </select>
                    <small>The selected user will be added with the Member position.</small>
                  </label>
                  {availableUsers.filter((user) => !selectedTeam?.members.some((member) => member.id === user.id)).length === 0 && (
                    <small>There are no available existing users to add.</small>
                  )}
                </div>
              ) : (
                <div className="um-add-member-fields">
                  <label>
                    <span>Full Name</span>
                    <input type="text" value={newMember.name} placeholder="Enter full name" disabled={memberActionLoading}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, name: e.target.value }))} />
                  </label>
                  <label>
                    <span>Email Address</span>
                    <input type="email" value={newMember.email} placeholder="Enter email address" disabled={memberActionLoading}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, email: e.target.value }))} />
                  </label>
                  <label>
                    <span>Password</span>
                    <input type="password" value={newMember.password} placeholder="At least 8 characters" disabled={memberActionLoading}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, password: e.target.value }))} />
                    <small>A new Member account will be created and assigned to this team.</small>
                  </label>
                </div>
              )}

              <div className="um-member-fixed-position">
                <span>Team Position</span>
                <strong>Member</strong>
              </div>

              {memberActionError && <div className="um-feedback um-error" role="alert">{memberActionError}</div>}

              <div className="um-modal-actions">
                <button type="button" className="um-cancel" onClick={() => setShowAddMember(false)} disabled={memberActionLoading}>Cancel</button>
                <button
                  type="button"
                  className="um-primary-btn"
                  disabled={memberActionLoading || (memberMode === "existing" && !selectedUserId) || (memberMode === "new" && (!newMember.name.trim() || !newMember.email.trim() || !newMember.password))}
                  onClick={memberMode === "existing" ? handleAddMember : handleCreateAndAddMember}
                >
                  {memberActionLoading ? (memberMode === "existing" ? "Adding..." : "Creating...") : (memberMode === "existing" ? "Add Member" : "Create & Add")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`dashboard-page dashboard-minimal um-page ${theme === "dark" ? "dashboard-dark um-dark" : ""}`}
    >
      <div className="um-welcome">
        <div>
          <span className="um-kicker">FACULTY WORKSPACE</span>
          <h1>Management Portal</h1>
          <p>Manage TechSpace members, roles and team assignments.</p>
        </div>
        {isFaculty && (
          <button className="um-primary-btn" onClick={openAddModal}>
            <UserPlus size={16} />
            Add New User
          </button>
        )}
      </div>

      {error && (
        <div className="um-feedback um-error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      <section className="um-stats">
        <div className="um-stat-card">
          <div className="um-stat-icon blue">
            <Users size={18} />
          </div>
          <div>
            <span>Total Users</span>
            <strong>{users.length}</strong>
          </div>
        </div>
        <div className="um-stat-card">
          <div className="um-stat-icon purple">
            <ShieldCheck size={18} />
          </div>
          <div>
            <span>Faculty</span>
            <strong>{facultyCount}</strong>
          </div>
        </div>
        <div className="um-stat-card">
          <div className="um-stat-icon purple">
            <Crown size={18} />
          </div>
          <div>
            <span>Office Bearers</span>
            <strong>{obCount}</strong>
          </div>
        </div>
        <div className="um-stat-card">
          <div className="um-stat-icon teal">
            <UsersRound size={18} />
          </div>
          <div>
            <span>Team Leads</span>
            <strong>{teamLeadCount}</strong>
          </div>
        </div>
      </section>

      <section className="um-panel">
        <div className="um-panel-heading">
          <div>
            <span className="um-eyebrow">SOCIETY DIRECTORY</span>
            <h2>All Users</h2>
          </div>
          <div className="um-directory-controls">
            <div className="um-search">
              <Search size={16} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by name or email..."
              />
              {search && (
                <button onClick={() => setSearch("")} aria-label="Clear search">
                  <X size={15} />
                </button>
              )}
            </div>
            <div className="um-filter">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter users by role"
              >
                <option value="all">All Roles</option>
                {ROLE_OPTIONS.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </div>
            <button
              className="um-refresh"
              onClick={loadData}
              title="Refresh users"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        <div className="um-table-wrap">
          <table className="um-table">
            <thead>
              <tr>
                <th>USER</th>
                <th>ROLE</th>
                <th>TEAM ASSIGNMENT</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="4" className="um-empty">
                    <LoaderCircle className="um-spin" size={24} />
                    <strong>Loading users...</strong>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="um-user">
                        <div className="um-avatar">{initials(user.name)}</div>
                        <div className="um-user-details">
                          <strong>{user.name}</strong>
                          <span>{user.email}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`um-role ${roleClass(user.role)}`}>
                        {roleLabel(user.role)}
                      </span>
                      {user.role === "ob" && user.obTitle && (
                        <div className="um-user-subtitle">{user.obTitle}</div>
                      )}
                    </td>
                    <td>
                      <div className="um-teams">
                        {user.teams?.length ? (
                          user.teams.map((team) => (
                            <span key={team.teamId}>
                              {team.teamName}
                              {team.position && team.position !== "member"
                                ? ` · ${team.position === "colead" ? "Co-lead" : "Lead"}`
                                : ""}
                            </span>
                          ))
                        ) : (
                          <span className="um-no-team">Not assigned</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="um-actions">
                        {isFaculty && (
                          <>
                            <button
                              title="Edit user"
                              onClick={() => openEditModal(user)}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              title="Delete user"
                              className="um-delete"
                              disabled={deletingId === user.id}
                              onClick={() => deleteUser(user)}
                            >
                              {deletingId === user.id ? (
                                <LoaderCircle className="um-spin" size={15} />
                              ) : (
                                <Trash2 size={15} />
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
              {!loading && filteredUsers.length === 0 && (
                <tr>
                  <td colSpan="4" className="um-empty">
                    <UserRound size={26} />
                    <strong>No users found</strong>
                    <span>Try changing your search or role filter.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="um-table-footer">
          Showing {filteredUsers.length} of {users.length} users
          {!isFaculty && currentUser && " · View only access"}
        </div>
      </section>

      <TeamManagement
        teams={teams}
        isFaculty={isFaculty}
        onRefresh={loadData}
      />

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
                <span className="um-eyebrow">USER DETAILS</span>
                <h2>{editingUser ? "Edit User" : "Add New User"}</h2>
                <p>
                  {editingUser
                    ? "Update the user's information and assignments."
                    : "Create a new TechSpace user account."}
                </p>
              </div>
              <button className="um-close" onClick={closeModal} type="button">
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
                Full Name
                <input
                  required
                  maxLength={100}
                  value={form.name}
                  placeholder="Enter full name"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </label>
              <label>
                Email Address
                <input
                  required
                  type="email"
                  value={form.email}
                  placeholder="Enter email address"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                />
              </label>
              <label>
                {editingUser ? "New Password (optional)" : "Password"}
                <input
                  type="password"
                  required={!editingUser}
                  minLength={8}
                  maxLength={100}
                  value={form.password}
                  placeholder={
                    editingUser
                      ? "Leave blank to keep current password"
                      : "At least 8 characters"
                  }
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, password: e.target.value }))
                  }
                />
              </label>
              <label>
                User Role
                <select
                  value={form.role}
                  onChange={(e) => handleRoleChange(e.target.value)}
                >
                  {ROLE_OPTIONS.map((role) => (
                    <option key={role.value} value={role.value}>
                      {role.label}
                    </option>
                  ))}
                </select>
              </label>
              {form.role === "ob" && (
                <label>
                  Office Bearer Title
                  <input
                    maxLength={100}
                    value={form.obTitle}
                    placeholder="e.g. President"
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, obTitle: e.target.value }))
                    }
                  />
                </label>
              )}
              <div className="um-form-label">Assign Teams</div>
              <div className="um-team-options">
                {teams.map((team) => {
                  const assignment = form.teams.find(
                    (item) => item.teamId === team.id,
                  );
                  return (
                    <div className="um-team-option-wrap" key={team.id}>
                      <label className="um-team-option">
                        <input
                          type="checkbox"
                          checked={Boolean(assignment)}
                          onChange={() => toggleTeam(team.id)}
                        />
                        {team.name}
                      </label>
                      {assignment && (
                        <select
                          className="um-team-position"
                          aria-label={`${team.name} position`}
                          value={assignment.position}
                          onChange={(e) =>
                            updateTeamPosition(team.id, e.target.value)
                          }
                        >
                          <option value="member">Member</option>
                          {form.role === "team_lead" && (
                            <>
                              <option value="lead">Lead</option>
                              <option value="colead">Co-lead</option>
                            </>
                          )}
                        </select>
                      )}
                    </div>
                  );
                })}
                {teams.length === 0 && (
                  <span className="um-no-team">No teams available.</span>
                )}
              </div>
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
                      <LoaderCircle className="um-spin" size={15} /> Saving...
                    </>
                  ) : editingUser ? (
                    "Save Changes"
                  ) : (
                    "Create User"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
