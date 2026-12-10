import React, { useState } from "react";
import { Input } from "@/components/ui/input";

export default function InterestExclusions({ options, selected, onChange, disabled }) {
  const [search, setSearch] = useState("");
  const toggle = tag => onChange(selected.includes(tag) ? selected.filter(t => t !== tag) : [...selected, tag]);
  const visible = options.filter(tag => tag.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-3">
    <Input aria-label="Search interests to hide" placeholder="Search interests…" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="flex flex-wrap gap-2 max-h-64 overflow-y-auto" aria-label="Interests to exclude">
      {visible.map(tag => <button type="button" key={tag} disabled={disabled} aria-pressed={selected.includes(tag)} onClick={() => toggle(tag)}
        className={`rounded-full border px-3 py-2 text-xs font-body disabled:opacity-50 ${selected.includes(tag) ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground border-border"}`}>
        {tag}
      </button>)}
      {!visible.length && <p className="text-sm text-muted-foreground">No matching interests.</p>}
    </div>
    <p className="text-xs text-muted-foreground">{selected.length} selected</p>
  </div>;
}
