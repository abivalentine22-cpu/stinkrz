import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";

export function useDiscoveryPreferences() {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["discovery-preferences", user?.id];
  const invoke = async (action, data = {}) => {
    const response = await base44.functions.invoke("secureEntities", { entity: "ScentProfile", action, data });
    if (response.data?.error) throw new Error(response.data.error);
    return response.data.result;
  };
  const query = useQuery({
    queryKey: key, enabled: !!user?.id,
    queryFn: () => invoke("discoveryPreferences"),
    staleTime: 30000, refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: (/** @type {{enabled: boolean, excluded_tags: string[], excluded_roles?: {tag: string, role: string}[]}} */ data) => invoke("saveDiscoveryPreferences", data),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      client.invalidateQueries({ queryKey: ["discovery-profiles"] });
    },
  });
  return { ...query, save };
}
