import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type LaborMarketSummary, type ApiResponse } from '../lib/api.js';

export function useLaborMarket(cityId: string, enabled = true) {
  const query = useQuery<ApiResponse<LaborMarketSummary | null>>({
    queryKey: ['labor-market', cityId],
    queryFn: ({ signal }) => api.getLaborMarket(cityId, signal),
    enabled,
    refetchInterval: 60 * 60 * 1000,         // 1 hour
    refetchIntervalInBackground: false,
    staleTime: 30 * 60 * 1000,               // 30 min
    gcTime: 24 * 60 * 60 * 1000,             // 24 hours
    retry: 2,
    placeholderData: keepPreviousData,
  });
  return { ...query, data: query.data?.data, fetchedAt: query.data?.fetchedAt ?? null };
}
