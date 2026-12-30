import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type TrafficIncident, type ApiResponse } from '../lib/api.js';

export function useTrafficIncidents(cityId: string) {
  const query = useQuery<ApiResponse<TrafficIncident[]>>({
    queryKey: ['traffic', cityId],
    queryFn: ({ signal }) => api.getTraffic(cityId, signal),
    refetchInterval: 5 * 60 * 1000,
    refetchIntervalInBackground: false,
    staleTime: 2 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: 2,
    placeholderData: keepPreviousData,
  });
  return { ...query, data: query.data?.data, fetchedAt: query.data?.fetchedAt ?? null };
}
