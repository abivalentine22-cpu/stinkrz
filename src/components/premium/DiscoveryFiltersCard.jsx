import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import InterestExclusions from "./InterestExclusions";
import RoleExclusions from "./RoleExclusions";
import UnleashedBillingTest from "./UnleashedBillingTest";
import UnleashedMembership from "./UnleashedMembership";

export default function DiscoveryFiltersCard() {
  const { data, isPending, isError, refetch, save } = useDiscoveryPreferences();
  const [enabled, setEnabled] = useState(false);
  const [tags, setTags] = useState([]);
  const [roles, setRoles] = useState([]);
  useEffect(() => { if (data) { setEnabled(data.enabled); setTags(data.excluded_tags); setRoles(data.excluded_roles || []); } }, [data]);
  const dirty = !!data && (enabled !== data.enabled || JSON.stringify(tags) !== JSON.stringify(data.excluded_tags) || JSON.stringify(roles) !== JSON.stringify(data.excluded_roles || []));
  const disabled = !data?.active || save.isPending;
  return <section id="discovery-filters" className="bg-card border border-border rounded-2xl p-6 mb-5 space-y-4 scroll-mt-20">
    <div>
      <h2 className="font-heading font-semibold text-lg">Stinkrz Unleashed</h2>
      <p className="font-body text-sm text-muted-foreground">Private discovery filters</p>
    </div>
    <UnleashedMembership />
    {isPending ? <p role="status">Loading your filters…</p> : isError ? <div role="alert">
      <p>Your filters could not load.</p><Button variant="outline" onClick={() => refetch()}>Retry</Button>
    </div> : <>
      {data?.preview && <>
        <p className="text-xs text-primary">Owner preview is enabled for your account.</p>
        <details><summary className="cursor-pointer text-sm font-semibold">Owner test tools</summary><UnleashedBillingTest /></details>
      </>}
      {!data?.active && <p className="text-sm text-muted-foreground">{data?.enabled ? "Your filters are paused. Your choices are saved for when Unleashed is active." : "Activate Stinkrz Unleashed to use private discovery filters."}</p>}
      <p className="text-sm font-body">Hide profiles with selected interests from the map and Whiffs lists. Only interests people have listed can be matched. Your choices stay private, and existing conversations remain accessible.</p>
      <label className="flex items-center gap-3 text-sm font-body">
        <input type="checkbox" checked={enabled} disabled={disabled} onChange={e => setEnabled(e.target.checked)} /> Enable discovery filters
      </label>
      <h3 className="font-heading text-sm font-semibold">Hide profiles with…</h3>
      <InterestExclusions options={data?.available_tags || []} selected={tags} onChange={setTags} disabled={disabled} />
      <RoleExclusions options={data?.role_tags || []} selected={roles} onChange={setRoles} disabled={disabled} wholeInterests={tags} />
      {save.isError && <p role="alert" className="text-sm text-destructive">Filters could not be saved. Please reload your settings and try again.</p>}
      {save.isSuccess && !dirty && <p role="status" className="text-sm text-primary">Filters saved.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={disabled || !dirty} onClick={() => save.mutate({ enabled, excluded_tags: tags, excluded_roles: roles })}>{save.isPending ? "Saving…" : "Save discovery filters"}</Button>
        <Button type="button" variant="outline" disabled={disabled || (!tags.length && !roles.length)} onClick={() => { setTags([]); setRoles([]); }}>Clear choices</Button>
      </div>
    </>}
  </section>;
}
