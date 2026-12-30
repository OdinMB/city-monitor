import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type BathingSpot, type ApiResponse } from '../lib/api.js';

/** `enabled` false for a city without bathing spots. */
export function useBathing(cityId: string, enabled = true) {
  const query = useQuery<ApiResponse<BathingSpot[]>>({
    queryKey: ['bathing', cityId],
    queryFn: ({ signal }) => api.getBathing(cityId, signal),
    enabled,
    refetchInterval: 24 * 60 * 60 * 1000,
    refetchIntervalInBackground: false,
    staleTime: 12 * 60 * 60 * 1000,
    gcTime: 48 * 60 * 60 * 1000,
    retry: 2,
    placeholderData: keepPreviousData,
  });
  return { ...query, data: query.data?.data, fetchedAt: query.data?.fetchedAt ?? null };
}
