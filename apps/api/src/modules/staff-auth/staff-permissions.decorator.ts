import { SetMetadata } from '@nestjs/common';
import { StaffPermission, StaffRole } from '@hospital-website/shared';

export const STAFF_ROLES_KEY = 'staff_required_roles';
export const STAFF_PERMISSIONS_KEY = 'staff_required_permissions';

export const RequireStaffRoles = (...roles: StaffRole[]) =>
  SetMetadata(STAFF_ROLES_KEY, roles);

export const RequireStaffPermissions = (...permissions: StaffPermission[]) =>
  SetMetadata(STAFF_PERMISSIONS_KEY, permissions);
