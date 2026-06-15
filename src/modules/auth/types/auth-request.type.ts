import { Request } from 'express';
import { type User } from '../../../providers/prisma/generated/prisma-client/browser';

export type TokenPayload = {
  sub: string; // userId
  jti: string;
  iat: number;
  exp: number;
};

export type AuthUser = User & TokenPayload;

export type RequestWithUser = Omit<Request, 'cookies'> & {
  user: User;
  cookies: Record<string, string>;
};
