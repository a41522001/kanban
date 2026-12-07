import api from './http';
import type {
  ForgotPasswordRequest,
  LoginRequest,
  ResetPasswordRequest,
  SignupRequest,
  SignupResult,
  ResendVerificationEmailRequest,
  ResendVerificationEmailResult,
} from '@kanban/contracts/auth';
import type { ApiResponse } from '@kanban/contracts/api';

interface GoogleSignupDraft {
  email: string;
  displayName: string;
}

interface ConfirmGoogleSignupRequest {
  displayName: string;
  acceptedTerms: true;
}

const googleSignupPath = '/auth/google/signup';

export const getGoogleSignupDraftApi = async (): Promise<ApiResponse<GoogleSignupDraft>> => {
  const res = await api<ApiResponse<GoogleSignupDraft>>({ url: googleSignupPath, method: 'get' });
  return res.data;
};

export const confirmGoogleSignupApi = async (
  data: ConfirmGoogleSignupRequest,
): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>, ConfirmGoogleSignupRequest>({
    url: googleSignupPath,
    method: 'post',
    data,
  });
  return res.data;
};

export const signupApi = async (data: SignupRequest): Promise<ApiResponse<SignupResult>> => {
  const res = await api<ApiResponse<SignupResult>, SignupRequest>({
    url: '/auth/signup',
    method: 'post',
    data,
  });
  return res.data;
};
export const loginApi = async (data: LoginRequest): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>, LoginRequest>({
    url: '/auth/login',
    method: 'post',
    data,
  });
  return res.data;
};

export const logoutApi = async (): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>>({
    url: '/auth/logout',
    method: 'post',
  });
  return res.data;
};

export const forgotPasswordApi = async (
  data: ForgotPasswordRequest,
): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>, ForgotPasswordRequest>({
    url: '/auth/forgot-password',
    method: 'post',
    data,
  });
  return res.data;
};

export const resetPasswordApi = async (data: ResetPasswordRequest): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>, ResetPasswordRequest>({
    url: '/auth/reset-password',
    method: 'post',
    data,
  });
  return res.data;
};

export const resendVerificationEmailApi = async (
  data: ResendVerificationEmailRequest,
): Promise<ApiResponse<ResendVerificationEmailResult>> => {
  const res = await api<ApiResponse<ResendVerificationEmailResult>, ResendVerificationEmailRequest>(
    {
      url: '/auth/resend-verification-email',
      method: 'post',
      data,
    },
  );
  return res.data;
};

export const verifyEmailApi = async (token: string): Promise<ApiResponse<null>> => {
  const res = await api<ApiResponse<null>>({
    url: `/auth/verify/${encodeURIComponent(token)}`,
    method: 'patch',
  });
  return res.data;
};
