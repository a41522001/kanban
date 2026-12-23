import { Module } from '@nestjs/common';
import { DonationController } from './donation.controller';
import { DonationService } from './donation.service';
import { DonationApiClient } from './donation-api.client';

@Module({
  controllers: [DonationController],
  providers: [DonationService, DonationApiClient],
})
export class DonationModule {}
