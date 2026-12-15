# App approval on the accounts host

KAN-7827 supplies the browser UI. The following is the proposed integration with KAN-7824, tested with the accounts fake. The console at `2a846c8` does not yet advertise this capability. Phone enrollment, push delivery and signed decisions belong to KAN-7824 through KAN-7826.

## Sign-in

An existing MFA response (HTTP 403 with `mfa_token`) can include an `app_approval` object. Its `number` is a two- or three-digit string, preserving leading zeros. Its `expires_at` is a Unix timestamp in seconds. The console issues the challenge and sends the push. The browser only displays the number. Without a valid offer the existing authenticator and recovery code flow remains available.

While the card is open, the browser posts the in-memory `mfa_token` in a JSON body to `/v1/auth/mfa/approval`. The console returns a `state` of `pending`, `denied`, `expired` or `approved`. An approved response must include `session` in the same format as a successful `/v1/auth/mfa` response. Only that session can proceed through the normal sign-in pipeline. The browser stops checking after two minutes or sooner on expiry, error, navigation, fallback or a decision.

The console must bind each decision to the original attempt, verify the enrolled device signature and number match, enforce expiry and attempt limits, and invalidate the attempt on denial. Completion by any method must atomically consume the attempt. Aborting an HTTP request cannot revoke a challenge on the server. Never log challenge tokens or session responses.

## Approver devices

The optional `sign_in.approvers` array on `GET /v1/me` contains device IDs and display names in `id` and `name`. Removing a device sends `DELETE /v1/me/approvers/{id}` with the existing reauthentication body. The console must enforce ownership, fresh authentication and a remaining sign-in method, invalidate outstanding approvals for that device, and return `{ "ok": true }`. The browser refreshes the list from the console after success.

Before enabling this integration, reconcile these fields with KAN-7824 and run the sign-in and revocation flows with an enrolled phone.
