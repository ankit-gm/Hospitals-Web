import crypto from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { maskMobile } from '@hospital-website/shared';

export interface NotificationDispatchResult {
  providerMessageId: string;
  mode: 'sandbox' | 'live';
}

@Injectable()
export class NotificationProvidersService {
  private readonly logger = new Logger(NotificationProvidersService.name);

  constructor(private readonly configService: ConfigService) {}

  async sendSmsMsg91(params: {
    mobileE164: string;
    templateKey: string;
    variables: Record<string, string>;
  }): Promise<NotificationDispatchResult> {
    const authKey = this.configService.get<string>('MSG91_AUTH_KEY', '');
    if (!authKey) {
      const id = `msg91-sandbox-${crypto.randomUUID().slice(0, 8)}`;
      this.logger.log(
        `[Sandbox SMS] template=${params.templateKey} to=${maskMobile(params.mobileE164)} ref=${id}`,
      );
      return { providerMessageId: id, mode: 'sandbox' };
    }

    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: this.configService.get<string>('MSG91_OTP_TEMPLATE_ID', ''),
        recipients: [{ mobiles: params.mobileE164.replace('+', ''), ...params.variables }],
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      throw new Error(`MSG91 HTTP ${res.status}`);
    }
    return { providerMessageId: `msg91-${Date.now()}`, mode: 'live' };
  }

  async sendWhatsApp(params: {
    mobileE164: string;
    templateKey: string;
    variables: Record<string, string>;
  }): Promise<NotificationDispatchResult> {
    const token = this.configService.get<string>('WHATSAPP_ACCESS_TOKEN', '');
    const phoneId = this.configService.get<string>('WHATSAPP_PHONE_NUMBER_ID', '');
    if (!token || !phoneId) {
      const id = `wa-sandbox-${crypto.randomUUID().slice(0, 8)}`;
      this.logger.log(
        `[Sandbox WhatsApp] template=${params.templateKey} to=${maskMobile(params.mobileE164)} ref=${id}`,
      );
      return { providerMessageId: id, mode: 'sandbox' };
    }

    const apiUrl = this.configService.get<string>(
      'WHATSAPP_API_URL',
      `https://graph.facebook.com/v19.0/${phoneId}/messages`,
    );
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: params.mobileE164.replace('+', ''),
        type: 'template',
        template: { name: params.templateKey, language: { code: 'en' } },
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      throw new Error(`WhatsApp API HTTP ${res.status}`);
    }
    return { providerMessageId: `wa-${Date.now()}`, mode: 'live' };
  }

  async sendEmailAwsSes(params: {
    toEmail: string;
    templateKey: string;
    subject: string;
  }): Promise<NotificationDispatchResult> {
    const sesKey = this.configService.get<string>('AWS_SES_ACCESS_KEY_ID', '');
    if (!sesKey) {
      const id = `ses-sandbox-${crypto.randomUUID().slice(0, 8)}`;
      this.logger.log(`[Sandbox SES] template=${params.templateKey} ref=${id}`);
      return { providerMessageId: id, mode: 'sandbox' };
    }
    // Live SES SDK integration in Phase 6 production hardening
    return { providerMessageId: `ses-${Date.now()}`, mode: 'live' };
  }
}
