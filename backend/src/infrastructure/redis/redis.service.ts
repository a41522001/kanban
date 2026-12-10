import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  OnApplicationShutdown,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { createClient, RedisClientType } from 'redis';
import { createNodeRedisClient, type IRedisClient } from 'bullmq';
import { LOG_EVENTS } from '@/common/constants/logEvents';
import { REDIS_SCRIPTS, type RedisScripts } from './scripts/redis.scripts';
type EmptyRedisExtensions = Record<string, never>;

type AppRedisClient = RedisClientType<
  EmptyRedisExtensions,
  EmptyRedisExtensions,
  RedisScripts
>;

export interface SocketAdapterRedisClient {
  readonly isOpen: boolean;
  connect(): Promise<unknown>;
  quit(): Promise<unknown>;
}

export interface SocketAdapterRedisClients {
  pubClient: SocketAdapterRedisClient;
  subClient: SocketAdapterRedisClient;
}

@Injectable()
export class RedisService
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private readonly redisUrl: string;
  private readonly client: AppRedisClient;
  private readonly mqRedisClient: IRedisClient;
  private readonly logger = new Logger(RedisService.name);

  constructor(configService: ConfigService<AppConfig, true>) {
    this.redisUrl = configService.get('redis.url', {
      infer: true,
    });

    this.client = createClient({
      url: this.redisUrl,
      scripts: REDIS_SCRIPTS,
    });

    this.client.on('error', (error: Error) => {
      this.logger.error(
        { event: LOG_EVENTS.redisClientError, err: error },
        'Redis 連線錯誤',
      );
    });

    this.mqRedisClient = createNodeRedisClient(
      createClient({
        url: this.redisUrl,
      }),
    );

    this.mqRedisClient.on('error', (error: Error) => {
      this.logger.error(
        { event: LOG_EVENTS.redisClientError, err: error },
        'Redis 連線錯誤',
      );
    });
  }

  async onApplicationShutdown() {
    await this.mqRedisClient.quit();
  }

  async onModuleInit(): Promise<void> {
    if (!this.client.isOpen) {
      await this.client.connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.isOpen) {
      await this.client.quit();
    }
  }

  getClient(): AppRedisClient {
    return this.client;
  }

  createBullMQConnection(): IRedisClient {
    return this.mqRedisClient;
  }

  /** 建立 Socket.IO Redis Adapter 專用的 pub/sub 連線對，由呼叫端負責 connect 與 quit */
  createSocketAdapterClients(): SocketAdapterRedisClients {
    const pubClient = createClient({
      url: this.redisUrl,
    });
    const subClient = pubClient.duplicate();

    pubClient.on('error', (error: Error) => {
      this.logger.error(
        { event: LOG_EVENTS.redisClientError, err: error },
        'Socket.IO Redis Adapter pub 連線錯誤',
      );
    });

    subClient.on('error', (error: Error) => {
      this.logger.error(
        { event: LOG_EVENTS.redisClientError, err: error },
        'Socket.IO Redis Adapter sub 連線錯誤',
      );
    });

    return { pubClient, subClient };
  }
}
