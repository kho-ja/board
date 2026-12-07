import { createClientOnlyFn } from '@tanstack/react-start'
import type { QueryClient } from '@tanstack/react-query'

/**
 * Client-only entry point for signing out so route modules (which are also
 * imported by the SSR route tree) never statically import `auth.client.ts`.
 */
export const signOut = createClientOnlyFn(
  async (args: {
    queryClient: QueryClient
    navigate: (opts: {
      to: string
      search?: Record<string, unknown>
    }) => Promise<unknown> | void
  }): Promise<void> => {
    const mod = await import('#/lib/auth/auth.client')
    await mod.signOut(args)
  },
)
