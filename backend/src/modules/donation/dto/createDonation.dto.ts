import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class CreateDonationDto {
  @ApiProperty({ example: 100, minimum: 1, maximum: 2147483647 })
  @IsInt({ message: '金額必須為整數' })
  @Min(1, { message: '金額必須大於 0' })
  @Max(2147483647, { message: '金額超過允許範圍' })
  amount!: number;
}
