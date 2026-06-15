// src/modules/auth/decorators/roles.decorator.ts
import { Role } from '@/src/providers/prisma/generated/prisma-client/enums';
import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
