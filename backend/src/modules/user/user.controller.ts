import { SessionGuard } from '@/modules/session/session.guard';
import { ApiCode, ApiResult } from '@kanban/contracts/api';
import type { PublicUser } from '@kanban/contracts/user';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
// import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { UserService } from './user.service';
import { AppException } from '@/common/exceptions/app.exception';
import { UpdateDisplayNameDto } from './dto/update-display-name.dto';

@ApiTags('Users')
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}
  /** 取得UserInfo */
  @ApiOperation({ summary: '取得目前登入的使用者資訊' })
  @ApiCookieAuth()
  @ApiOkResponse({
    description: '目前登入的使用者資訊',
    schema: {
      type: 'object',
      properties: {
        code: { type: 'number', example: 1 },
        data: {
          type: 'object',
          properties: {
            email: {
              type: 'string',
              format: 'email',
              example: 'jeffery@example.com',
            },
            displayName: { type: 'string', example: 'Jeffery' },
          },
          required: ['email', 'displayName'],
        },
        message: { type: 'string', example: '請求成功' },
        time: { type: 'string', format: 'date-time' },
        error: {
          type: 'object',
          nullable: true,
          example: null,
          additionalProperties: {
            type: 'array',
            items: { type: 'string' },
          },
        },
      },
      required: ['code', 'data', 'message', 'time', 'error'],
    },
  })
  @ApiUnauthorizedResponse({ description: 'Session 不存在或已失效' })
  @Get('userInfo')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  async userInfo(@Req() req: Request): Promise<ApiResult<PublicUser>> {
    if (!req.userId) {
      throw new AppException({
        status: HttpStatus.UNAUTHORIZED,
        code: ApiCode.Unauthenticated,
        message: '登入已失效，請重新登入',
      });
    }
    const user = await this.userService.getUserInfo(req.userId);
    if (!user) {
      throw new AppException({
        status: HttpStatus.UNAUTHORIZED,
        code: ApiCode.Unauthenticated,
        message: '登入已失效，請重新登入',
      });
    }
    return { data: user };
  }

  @ApiOperation({ summary: '修改目前使用者的顯示名稱' })
  @ApiCookieAuth()
  @Patch('display-name')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  async updateDisplayName(
    @Req() req: Request,
    @Body() dto: UpdateDisplayNameDto,
  ): Promise<ApiResult<Pick<PublicUser, 'displayName'>>> {
    const userId = req.userId;

    if (!userId) {
      throw new AppException({
        status: HttpStatus.UNAUTHORIZED,
        code: ApiCode.Unauthenticated,
        message: '登入已失效，請重新登入',
      });
    }

    const data = await this.userService.updateDisplayName(
      userId,
      dto.displayName,
    );
    return { data };
  }
}
