import type { ApiResponse } from '@kanban/contracts/api';
import type { CreateDonationRequest, DonationCheckoutResult } from '@kanban/contracts/donation';
import api from './http';

export const createDonationCheckoutApi = async (
  amount: number,
): Promise<ApiResponse<DonationCheckoutResult>> => {
  const response = await api<ApiResponse<DonationCheckoutResult>, CreateDonationRequest>({
    url: '/donations/checkout',
    method: 'post',
    data: { amount },
  });

  return response.data;
};
