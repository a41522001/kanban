import type { JobsOptions } from 'bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import type { EmailJobData } from '@/common/types/queue';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { QueueService } from './queue.service';

const mockAdd = jest.fn<Promise<void>, [string, EmailJobData, JobsOptions]>();

jest.mock('bullmq', () => ({
  ...jest.requireActual<typeof import('bullmq')>('bullmq'),
  Queue: jest.fn(() => ({
    add: mockAdd,
    close: jest.fn().mockResolvedValue(undefined),
  })),
}));

describe('QueueService', () => {
  let moduleRef: TestingModule;
  let service: QueueService;

  beforeEach(async () => {
    mockAdd.mockClear();
    mockAdd.mockResolvedValue(undefined);
    moduleRef = await Test.createTestingModule({
      providers: [
        QueueService,
        {
          provide: RedisService,
          useValue: { createBullMQConnection: jest.fn() },
        },
      ],
    }).compile();
    await moduleRef.init();

    service = moduleRef.get(QueueService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('deduplicates reset requests and configures retries and cleanup', async () => {
    // Arrange
    const data = { email: 'user@example.com' };

    // Act
    await service.addPasswordResetEmailQueue(data);
    await service.addPasswordResetEmailQueue({ ...data });

    // Assert
    const [firstOptions, secondOptions] = mockAdd.mock.calls.map(
      ([, , options]) => options,
    );
    expect(mockAdd).toHaveBeenNthCalledWith(
      1,
      'send-password-reset-email',
      data,
      {
        deduplication: { id: expect.stringMatching(/^reset-[a-f0-9]{64}$/) },
        attempts: 2,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
    expect(secondOptions.deduplication).toEqual(firstOptions.deduplication);
  });

  it('uses different deduplication IDs for different email addresses', async () => {
    // Act
    await service.addPasswordResetEmailQueue({ email: 'first@example.com' });
    await service.addPasswordResetEmailQueue({ email: 'second@example.com' });

    // Assert
    const [firstId, secondId] = mockAdd.mock.calls.map(
      ([, , options]) => options.deduplication?.id,
    );
    expect(firstId).toBeDefined();
    expect(secondId).toBeDefined();
    expect(secondId).not.toBe(firstId);
  });

  it('enqueues verification emails without reset email deduplication', async () => {
    // Arrange
    const data = {
      userId: 'user-1',
      email: 'user@example.com',
      token: 'verification-token',
    };

    // Act
    await service.addVerificationEmailQueue(data);

    // Assert
    expect(mockAdd).toHaveBeenCalledWith('send-verification-email', data, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
    });
  });
});
