import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class CaptchaService {
  constructor(private readonly configService: ConfigService) {}

  async verify(token: string, remoteIp?: string): Promise<void> {
    const mode = this.configService.get<string>('CAPTCHA_MODE', 'dev');
    if (!token || token.trim().length < 4) {
      throw new BadRequestException('Invalid CAPTCHA verification token');
    }

    if (mode === 'dev') {
      if (token === 'fail-captcha') {
        throw new BadRequestException('CAPTCHA verification failed');
      }
      return;
    }

    const secret = this.configService.get<string>('TURNSTILE_SECRET_KEY');
    if (!secret) {
      throw new BadRequestException('CAPTCHA provider is not configured');
    }

    const form = new URLSearchParams({
      secret,
      response: token,
    });
    if (remoteIp) {
      form.set('remoteip', remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      throw new BadRequestException('CAPTCHA verification failed');
    }
  }
}
