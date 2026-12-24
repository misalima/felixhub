import { useQuery } from "@tanstack/react-query";
import { CouncilFetchError, councilFetch } from "@/lib/class-council/client";
import type { CouncilPageData } from "@/services/server/classCouncilService";
import type { ClosingMonitoringResponse } from "@/types/closing-monitoring";

const COUNCIL_CACHE_TIME = 30 * 60 * 1000;

function shouldRetryCouncilQuery(failureCount: number, error: Error) {
  if (error instanceof CouncilFetchError && error.status && error.status >= 400 && error.status < 500 && error.status !== 408) {
    return false;
  }
  return failureCount < 1;
}

export const classCouncilQueryKeys = {
  all: ["class-councils"] as const,
  list: () => [...classCouncilQueryKeys.all, "list"] as const,
  council: (councilId: string) => [...classCouncilQueryKeys.all, "detail", councilId] as const,
  overview: (councilId: string) => [...classCouncilQueryKeys.council(councilId), "overview"] as const,
  workspace: (councilId: string, classId: string) => [...classCouncilQueryKeys.council(councilId), "class", classId] as const,
  monitoring: (councilId: string) => [...classCouncilQueryKeys.council(councilId), "monitoring"] as const,
};

export function useClassCouncils<T>() {
  return useQuery({
    queryKey: classCouncilQueryKeys.list(),
    queryFn: ({ signal }) => councilFetch<T>("/api/class-councils", { signal }),
    gcTime: COUNCIL_CACHE_TIME,
    retry: shouldRetryCouncilQuery,
  });
}

export function useClassCouncil(councilId: string) {
  return useQuery({
    queryKey: classCouncilQueryKeys.overview(councilId),
    queryFn: ({ signal }) => councilFetch<CouncilPageData>(`/api/class-councils/${councilId}?view=page`, { signal }),
    enabled: Boolean(councilId),
    gcTime: COUNCIL_CACHE_TIME,
    retry: shouldRetryCouncilQuery,
  });
}

export function useClassCouncilWorkspace<T>(councilId: string, classId: string) {
  return useQuery({
    queryKey: classCouncilQueryKeys.workspace(councilId, classId),
    queryFn: ({ signal }) => councilFetch<T>(`/api/class-councils/${councilId}/classes/${classId}`, { signal }),
    enabled: Boolean(councilId && classId),
    gcTime: COUNCIL_CACHE_TIME,
    retry: shouldRetryCouncilQuery,
  });
}

export function useClosingMonitoring(councilId: string) {
  return useQuery({
    queryKey: classCouncilQueryKeys.monitoring(councilId),
    queryFn: ({ signal }) => councilFetch<ClosingMonitoringResponse>(`/api/class-councils/${councilId}/monitoring`, { signal }),
    enabled: Boolean(councilId),
    gcTime: COUNCIL_CACHE_TIME,
    retry: shouldRetryCouncilQuery,
  });
}
