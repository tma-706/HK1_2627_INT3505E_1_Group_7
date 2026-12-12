import { useEffect, useState } from 'react';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { getMyPost, MyPostsError } from '../posts/my-posts-api';

export function usePostClaimAccess(postId: string | undefined, token: string | undefined, invalidateSession: () => void) {
  const [claimAccess, setClaimAccess] = useState<{ postId: string; token: string; kind: 'owner' | 'claimant' | 'error' }>();
  const [accessAttempt, setAccessAttempt] = useState(0);
  useEffect(() => {
    if (!postId || !token) return;
    setClaimAccess(undefined);
    return readWithTimeout<'owner' | 'claimant' | 'expired'>(async signal => {
      try {
        await getMyPost(token, postId, signal);
        return 'owner';
      } catch (error) {
        if (error instanceof MyPostsError && error.status === 404) return 'claimant';
        if (error instanceof MyPostsError && error.status === 401) return 'expired';
        throw error;
      }
    }, kind => {
      if (kind === 'expired') invalidateSession();
      else setClaimAccess({ postId, token, kind });
    }, () => setClaimAccess({ postId, token, kind: 'error' }), gatewayReadTimeoutMs);
  }, [accessAttempt, invalidateSession, postId, token]);

  const access = claimAccess && claimAccess.postId === postId && claimAccess.token === token ? claimAccess.kind : undefined;
  return { access, retry: () => setAccessAttempt(current => current + 1) };
}
