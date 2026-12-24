"use client";

import { useRouter } from "next/router";
import { useState } from "react";
import { toast } from "sonner";
import { Key, SpinnerGap, Trash, UserPlus, X } from "@phosphor-icons/react";
import AdminShell, { personaLabel, useAdmin } from "@/components/admin/AdminShell";
import { ConfirmDialog, ErrorNote, LoadingRows, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldBase } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminFetch, timeAgo, useAdminData } from "@/lib/admin-api";
import { cn } from "@/lib/utils";

const field = cn(fieldBase, "h-10 text-sm");
const PERSONA_HINT = {
  sales: "Adds leads and follows their progress",
  ops_l1: "Picks up new leads, forwards to L2",
  ops_l2: "Works leads forwarded by L1",
  hr: "Runs careers and manages sales and operations accounts",
};
// Accounts HR may manage; mirrors HR_MANAGED in server/admin/personas.js.
const HR_MANAGED = ["sales", "ops_l1", "ops_l2"];
// Sections are picked from the sidebar (?tab=); keep ids in sync with TEAM_LINKS in AdminShell.
const TABS = [
  { id: "sales", label: "Sales", personas: ["sales"], add: "Add sales executive", hint: "Add leads and follow their progress." },
  { id: "ops", label: "Operations", personas: ["ops_l1", "ops_l2"], add: "Add to operations", hint: "L1 picks up new leads and forwards them to L2." },
  { id: "hr", label: "HR", personas: ["hr"], add: "Add HR member", hint: "Run careers and manage the sales and operations staff assigned to them (pick an HR owner on each person). No access to leads.", adminOnly: true },
  { id: "admins", label: "Admins", add: "Add admin", hint: "Full access: every lead, customers, exports and this page.", adminOnly: true },
];

// Mirrors staffEmail() in server/admin/personas.js; the server adds a number if the address is taken.
function emailPreview(config, name, persona) {
  const p = config.personas?.find((x) => x.id === persona);
  if (!p || !name.trim()) return null;
  const first = name.trim().split(/\s+/)[0].normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "") || "staff";
  return `${first}.${p.emailTag}@${config.emailDomain}`;
}

function Field({ label, className, ...props }) {
  return (
    <label className={cn("grid gap-1.5 text-sm font-medium", className)}>
      {label}
      {props.type === "password" ? <PasswordInput aria-label={label} {...props} className="h-10 text-sm" /> : <input className={field} {...props} />}
    </label>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

function AddEmployee({ personas, onAdded }) {
  const { config } = useAdmin();
  const options = (config.personas || []).filter((p) => personas.includes(p.id));
  const blank = { name: "", persona: personas.length === 1 ? personas[0] : "", mobile: "", employeeId: "", password: "" };
  const [v, setV] = useState(blank);
  const [created, setCreated] = useState(null);
  const [busy, run] = useSubmit();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const preview = emailPreview(config, v.name, v.persona);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.persona) return toast.error("Choose a level.");
        run(async () => {
          const res = await adminFetch("admin/employees", { method: "POST", body: v });
          toast.success(`${v.name} can now sign in as ${res.data.email}`);
          setCreated({ name: v.name, email: res.data.email });
          setV(blank);
          onAdded();
        });
      }}
      className="grid gap-4 sm:grid-cols-2"
    >
      {options.length > 1 && (
        <fieldset className="grid gap-1.5 sm:col-span-2">
          <legend className="mb-1.5 text-sm font-medium">Level</legend>
          <div role="radiogroup" aria-label="Level" className="grid gap-2 sm:grid-cols-2">
            {options.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={v.persona === p.id}
                onClick={() => setV({ ...v, persona: p.id })}
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-[3px] focus-visible:ring-brand/25 focus-visible:outline-none",
                  v.persona === p.id ? "border-brand bg-brand-soft" : "border-border hover:border-foreground/20"
                )}
              >
                <span className="block text-sm font-medium">{p.label}</span>
                <span className="block text-xs text-muted-foreground">{PERSONA_HINT[p.id]}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Full name" required value={v.name} onChange={set("name")} autoComplete="off" />
      <div className="grid gap-1.5 text-sm font-medium">
        Sign-in email
        <p className={cn(field, "flex items-center truncate bg-secondary/60", !preview && "text-muted-foreground")} aria-live="polite">
          {preview || "Enter a name"}
        </p>
      </div>
      <Field label="Mobile" type="tel" required value={v.mobile} onChange={set("mobile")} autoComplete="off" />
      <Field label="Employee ID" required value={v.employeeId} onChange={set("employeeId")} placeholder="PBZ-003" autoComplete="off" />
      <Field label="Temporary password" type="password" copyable required minLength={8} value={v.password} onChange={set("password")} autoComplete="new-password" />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy ? <SpinnerGap className="animate-spin" /> : <UserPlus />} Add employee
        </Button>
        {created && (
          <p className="text-sm text-muted-foreground">
            {created.name} signs in as <span className="font-medium text-foreground select-all">{created.email}</span>
          </p>
        )}
      </div>
    </form>
  );
}

function AddAdmin({ onAdded }) {
  const blank = { admin_Name: "", admin_Email: "", password: "" };
  const [v, setV] = useState(blank);
  const [busy, run] = useSubmit();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.password.length < 8) return toast.error("Use a password of at least 8 characters.");
        run(async () => {
          await adminFetch("createAdmin", { method: "POST", body: v });
          toast.success(`${v.admin_Name} is now an admin`);
          setV(blank);
          onAdded();
        });
      }}
      className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
    >
      <Field label="Name" required value={v.admin_Name} onChange={(e) => setV({ ...v, admin_Name: e.target.value })} autoComplete="off" />
      <Field label="Email" type="email" required value={v.admin_Email} onChange={(e) => setV({ ...v, admin_Email: e.target.value })} autoComplete="off" />
      <Field label="Password" type="password" copyable required value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} autoComplete="new-password" />
      <Button type="submit" disabled={busy}>
        {busy ? <SpinnerGap className="animate-spin" /> : <UserPlus />} Add admin
      </Button>
    </form>
  );
}

function EmployeeList({ list, groups, reload, hrStaff = [], managedCount }) {
  const { config, isAdmin } = useAdmin();
  const roleOptions = (config.personas || []).filter((p) => isAdmin || HR_MANAGED.includes(p.id));
  const [removing, setRemoving] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [password, setPassword] = useState("");
  const [busy, run] = useSubmit();
  const sections = groups ? groups.map((id) => [personaLabel(config, id), list.filter((e) => e.persona === id)]) : [[null, list]];

  const changeRole = (e, persona) =>
    run(async () => {
      await adminFetch(`admin/employees/${e._id}`, { method: "PUT", body: { persona } });
      toast.success(`${e.name} is now ${personaLabel(config, persona)}`);
      reload();
    });

  const changeHr = (e, hrOwner) =>
    run(async () => {
      await adminFetch(`admin/employees/${e._id}/hr`, { method: "PUT", body: { hrOwner } });
      const owner = hrStaff.find((h) => h._id === hrOwner);
      toast.success(owner ? `${e.name} is now managed by ${owner.name}` : `${e.name} has no HR owner`);
      reload();
    });

  return (
    <>
      {sections.map(([title, items]) => (
        <section key={title || "all"}>
          {title && (
            <h3 className="flex items-center justify-between border-b border-border bg-secondary/40 px-5 py-2 text-xs font-medium text-muted-foreground">
              {title}
              <span className="tabular-nums">{items.length}</span>
            </h3>
          )}
          {items.length === 0 ? (
            <p className="px-5 py-6 text-center text-sm text-muted-foreground">Nobody here yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((e) => (
                <li key={e._id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{e.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[e.employeeId, e.email, e.mobile].filter(Boolean).join(", ")}</span>
                  </span>
                  {e.persona !== "hr" ? (
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {e.persona === "sales" ? `${e.added} added, ${e.addedWon} converted` : `${e.active} active, ${e.won} won`}
                    </span>
                  ) : (
                    managedCount && <span className="text-xs tabular-nums text-muted-foreground">Manages {managedCount(e._id)}</span>
                  )}
                  {isAdmin && e.persona !== "hr" && (
                    <Select value={e.hrOwner || "none"} disabled={busy} onValueChange={(next) => changeHr(e, next === "none" ? null : next)}>
                      <SelectTrigger size="sm" aria-label={`HR owner for ${e.name}`} className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="none">No HR owner</SelectItem>
                        {hrStaff.map((h) => (
                          <SelectItem key={h._id} value={h._id}>
                            HR: {h.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Select value={e.persona} disabled={busy} onValueChange={(next) => next !== e.persona && changeRole(e, next)}>
                    <SelectTrigger size="sm" aria-label={`Change ${e.name}'s role`} className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {roleOptions.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex gap-1">
                    <Button size="icon-sm" variant="ghost" aria-label={`Reset ${e.name}'s password`} onClick={() => setResetting(e)}>
                      <Key />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${e.name}`} className="text-muted-foreground hover:text-destructive" onClick={() => setRemoving(e)}>
                      <Trash />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name}?`}
        body="They won't be able to sign in. Their open leads go back to the unassigned pool; notes stay."
        confirmLabel="Remove"
        busy={busy}
        onConfirm={() =>
          run(async () => {
            await adminFetch(`admin/employees/${removing._id}`, { method: "DELETE" });
            toast.success(`${removing.name} removed`);
            setRemoving(null);
            reload();
          })
        }
        onClose={() => setRemoving(null)}
      />

      <Dialog
        open={Boolean(resetting)}
        onOpenChange={(next) => {
          if (!next) {
            setResetting(null);
            setPassword("");
          }
        }}
      >
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await adminFetch(`admin/employees/${resetting._id}/password`, { method: "PUT", body: { password } });
                toast.success("Password reset. Share it with them privately.");
                setResetting(null);
                setPassword("");
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Reset {resetting?.name}'s password</DialogTitle>
              <DialogDescription>They'll use the new password next time they sign in.</DialogDescription>
            </DialogHeader>
            <Field label="New password" type="password" copyable required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setResetting(null);
                  setPassword("");
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy && <SpinnerGap className="animate-spin" />} Reset password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function AdminList({ list, reload }) {
  const { staff } = useAdmin();
  const [target, setTarget] = useState(null);
  const [busy, run] = useSubmit();

  return (
    <>
      <ul className="divide-y divide-border">
        {list.map((a) => {
          const me = String(a._id) === staff.id;
          return (
            <li key={a._id} className="flex items-center gap-4 px-5 py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {a.admin_Name} {me && <span className="font-normal text-muted-foreground">(you)</span>}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{a.admin_Email}</span>
              </span>
              <span className="hidden text-xs text-muted-foreground sm:block">Added {timeAgo(a.createdAt)}</span>
              {!me && (
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${a.admin_Name}`} className="text-muted-foreground hover:text-destructive" onClick={() => setTarget(a)}>
                  <Trash />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={Boolean(target)}
        title={`Remove ${target?.admin_Name}?`}
        body="They won't be able to sign in any more. Their notes on leads stay."
        confirmLabel="Remove"
        busy={busy}
        onConfirm={() =>
          run(async () => {
            await adminFetch(`admin/admins/${target._id}`, { method: "DELETE" });
            toast.success(`${target.admin_Name} removed`);
            setTarget(null);
            reload();
          })
        }
        onClose={() => setTarget(null)}
      />
    </>
  );
}

function Members({ tab }) {
  const { isAdmin } = useAdmin();
  const employees = useAdminData("admin/employees");
  const admins = useAdminData(isAdmin ? "admin/admins" : null);
  const [adding, setAdding] = useState(null);
  const staffList = employees.data?.data || [];
  const adminList = admins.data?.data || [];
  const current = tab.id === "admins" ? admins : employees;
  const members = tab.personas ? staffList.filter((e) => tab.personas.includes(e.persona)) : adminList;
  const open = adding === tab.id;

  return (
    <Panel
      title={`${tab.label} (${members.length})`}
      description={tab.hint}
      actions={
        <Button size="sm" variant={open ? "ghost" : "outline"} onClick={() => setAdding(open ? null : tab.id)}>
          {open ? <X /> : <UserPlus />} {open ? "Close" : tab.add}
        </Button>
      }
      bodyClassName="p-0"
    >
      {open && (
        <div className="border-y border-border bg-secondary/30 p-5">
          {tab.personas ? <AddEmployee key={tab.id} personas={tab.personas} onAdded={employees.reload} /> : <AddAdmin onAdded={admins.reload} />}
        </div>
      )}
      <ErrorNote error={current.error} onRetry={current.reload} />
      {current.loading && !current.data ? (
        <LoadingRows rows={3} />
      ) : members.length === 0 && tab.id !== "ops" ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">Nobody here yet. Use {tab.add.toLowerCase()} above.</p>
      ) : tab.personas ? (
        <EmployeeList
          list={members}
          groups={tab.personas.length > 1 ? tab.personas : null}
          reload={employees.reload}
          hrStaff={staffList.filter((e) => e.persona === "hr")}
          managedCount={(id) => staffList.filter((e) => e.hrOwner === id).length}
        />
      ) : (
        <AdminList list={members} reload={admins.reload} />
      )}
    </Panel>
  );
}

function MyAccount() {
  const { staff, isAdmin, config } = useAdmin();
  const [v, setV] = useState({ current: "", next: "", confirm: "" });
  const [changing, setChanging] = useState(false);
  const [busy, run] = useSubmit();
  return (
    <Panel title="Your account">
      <dl className="mb-6 grid gap-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="font-medium">{staff.name}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="truncate font-medium">{staff.email}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Role</dt>
          <dd className="font-medium">
            {staff.platform ? "Platform manager" : isAdmin ? "Admin" : [personaLabel(config, staff.persona) || staff.title, staff.employeeId].filter(Boolean).join(", ")}
          </dd>
        </div>
      </dl>
      {staff.platform ? (
        <p className="border-t border-border pt-5 text-sm text-muted-foreground">Developer account. Its username and password come from PLATFORM_MANAGER_USERNAME and PLATFORM_MANAGER_PASSWORD.</p>
      ) : !changing ? (
        <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
          <Key /> Change password
        </Button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (v.next !== v.confirm) return toast.error("The new passwords don't match.");
            run(async () => {
              await adminFetch("admin/me/password", { method: "PUT", body: { current: v.current, next: v.next } });
              toast.success("Password updated");
              setV({ current: "", next: "", confirm: "" });
              setChanging(false);
            });
          }}
          className="grid gap-4 border-t border-border pt-5"
        >
          <Field label="Current password" type="password" required value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} autoComplete="current-password" />
          <Field label="New password" type="password" required minLength={8} value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} autoComplete="new-password" />
          <Field label="Repeat new password" type="password" required value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} autoComplete="new-password" />
          <div className="flex gap-2">
            <Button type="submit" variant="outline" disabled={busy}>
              {busy && <SpinnerGap className="animate-spin" />} Update password
            </Button>
            <Button type="button" variant="ghost" onClick={() => setChanging(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

function Team() {
  const { isAdmin, isHr } = useAdmin();
  const router = useRouter();
  const tabs = TABS.filter((t) => isAdmin || !t.adminOnly);
  const tab = (isAdmin || isHr) && router.query.tab !== "account" ? tabs.find((t) => t.id === router.query.tab) || tabs[0] : null;
  return (
    <>
      <PageHeader
        title={tab ? "Team" : "My account"}
        description={
          !tab ? "Your details and password." : isAdmin ? "Admins manage everything. Employees work the leads you share with them." : "The sales and operations staff assigned to you. People you add are assigned to you."
        }
      />
      {tab ? (
        <Members tab={tab} />
      ) : (
        <div className="max-w-xl">
          <MyAccount />
        </div>
      )}
    </>
  );
}

export default function TeamPage() {
  return (
    <AdminShell title="Team">
      <Team />
    </AdminShell>
  );
}
