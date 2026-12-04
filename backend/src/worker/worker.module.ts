import { envSchema } from '@/config/env';
import { type AppConfig, configNamespaces } from '@/config';
import { RedisModule } from '@/infrastructure/redis/redis.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EmailWorkerService } from './emailWorker.service';
import { EmailModule } from '@/infrastructure/email/email.module';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { AvatarWorkerService } from './avatarWorker.service';
import { AvatarRepository } from '@/modules/avatar/avatar.repository';
import { StorageModule } from '@/infrastructure/storage/storage.module';
import { ImageProcessingService } from '@/modules/avatar/image/imageProcessing.service';
import { LoggerModule } from 'nestjs-pino';
import { loggerFactory } from '@/infrastructure/logger/logger.factory';
import { UserModule } from '@/modules/user/user.module';
const envFilePath = process.env.E2E_ENV === 'true' ? '.env.e2e' : '.env';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath,
      validate: (config) => envSchema.parse(config),
      load: configNamespaces,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) =>
        loggerFactory(configService, 'worker'),
    }),
    RedisModule,
    EmailModule,
    PrismaModule,
    StorageModule,
    UserModule,
  ],
  controllers: [],
  providers: [
    EmailWorkerService,
    AvatarWorkerService,
    AvatarRepository,
    ImageProcessingService,
  ],
  exports: [],
})
export class WorkerModule {}
