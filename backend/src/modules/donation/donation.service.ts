import { BadGatewayException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { DonationApiClient } from './donation-api.client';
import type { CreateDonationDto } from './dto/createDonation.dto';

const donationResponseSchema = z.object({
  id: z.uuid(),
  amount: z.number().int().positive(),
});

const checkoutResponseSchema = donationResponseSchema.extend({
  status: z.literal('pending'),
  checkout: z.object({
    url: z.url({ protocol: /^https$/ }),
    method: z.literal('POST'),
    fields: z.object({
      MerchantID: z.string().min(1),
      TradeInfo: z.string().regex(/^[0-9a-f]+$/),
      TradeSha: z.string().regex(/^[0-9A-F]{64}$/),
      Version: z.string().min(1),
    }),
  }),
});

const donationStatusResponseSchema = donationResponseSchema.extend({
  status: z.enum(['pending', 'paid', 'failed']),
  paidAt: z.iso.datetime({ offset: true }).nullable(),
});

export type DonationCheckoutResult = z.infer<typeof checkoutResponseSchema>;
export type DonationStatusResult = z.infer<typeof donationStatusResponseSchema>;

@Injectable()
export class DonationService {
  constructor(private readonly donationApiClient: DonationApiClient) {}

  async checkout(dto: CreateDonationDto): Promise<DonationCheckoutResult> {
    const response = await this.donationApiClient.instance.post<unknown>(
      '/api/donations/checkout',
      { amount: dto.amount },
    );
    return this.parseResponse(checkoutResponseSchema, response.data);
  }

  async findById(id: string): Promise<DonationStatusResult> {
    const response = await this.donationApiClient.instance.get<unknown>(
      `/api/donations/${id}`,
    );
    return this.parseResponse(donationStatusResponseSchema, response.data);
  }

  private parseResponse<T>(schema: z.ZodType<T>, data: unknown): T {
    const result = schema.safeParse(data);
    if (!result.success) {
      throw new BadGatewayException('斗內服務回應格式錯誤', {
        cause: result.error,
      });
    }
    return result.data;
  }
}
