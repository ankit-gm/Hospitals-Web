import { Global, Module } from '@nestjs/common';
import { NotificationProvidersService } from './notification-providers';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  providers: [NotificationProvidersService, NotificationsService],
  exports: [NotificationProvidersService, NotificationsService],
})
export class NotificationsModule {}
