import React, { useState } from "react";

export default function RoleExclusions({ options, selected, onChange, disabled, wholeInterests }) {
  const [interest, setInterest] = useState("");
  const labels = { giving: "Giving", receiving: "Receiving", both: "Both" };
  const contains = (tag, role) => selected.some(item => item.tag === tag && item.role === role);
  const remove = (tag, role) => onChange(selected.filter(item => item.tag !== tag || item.role !== role));
  const toggle = role => contains(interest, role) ? remove(interest, role) : onChange([...selected, { tag: interest, role }]);
  return <details className="rounded-xl border border-border p-3">
    <summary className="cursor-pointer text-sm font-semibold">Hide specific roles{selected.length ? ` · ${selected.length}` : ""}</summary>
    <div className="space-y-3 mt-3">
      <p className="text-xs text-muted-foreground">Match the role shown on a profile. Both is a separate choice; select it too if you want to hide it. Profiles with no listed role stay visible.</p>
      <label className="block text-xs font-body space-y-1">
        <span>Choose an interest</span>
        <select value={interest} disabled={disabled} onChange={e => setInterest(e.target.value)} className="w-full rounded-lg border border-border bg-background p-2 text-foreground">
          <option value="">Select an interest…</option>
          {options.map(tag => <option key={tag} value={tag}>{tag}</option>)}
        </select>
      </label>
      {interest && (wholeInterests.includes(interest) ? <p className="text-xs text-muted-foreground">This interest is already hidden in full.</p> : <div role="group" aria-label={`Hide listed roles for ${interest}`} className="flex flex-wrap gap-2">
        {Object.entries(labels).map(([role, label]) => <button key={role} type="button" disabled={disabled} aria-pressed={contains(interest, role)} onClick={() => toggle(role)}
          className={`rounded-full border px-3 py-2 text-xs disabled:opacity-50 ${contains(interest, role) ? "bg-primary text-primary-foreground border-primary" : "border-border bg-card text-foreground"}`}>{label}</button>)}
      </div>)}
      {!!selected.length && <div className="flex flex-wrap gap-2" aria-label="Selected role exclusions">
        {selected.map(item => <button key={`${item.tag}:${item.role}`} type="button" disabled={disabled} onClick={() => remove(item.tag, item.role)} aria-label={`Remove exclusion for ${item.tag}, ${labels[item.role]}`} className="rounded-full border border-primary/30 px-3 py-2 text-xs disabled:opacity-50">
          {item.tag} · {labels[item.role]} ×
        </button>)}
      </div>}
      <p className="text-xs text-muted-foreground">Use Save discovery filters to apply changes.</p>
    </div>
  </details>;
}
