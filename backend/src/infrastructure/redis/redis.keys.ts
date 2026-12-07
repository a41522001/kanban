export const redisKeys = {
  session: (sessionIdHash: string) => `session:token:${sessionIdHash}`,
  userSessions: (userid: string) => `user:sessions:${userid}`,
  verifyEmail: (token: string) => `verify:email:${token}`,
  rateLimitEmailVerify: (email: string) => `rateLimit:emailVerify:${email}`,
  rateLimitAvatarUpload: (userId: string) => `rateLimit:avatarUpload:${userId}`,
  rateLimitLoginEmailIp: (email: string, ip: string) =>
    `rateLimit:login:emailIp:${email}:${ip}`,
  rateLimitLoginIp: (ip: string) => `rateLimit:login:ip:${ip}`,
  rateLimitLoginEmail: (email: string) => `rateLimit:login:email:${email}`,
  rateLimitSignupIp: (ip: string) => `rateLimit:signup:ip:${ip}`,
  rateLimitForgetPasswordIp: (ip: string) =>
    `rateLimit:forgetPassword:ip:${ip}`,
  rateLimitForgetPasswordEmail: (email: string) =>
    `rateLimit:forgetPassword:email:${email}`,
  rateLimitGoogleOAuthIp: (ip: string) => `rateLimit:googleOAuth:ip:${ip}`,
  cardDrag: (projectId: string, cardId: string) =>
    `lock:cardDrag:${projectId}:${cardId}`,
  authAccountLock: (userId: string) => `lock:auth:account:${userId}`,
  // One lock per scheduled job, so only one instance runs it at a time.
  cronExpireWorkspaceInvitations: () => 'lock:cron:expireWorkspaceInvitations',
  resetPassword: (tokenHash: string) => `reset:password:${tokenHash}`,
  resetPasswordLatest: (userId: string) => `reset:password:latest:${userId}`,
  googleOAuthState: (state: string) => `auth:google:state:${state}`,
  googleSignupDraft: (draftId: string) => `auth:google:signup:${draftId}`,
};
