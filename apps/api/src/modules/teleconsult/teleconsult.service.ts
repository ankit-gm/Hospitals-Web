import crypto from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { HMS_ADAPTER_TOKEN, HmsAdapter } from '../hms-adapter/hms-adapter.interface';

const PRE_WINDOW_MS = 15 * 60 * 1000;
const POST_WINDOW_MS = 30 * 60 * 1000;

@Injectable()
export class TeleconsultService {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    @Inject(HMS_ADAPTER_TOKEN) private readonly hmsAdapter: HmsAdapter,
  ) {}

  private get dailyApiKey(): string {
    return this.configService.get<string>('DAILY_API_KEY', '');
  }

  private get dailyDomain(): string {
    return this.configService.get<string>('DAILY_DOMAIN', 'apollo-memorial.daily.co');
  }

  private assertWithinWindow(appointmentDate: string, startTime: string, endTime: string, now = new Date()) {
    const startMs = new Date(`${appointmentDate}T${startTime}:00+05:30`).getTime();
    const endMs = new Date(`${appointmentDate}T${endTime}:00+05:30`).getTime();
    const nowMs = now.getTime();

    if (nowMs < startMs - PRE_WINDOW_MS || nowMs > endMs + POST_WINDOW_MS) {
      throw new ForbiddenException(
        'Teleconsultation can only be joined from 15 minutes before until 30 minutes after the appointment slot',
      );
    }
    return {
      roomExpSec: Math.floor((endMs + POST_WINDOW_MS) / 1000),
    };
  }

  private async ensureDailyRoomAndToken(params: {
    roomName: string;
    userId: string;
    userName: string;
    isOwner: boolean;
    expSec: number;
  }): Promise<{ roomUrl: string; token: string; mode: 'daily' | 'sandbox' }> {
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const apiKey = this.dailyApiKey;

    if (!apiKey) {
      if (nodeEnv === 'production') {
        throw new ServiceUnavailableException('DAILY_API_KEY must be configured in production');
      }

      const secret = this.configService.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret');
      const payload = Buffer.from(
        JSON.stringify({
          r: params.roomName,
          u: params.userId,
          o: params.isOwner,
          exp: params.expSec,
        }),
      ).toString('base64url');
      const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
      return {
        roomUrl: `https://${this.dailyDomain}/${params.roomName}`,
        token: `${payload}.${sig}`,
        mode: 'sandbox',
      };
    }

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };

    const roomRes = await fetch('https://api.daily.co/v1/rooms', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: params.roomName,
        privacy: 'private',
        properties: {
          exp: params.expSec,
          eject_at_room_exp: true,
        },
      }),
      signal: AbortSignal.timeout(4000),
    });

    let roomUrl = `https://${this.dailyDomain}/${params.roomName}`;
    if (roomRes.ok) {
      const roomJson = (await roomRes.json()) as { url?: string };
      if (roomJson.url) roomUrl = roomJson.url;
    } else if (roomRes.status !== 400) {
      // 400 means room already exists cleanly
      throw new ServiceUnavailableException(`Daily.co room error HTTP ${roomRes.status}`);
    }

    const tokRes = await fetch('https://api.daily.co/v1/meeting-tokens', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        properties: {
          room_name: params.roomName,
          user_id: params.userId,
          user_name: params.userName,
          is_owner: params.isOwner,
          exp: params.expSec,
        },
      }),
      signal: AbortSignal.timeout(4000),
    });

    if (!tokRes.ok) {
      throw new ServiceUnavailableException(`Daily.co token error HTTP ${tokRes.status}`);
    }
    const tokJson = (await tokRes.json()) as { token?: string };
    if (!tokJson.token) {
      throw new ServiceUnavailableException('Daily.co did not return a meeting token');
    }

    return { roomUrl, token: tokJson.token, mode: 'daily' };
  }

  async joinAsPatient(params: {
    portalUserId: string;
    patientId: string;
    appointmentId: string;
    meta: { ipAddress: string; userAgent: string };
    now?: Date;
  }) {
    const appointments = await this.hmsAdapter.getAppointmentsByPatient(params.patientId);
    const apt = appointments.find((a) => a.id === params.appointmentId);
    if (!apt || apt.patientId !== params.patientId) {
      throw new NotFoundException('Appointment not found for linked patient');
    }
    if (apt.status === 'CANCELLED') {
      throw new ForbiddenException('Cancelled appointment cannot start teleconsultation');
    }

    const { roomExpSec } = this.assertWithinWindow(
      apt.appointmentDate,
      apt.startTime,
      apt.endTime,
      params.now,
    );

    const roomName = `consult-${apt.id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 32)}`;
    const session = await this.ensureDailyRoomAndToken({
      roomName,
      userId: `pat:${params.patientId}`,
      userName: 'Patient',
      isOwner: false,
      expSec: roomExpSec,
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.portalUserId,
        actorType: 'PATIENT',
        action: 'TELECONSULT_PATIENT_JOIN',
        resourceType: 'Appointment',
        resourceId: apt.id,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        metadata: { roomName, mode: session.mode },
      },
    });

    return {
      roomName,
      roomUrl: session.roomUrl,
      meetingToken: session.token,
      expiresAt: new Date(roomExpSec * 1000).toISOString(),
      role: 'patient' as const,
      mode: session.mode,
    };
  }

  /**
   * Issues a Daily owner token exclusively for the assigned consulting doctor of an appointment
   * within the active appointment window.
   */
  async issueDoctorToken(params: {
    patientId: string;
    appointmentId: string;
    doctorId: string;
    now?: Date;
  }) {
    const appointments = await this.hmsAdapter.getAppointmentsByPatient(params.patientId);
    const apt = appointments.find((a) => a.id === params.appointmentId);
    if (!apt || apt.patientId !== params.patientId) {
      throw new NotFoundException('Appointment not found');
    }
    if (apt.doctorId !== params.doctorId) {
      throw new ForbiddenException('Doctor is not assigned to this appointment');
    }
    if (apt.status === 'CANCELLED') {
      throw new ForbiddenException('Cancelled appointment cannot start teleconsultation');
    }

    const { roomExpSec } = this.assertWithinWindow(
      apt.appointmentDate,
      apt.startTime,
      apt.endTime,
      params.now,
    );

    const roomName = `consult-${apt.id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 32)}`;
    const session = await this.ensureDailyRoomAndToken({
      roomName,
      userId: `doc:${params.doctorId}`,
      userName: 'Consulting Doctor',
      isOwner: true,
      expSec: roomExpSec,
    });

    return {
      roomName,
      roomUrl: session.roomUrl,
      meetingToken: session.token,
      expiresAt: new Date(roomExpSec * 1000).toISOString(),
      role: 'doctor' as const,
      mode: session.mode,
    };
  }
}
