'use client'

import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import { apiFetch, type ApiError } from '../api'

/** `PATCH /v1/profile`: o nome aparece na barra lateral, então o `/v1/me` é refeito. */
export function useUpdateProfile(): UseMutationResult<{ profile: { id: string; name: string | null } }, ApiError, { name: string }> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (json: { name: string }) =>
      apiFetch<{ profile: { id: string; name: string | null } }>('/v1/profile', { method: 'PATCH', json }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  })
}
