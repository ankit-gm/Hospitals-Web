# Redis Persistence & Durability Architecture

## AOF Configuration
The Redis container in `infra/docker-compose.yml` enables Append-Only File (AOF) persistence with `everysec` fsync durability:

```
redis-server --appendonly yes --appendfsync everysec --requirepass ...
```

- **Append-Only Log (`--appendonly yes`):** Every write operation (BullMQ delayed reminder jobs, job state transitions, refresh token reuse-detection revocations, OTP rate counters, active slot locks) is appended to AOF in `/data`.
- **Fsync Policy (`--appendfsync everysec`):** Flushes AOF buffers to disk every second — limiting worst-case data loss on abrupt node crash to <= 1 second without blocking event-loop writes on every command.
- **Noeviction Policy for BullMQ:** Production deployments must keep `maxmemory-policy noeviction` so BullMQ delayed jobs (`reminder-24h-*`, `reminder-2h-*`) and JWT refresh-family revocation keys are never evicted under memory pressure.

## Recovery & Reminder Reconciliation
Even with AOF persistence, if Redis is wiped, replaced, or restored from a slightly older volume snapshot:
1. `SlotLock` records in PostgreSQL are checked alongside Redis keys during `BookingsService.getDoctorSlots`.
2. `NotificationsService.reconcileMissingReminders()` runs periodically (every 15 minutes) to scan upcoming `CONFIRMED` / `SYNC_QUEUED` `BookingIntent` rows in PostgreSQL, verify which `REMINDER_24H` / `REMINDER_2H` jobs are neither already marked `SENT` in `NotificationLog` nor queued in BullMQ, and recreate the missing delayed jobs deterministically by `jobId`.
