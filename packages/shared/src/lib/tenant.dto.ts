import type { AuthUser } from './auth.dto.js';

export type TenantKind = 'personal' | 'shared';

export type TenantRole = 'owner' | 'editor' | 'viewer';

export const TENANT_NAME_MAX_LENGTH = 80;
export const TENANT_INVITATION_DEFAULT_TTL_DAYS = 7;
export const TENANT_INVITATION_MAX_TTL_DAYS = 30;

export const TENANT_ERROR_CODES = {
  accessDenied: 'TENANT_ACCESS_DENIED',
  roleRequired: 'TENANT_ROLE_REQUIRED',
  invitationUnavailable: 'INVITATION_UNAVAILABLE',
  invitationEmailMismatch: 'INVITATION_EMAIL_MISMATCH',
  invitationAlreadyMember: 'INVITATION_ALREADY_MEMBER',
} as const;

export type TenantErrorCode = (typeof TENANT_ERROR_CODES)[keyof typeof TENANT_ERROR_CODES];

export interface TenantSummary {
  id: string;
  kind: TenantKind;
  name: string;
  role: TenantRole;
  createdAt: number;
  updatedAt: number;
}

export interface TenantsListResponse {
  tenants: TenantSummary[];
}

export interface CreateTenantRequestBody {
  name: string;
}

export interface UpdateTenantRequestBody {
  name: string;
}

export interface TenantMember {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: TenantRole;
  createdAt: number;
}

export interface TenantMembersResponse {
  members: TenantMember[];
}

export interface UpdateTenantMemberRoleRequestBody {
  role: TenantRole;
}

export interface TenantInvitationSummary {
  id: string;
  tenantId: string;
  role: TenantRole;
  email: string | null;
  expiresAt: number;
  createdAt: number;
}

export interface CreateTenantInvitationRequestBody {
  role: TenantRole;
  email?: string;
  expiresInDays?: number;
}

export interface CreateTenantInvitationResponse {
  invitation: TenantInvitationSummary;
  token: string;
}

export interface TenantInvitationsResponse {
  invitations: TenantInvitationSummary[];
}

export interface PublicInvitationInfo {
  tenantId: string;
  tenantName: string;
  tenantKind: TenantKind;
  role: TenantRole;
  email: string | null;
  expiresAt: number;
}

export interface AcceptInvitationResponse {
  tenant: TenantSummary;
}

export interface RegisterFromInvitationRequestBody {
  email: string;
  name: string;
  surname: string;
  password: string;
}

export interface RegisterFromInvitationResponse {
  user: AuthUser;
  tenant: TenantSummary;
}
