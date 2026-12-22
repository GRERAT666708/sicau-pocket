import { useSyncExternalStore } from 'react';
import { sicauAuth, type AuthUserProfile } from './sicauAuth';

export function useSicauAuthUser(): AuthUserProfile | null {
  return useSyncExternalStore(
    (cb) => sicauAuth.subscribe(cb),
    () => sicauAuth.getCurrentUser(),
    () => null,
  );
}
