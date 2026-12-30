import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type WaterLevelData, type ApiResponse } from '../lib/api.js';

export function useWaterLevels(cityId: string) {
  const query = useQuery<ApiResponse<WaterLevelData>>({
    queryKey: ['water-levels', cityId],
    queryFn: ({ signal }) => api.getWaterLevels(cityId, signal),
    refetchInterval: 15 * 60 * 1000,
    refetchIntervalInBackground: false,
    staleTime: 5 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 2,
    placeholderData: keepPreviousData,
  });
  return { ...query, data: query.data?.data, fetchedAt: query.data?.fetchedAt ?? null };
}
