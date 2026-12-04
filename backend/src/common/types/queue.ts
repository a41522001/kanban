export type SendVerificationEmailData = {
  userId: string;
  email: string;
  token: string;
};
export type GenerateAvatarVariantsData = {
  userId: string;
  uploadId: string;
};
export type SendPasswordResetEmailData = {
  email: string;
  prepared?: {
    token: string;
    expiresAtMs: number;
    userId: string;
    passwordFingerprint: string;
  };
};
export type SendPasswordChangedEmailData = {
  email: string;
};

export type EmailJobData =
  | SendVerificationEmailData
  | SendPasswordResetEmailData
  | SendPasswordChangedEmailData;
