import { useState } from 'react';

export type SuggestionRemoval = { lostPostId: string; foundPostId: string };
type SessionRemovals = { token?: string; items: SuggestionRemoval[]; revision: number };

export function useSuggestionRemovals(token?: string) {
  const [state, setState] = useState<SessionRemovals>({ token, items: [], revision: 0 });
  if (state.token !== token) setState({ token, items: [], revision: 0 });

  function onDismissed(item: SuggestionRemoval) {
    setState(current => {
      if (current.token !== token) return current;
      const items = current.items.filter(entry => entry.foundPostId !== item.foundPostId);
      return { ...current, items: [item, ...items], revision: current.revision + 1 };
    });
  }

  function clearRemoval(foundPostId: string, refresh: boolean) {
    setState(current => current.token === token ? {
      ...current,
      items: current.items.filter(item => item.foundPostId !== foundPostId),
      revision: current.revision + Number(refresh),
    } : current);
  }

  return {
    revision: state.revision,
    suggestionRemovals: state.token === token ? state.items : undefined,
    onDismissed,
    onRestored: (id: string) => clearRemoval(id, true),
    onCloseNotice: (id: string) => clearRemoval(id, false),
  };
}
