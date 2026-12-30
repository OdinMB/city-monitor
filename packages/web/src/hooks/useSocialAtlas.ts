import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api, type ApiResponse } from '../lib/api.js';

export function useSocialAtlas(cityId: string, enabled: boolean) {
  const query = useQuery<ApiResponse<GeoJSON.FeatureCollection | null>>({
    queryKey: ['social-atlas', cityId],
    queryFn: ({ signal }) => api.getSocialAtlas(cityId, signal),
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
