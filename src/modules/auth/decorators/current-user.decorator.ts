import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Role } from '@/src/providers/prisma/generated/prisma-client/enums';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  isEmailVerified: boolean;
  provider: string;
  jti: string;
  exp: number;
  role: Role;
}

interface RequestWithUser extends Request {
  user: AuthenticatedUser;
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<RequestWithUser>();
  return request.user;
});
