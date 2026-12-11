import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { normalizeInterestTags } from "@/lib/interestTags";

export default function InterestRolePicker({ selected, roles, onChange, access, loading }) {
  const [editing, setEditing] = useState(null);
  const tags = normalizeInterestTags(selected).filter(tag => access?.role_tags?.includes(tag));
  const names = { giving: "Giving", receiving: "Receiving", both: "Both" };
  const choose = role => {
    onChange([...roles.filter(item => item.tag !== editing), ...(role ? [{ tag: editing, role }] : [])]);
    setEditing(null);
  };
  if (loading) return <p className="text-xs text-muted-foreground">Loading Unleashed options…</p>;
  if (!tags.length && !roles.length) return null;
  return <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-3">
    <h3 className="font-heading text-sm font-semibold">Interest roles <span className="text-xs text-primary">· Unleashed</span></h3>
    {!access?.active ? <>
      <p className="text-xs text-muted-foreground">Add optional Giving, Receiving, or Both details with Stinkrz Unleashed. Saved details are hidden while access is inactive.</p>
      {!!roles.length && <Button type="button" variant="outline" size="sm" onClick={() => onChange([])}>Clear saved role details</Button>}
    </> : <>
      <p className="text-xs text-muted-foreground">Tap a selected interest to add a role. Optional, and separate from your position or dynamic. Save your profile to apply changes.</p>
      <div className="flex flex-wrap gap-2">
        {tags.map(tag => {
          const role = roles.find(item => item.tag === tag)?.role;
          return <button key={tag} type="button" aria-expanded={editing === tag} onClick={() => setEditing(editing === tag ? null : tag)} className="rounded-full border border-primary/30 px-3 py-2 text-xs font-body hover:bg-primary/10">
            {tag}{names[role] ? ` · ${names[role]}` : " · Add role"}
          </button>;
        })}
      </div>
      {tags.includes(editing) && <div role="group" aria-label={`Role for ${editing}`} className="rounded-lg bg-background p-3 space-y-2">
        <p className="text-xs font-semibold">{editing}</p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(names).map(([role, label]) => <Button key={role} type="button" size="sm" variant="outline" aria-pressed={roles.some(item => item.tag === editing && item.role === role)} onClick={() => choose(role)}>{label}</Button>)}
          <Button type="button" size="sm" variant="ghost" onClick={() => choose(null)}>No role</Button>
        </div>
      </div>}
    </>}
  </div>;
}
