import { Controller, Get, Header } from '@nestjs/common';
import type { ApiResult } from '@kanban/contracts/api';

@Controller('health')
export class HealthController {
  @Get()
  @Header('Cache-Control', 'no-store')
  check(): ApiResult<{ status: 'ok' }> {
    return { data: { status: 'ok' } };
  }
}
