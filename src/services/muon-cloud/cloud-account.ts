// On its own, so that menu-session.ts and api.ts don't import each other (npm run circular-check).
export interface CloudAccount {
  id: string;
  email: string;
  name: string;
  created_at: number;
  deletion?: { requested_at: number, delete_after: number } | null;
  /**
   * Muon staff (KAN-5207): `"admin"` or `"moderator"`, `null` or absent for everyone else and for a console that does
   * not send it yet. Read from `GET /v1/me`'s `staff_role`. Only a convenience gate: the console enforces.
   */
  staff_role?: string | null;
}
