import type {
  AcceptInvitationResponse,
  CreateTenantInvitationRequestBody,
  CreateTenantInvitationResponse,
  CreateTenantRequestBody,
  PublicInvitationInfo,
  RegisterFromInvitationRequestBody,
  RegisterFromInvitationResponse,
  TenantInvitationsResponse,
  TenantMember,
  TenantMembersResponse,
  TenantsListResponse,
  TenantSummary,
  UpdateTenantMemberRoleRequestBody,
  UpdateTenantRequestBody,
} from '@ksojecki/platform-shared/contracts';
import { patchJson, postJson, requestJson, requestNoContent } from '../http';

export function listTenants(): Promise<TenantsListResponse> {
  return requestJson<TenantsListResponse>('/api/tenants');
}

export function createTenantRequest(body: CreateTenantRequestBody): Promise<TenantSummary> {
  return postJson<TenantSummary>('/api/tenants', body);
}

export function updateTenantRequest(
  tenantId: string,
  body: UpdateTenantRequestBody,
): Promise<TenantSummary> {
  return patchJson<TenantSummary>(`/api/tenants/${encodeURIComponent(tenantId)}`, body);
}

export function deleteTenantRequest(tenantId: string): Promise<void> {
  return requestNoContent(`/api/tenants/${encodeURIComponent(tenantId)}`, { method: 'DELETE' });
}

export function listTenantMembers(tenantId: string): Promise<TenantMembersResponse> {
  return requestJson<TenantMembersResponse>(`/api/tenants/${encodeURIComponent(tenantId)}/members`);
}

export function updateTenantMemberRole(
  tenantId: string,
  userId: string,
  body: UpdateTenantMemberRoleRequestBody,
): Promise<TenantMember> {
  return patchJson<TenantMember>(
    `/api/tenants/${encodeURIComponent(tenantId)}/members/${encodeURIComponent(userId)}`,
    body,
  );
}

export function removeTenantMember(tenantId: string, userId: string): Promise<void> {
  return requestNoContent(
    `/api/tenants/${encodeURIComponent(tenantId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

export function listTenantInvitations(tenantId: string): Promise<TenantInvitationsResponse> {
  return requestJson<TenantInvitationsResponse>(
    `/api/tenants/${encodeURIComponent(tenantId)}/invitations`,
  );
}

export function createTenantInvitation(
  tenantId: string,
  body: CreateTenantInvitationRequestBody,
): Promise<CreateTenantInvitationResponse> {
  return postJson<CreateTenantInvitationResponse>(
    `/api/tenants/${encodeURIComponent(tenantId)}/invitations`,
    body,
  );
}

export function revokeTenantInvitation(tenantId: string, invitationId: string): Promise<void> {
  return requestNoContent(
    `/api/tenants/${encodeURIComponent(tenantId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: 'DELETE' },
  );
}

export function inspectInvitation(token: string): Promise<PublicInvitationInfo> {
  return requestJson<PublicInvitationInfo>(`/api/invitations/${encodeURIComponent(token)}`);
}

export function acceptInvitation(token: string): Promise<AcceptInvitationResponse> {
  return postJson<AcceptInvitationResponse>(`/api/invitations/${encodeURIComponent(token)}/accept`);
}

export function registerFromInvitation(
  token: string,
  body: RegisterFromInvitationRequestBody,
): Promise<RegisterFromInvitationResponse> {
  return postJson<RegisterFromInvitationResponse>(
    `/api/invitations/${encodeURIComponent(token)}/register`,
    body,
  );
}
