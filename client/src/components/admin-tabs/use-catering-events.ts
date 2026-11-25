import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { cateringEventInputSchema, type CateringEvent } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";

export type CateringInput = z.infer<typeof cateringEventInputSchema>;
export const cateringQueryKey = ["/api/catering-events"] as const;
export const isCateringUnauthorized = (error: unknown) =>
  error instanceof Error && error.message.startsWith("401:");

export function useCateringEvents() {
  const cache = useQueryClient();
  const events = useQuery<CateringEvent[]>({
    queryKey: cateringQueryKey,
    queryFn: async () => (await apiRequest("GET", "/api/catering-events")).json(),
    retry: (count, error) => !isCateringUnauthorized(error) && count < 2,
  });
  const refresh = () => cache.invalidateQueries({ queryKey: cateringQueryKey });
  const save = useMutation({
    mutationFn: async ({ id, data }: { id?: string; data: CateringInput }): Promise<CateringEvent> => {
      const response = await apiRequest(id ? "PUT" : "POST", id ? `/api/catering-events/${encodeURIComponent(id)}` : "/api/catering-events", data);
      return response.json();
    },
    retry: false,
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/catering-events/${encodeURIComponent(id)}`);
    },
    retry: false,
    onSuccess: refresh,
  });
  return { events, save, remove };
}
