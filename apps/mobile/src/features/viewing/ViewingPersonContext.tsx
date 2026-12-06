import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useSession } from '../../auth/session';
import { useVisibility } from '../../sync/status';
import { resolveViewing } from './viewing';

type Viewing = {
  /** Owner id whose data is shown. */
  ownerId: string;
  isMe: boolean;
  select: (ownerId: string) => void;
};

const ViewingPersonContext = createContext<Viewing | null>(null);

/** Selected person for Today, Timeline and Charts. Defaults to me; falls back to me if they stop sharing. */
export function ViewingPersonProvider({ children }: { children: ReactNode }) {
  const { account } = useSession();
  const visibility = useVisibility();
  const [selected, setSelected] = useState<string | null>(null);
  const meId = account?.userId ?? '';
  const ownerId = resolveViewing(meId, selected, visibility);
  const value = useMemo(
    () => ({ ownerId, isMe: ownerId === meId, select: setSelected }),
    [ownerId, meId],
  );
  return <ViewingPersonContext.Provider value={value}>{children}</ViewingPersonContext.Provider>;
}

export function useViewingPerson(): Viewing {
  const v = useContext(ViewingPersonContext);
  if (!v) throw new Error('useViewingPerson outside ViewingPersonProvider');
  return v;
}
