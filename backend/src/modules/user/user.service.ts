import { Injectable } from '@nestjs/common';
import { UserRepository } from './user.repository';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { CreateUserData } from './user.type';
import type { User } from '@/generated/prisma/client';
import type { PublicUser } from '@kanban/contracts/user';
import { DateTime } from 'luxon';
@Injectable()
export class UserService {
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private userRepository: UserRepository,
  ) {}
  /** 創建User */
  async createUser(data: CreateUserData) {
    return await this.userRepository.create(data);
  }
  /** 取得User by email */
  async getByEmail(email: string): Promise<User | null> {
    return await this.userRepository.getByEmail(email);
  }
  /** 取得User by id */
  async getById(id: string): Promise<User | null> {
    return await this.userRepository.getById(id);
  }
  /** 取得UserInfo */
  async getUserInfo(userId: string): Promise<PublicUser | null> {
    const user = await this.userRepository.getById(userId);
    if (!user) {
      return null;
    }
    const { email, displayName, avatar } = user;
    return {
      email,
      displayName,
      avatar: avatar
        ? {
            smallUrl: avatar.smallUrl,
            mediumUrl: avatar.mediumUrl,
            largeUrl: avatar.largeUrl,
          }
        : null,
    };
  }
  /** 更新user為已驗證帳號 */
  async updateUserToVerifiedAccount(userId: string) {
    const time = DateTime.utc().toJSDate();
    await this.userRepository.updateVerifiedAccount(userId, time);
  }

  /** 更新密碼 */
  async updatePasswordIfUnchanged(
    userId: string,
    passwordHash: string,
    newPasswordHash: string,
  ): Promise<boolean> {
    return await this.userRepository.updatePasswordIfUnchanged(
      userId,
      passwordHash,
      newPasswordHash,
    );
  }

  async getGoogleUserBySub(googleSub: string): Promise<User | null> {
    return this.userRepository.getGoogleUserBySub(googleSub);
  }

  async updateDisplayName(
    userId: string,
    displayName: string,
  ): Promise<Pick<PublicUser, 'displayName'>> {
    await this.userRepository.updateUserName(userId, displayName);
    return { displayName };
  }
}
