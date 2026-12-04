import type { AppConfig } from '@/config';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Mail, type SMTPSentMessageInfo } from 'nodemailer';
@Injectable()
export class EmailService implements OnModuleInit {
  constructor(private readonly configService: ConfigService<AppConfig, true>) {}
  private transporter!: Mail<SMTPSentMessageInfo>;
  async sendVerifyEmail(email: string, url: string) {
    const expireMinute = this.configService.get('auth.verifyMailExpireMinute', {
      infer: true,
    });
    await this.transporter.sendMail({
      from: this.configService.get('mail.from', { infer: true }),
      to: email,
      subject: 'Nagareboard - 驗證你的帳號',
      html: `<h3>歡迎註冊 Nagareboard App</h3>
            <p>請點擊下方連結驗證你的信箱：</p>
            <a href="${url}">點擊驗證</a>
            <p>此連結將在 ${expireMinute} 分鐘後失效。</p>`,
    });
  }

  async sendPasswordResetEmail(email: string, url: string) {
    const expireMinute = this.configService.get(
      'auth.passwordResetExpireMinute',
      {
        infer: true,
      },
    );
    await this.transporter.sendMail({
      from: this.configService.get('mail.from', { infer: true }),
      to: email,
      subject: 'Nagareboard - 重設密碼',
      html: `<h3>重設 Nagareboard 密碼</h3>
            <p>請點擊下方連結設定新密碼。</p>
            <a href="${url}">重設密碼</a>
            <p>此連結自建立起 ${expireMinute} 分鐘內有效。</p>
            <p>若你未提出重設密碼的申請，可以忽略這封信。</p>`,
    });
  }

  async sendPasswordChangedEmail(email: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.configService.get('mail.from', { infer: true }),
      to: email,
      subject: 'Nagareboard - 密碼已變更',
      text:
        '你的 Nagareboard 密碼已變更。請使用新密碼重新登入。\n\n' +
        '如果你沒有變更密碼，請前往登入頁使用「忘記密碼」重新設定。',
    });
  }
  onModuleInit() {
    const mail = this.configService.get('mail', { infer: true });
    this.transporter = nodemailer.createTransport({
      host: mail.smtpHost,
      port: mail.smtpPort,
      secure: true,
      auth: {
        user: mail.smtpUser,
        pass: mail.smtpPassword,
      },
    });
  }
}
