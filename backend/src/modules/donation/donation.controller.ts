import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { ApiResult } from '@kanban/contracts/api';
import { CreateDonationDto } from './dto/createDonation.dto';
import {
  DonationService,
  type DonationCheckoutResult,
  type DonationStatusResult,
} from './donation.service';

@ApiTags('Donation')
@Controller('donations')
export class DonationController {
  constructor(private readonly donationService: DonationService) {}

  @Post('checkout')
  async checkout(
    @Body() dto: CreateDonationDto,
  ): Promise<ApiResult<DonationCheckoutResult>> {
    const result = await this.donationService.checkout(dto);
    return { data: result, message: '' };
  }

  @Get(':id')
  async findById(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ApiResult<DonationStatusResult>> {
    const result = await this.donationService.findById(id);
    return { data: result, message: '' };
  }
}
