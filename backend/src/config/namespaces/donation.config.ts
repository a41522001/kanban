import { registerAs } from '@nestjs/config';
import { getValidatedEnv } from '../env';

export const donationConfig = registerAs('donation', () => {
  const env = getValidatedEnv();
  return {
    baseUrl: env.DONATION_API_BASE_URL,
  };
});
