import {
  BadGatewayException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { type AxiosInstance } from 'axios';
import type { AppConfig } from '@/config';

@Injectable()
export class DonationApiClient {
  private readonly client?: AxiosInstance;

  constructor(configService: ConfigService<AppConfig, true>) {
    const baseURL = configService.get('donation.baseUrl', { infer: true });
    if (!baseURL) {
      return;
    }

    this.client = axios.create({
      baseURL,
      timeout: 5000,
      headers: { 'Content-Type': 'application/json' },
    });

    this.client.interceptors.response.use(
      (response) => response,
      (error: unknown) => {
        if (axios.isAxiosError(error)) {
          const status = error.response?.status;
          if (status !== undefined) {
            if (status >= 400 && status < 500) {
              throw new HttpException('斗內服務請求失敗', status);
            }
            throw new BadGatewayException('斗內服務處理請求失敗');
          }
        }

        throw new BadGatewayException('斗內服務無法連線', { cause: error });
      },
    );
  }

  get instance(): AxiosInstance {
    if (!this.client) {
      throw new ServiceUnavailableException('斗內服務尚未設定');
    }
    return this.client;
  }
}
