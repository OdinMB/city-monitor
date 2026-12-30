import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type NinaWarning, type ApiResponse } from '../lib/api.js';

export function useNina(cityId: string) {
  const query = useQuery<ApiResponse<NinaWarning[]>>({
    queryKey: ['nina', cityId],
    queryFn: ({ signal }) => api.getNina(cityId, signal),
    refetchInterval: 5 * 60 * 1000,
    refetchIntervalInBackground: false,
    staleTime: 2 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 2,
    placeholderData: keepPreviousData,
  });
  return { ...query, data: query.data?.data, fetchedAt: query.data?.fetchedAt ?? null };
}
