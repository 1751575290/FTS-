import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';

interface PageSnapshot {
  href: string;
  state: unknown;
}
const PageState = createContext({
  remember: (_path: string, _snapshot: PageSnapshot) => {},
  recall: (_path: string): PageSnapshot | undefined => undefined,
});
export function WorkspacePageState({ userId, children }: { userId: string; children: ReactNode }) {
  const snapshots = useRef(new Map<string, PageSnapshot>());
  const value = useMemo(
    () => ({
      remember(path: string, snapshot: PageSnapshot) {
        snapshots.current.set(path, snapshot);
        try {
          const key = `fts:open-pages:${userId}`;
          const stored: unknown = JSON.parse(sessionStorage.getItem(key) || '[]');
          if (Array.isArray(stored))
            sessionStorage.setItem(
              key,
              JSON.stringify(
                stored.map((entry) => (entry?.path === path ? { ...entry, ...snapshot } : entry)),
              ),
            );
        } catch {
          /* Snapshot remains available in memory. */
        }
      },
      recall: (path: string) => snapshots.current.get(path),
    }),
    [userId],
  );
  return <PageState.Provider value={value}>{children}</PageState.Provider>;
}
export const useWorkspacePageState = () => useContext(PageState);
