// In-memory copy of the user's step data, shared by the Health screens (never written to localStorage).
// Kept in its own file so AuthContext can clear it on sign-out without importing the data layer.
import type { Goal, StepDays } from './health';

export interface HealthKey { id: string; label: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
export interface HealthState {
  loaded: boolean; error: string | null;
  days: StepDays; goals: Goal[]; keys: HealthKey[];
  lastShortcutAt: string | null;       // when the Shortcut last saved a day
}
let store: { uid: string; state: HealthState } | null = null;
export const getHealthStore = (uid: string) => (store && store.uid === uid ? store.state : null);
export const setHealthStore = (uid: string, state: HealthState) => { store = { uid, state }; };
/** Drop the copy (after an import, or when signing out) so the next screen refetches. */
export const forgetHealthCache = () => { store = null; };
