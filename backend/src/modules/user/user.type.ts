import type { User } from '@/generated/prisma/client';
export type CreateUserData = Pick<User, 'email' | 'displayName'> &
  (
    | {
        authProvider?: 'LOCAL';
        passwordHash: User['passwordHash'];
      }
    | {
        authProvider: 'GOOGLE';
        passwordHash: null;
        googleSub: string;
        emailVerifiedAt: Date;
      }
  );
