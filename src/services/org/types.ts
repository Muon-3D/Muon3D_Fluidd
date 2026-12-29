// Organisation membership on GET /v1/me (section 5.3).
export interface MeOrgMembership {
  id: string;
  name: string;
  role: string;
  status: 'active' | 'waiting_approval' | 'suspended';
  policy_due: { kind: '2fa'|'passkey', due_at: string } | null;
}

// Additions to GET /v1/printers rows and POST /v1/printers/:id/access (section 5.8).
export interface PrinterOrgFields {
  org: { id: string, name: string, group_id: string | null, group_name: string | null } | null;
  via: 'linked' | 'share' | 'org';
}

export interface PrinterAccessNetwork {
  network_allowed?: false;
}
