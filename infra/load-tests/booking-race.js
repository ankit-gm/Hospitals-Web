import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BFF_URL = __ENV.BFF_URL || 'http://127.0.0.1:4100/api/v1';
const HMS_URL = __ENV.HMS_URL || 'http://127.0.0.1:4000/api/v1';
const HMS_SERVICE_EMAIL = __ENV.HMS_SERVICE_EMAIL || 'bff.service@hospital.local';
const HMS_SERVICE_PASSWORD = __ENV.HMS_SERVICE_PASSWORD || 'Hospital@2026!';
const LOCK_RACE_DATE = __ENV.LOCK_RACE_DATE || '2027-04-08'; // Thursday
const HMS_RACE_DATE = __ENV.HMS_RACE_DATE || '2027-04-15'; // Thursday

export const lockWins = new Counter('slot_lock_wins');
export const lockConflicts = new Counter('slot_lock_conflicts');
export const hmsBookWins = new Counter('hms_direct_book_wins');
export const hmsBookConflicts = new Counter('hms_direct_book_conflicts');
export const unexpected5xx = new Counter('unexpected_5xx');

export const options = {
  scenarios: {
    bff_slot_lock_race: {
      executor: 'per-vu-iterations',
      exec: 'raceBffLock',
      vus: 25,
      iterations: 1,
      maxDuration: '30s',
    },
    hms_appointment_db_race: {
      executor: 'per-vu-iterations',
      exec: 'raceHmsAppointment',
      vus: 25,
      iterations: 1,
      startTime: '3s',
      maxDuration: '30s',
    },
  },
  thresholds: {
    unexpected_5xx: ['count==0'],
    slot_lock_wins: ['count==1'],
    hms_direct_book_wins: ['count==1'],
  },
};

export function setup() {
  const loginRes = http.post(
    `${HMS_URL}/auth/login`,
    JSON.stringify({ email: HMS_SERVICE_EMAIL, password: HMS_SERVICE_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  const loginBody = JSON.parse(loginRes.body);
  const hmsToken = (loginBody.data || loginBody).accessToken;

  const usersRes = http.get(`${HMS_URL}/users?role=DOCTOR&limit=50`, {
    headers: { Authorization: `Bearer ${hmsToken}` },
  });
  const usersJson = JSON.parse(usersRes.body);
  const users = usersJson.items || usersJson.data || usersJson;
  const doc = users.find((u) => u.email === 'doctor.smith@hospital.local') || users[0];
  const doctorId = doc.id;
  const departmentId = (doc.department && doc.department.id) || doc.departmentId;

  const slotsRes = http.get(
    `${BFF_URL}/bookings/slots?doctorId=${encodeURIComponent(doctorId)}&date=${HMS_RACE_DATE}`,
  );
  const slotsJson = JSON.parse(slotsRes.body);
  const slot = slotsJson.slots.find((s) => s.available) || slotsJson.slots[0];

  const patRes = http.get(
    `${HMS_URL}/patients/lookup?mobile=${encodeURIComponent('+919819901001')}`,
    { headers: { Authorization: `Bearer ${hmsToken}` } },
  );
  const patBody = JSON.parse(patRes.body);
  const pats = patBody.data || patBody;

  return {
    hmsToken,
    doctorId,
    departmentId,
    branchId: slot.branchId,
    startTime: slot.startTime,
    endTime: slot.endTime,
    patientId: pats[0].id,
  };
}

export function raceBffLock(data) {
  const res = http.post(
    `${BFF_URL}/bookings/locks`,
    JSON.stringify({
      doctorId: data.doctorId,
      branchId: data.branchId,
      date: LOCK_RACE_DATE,
      startTime: data.startTime,
      endTime: data.endTime,
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      responseCallback: http.expectedStatuses(200, 201, 409),
    },
  );

  if (res.status === 201 || res.status === 200) {
    lockWins.add(1);
    const lock = JSON.parse(res.body);
    // Keep winning lock brief; cleanup happens in runner script
    check(lock, { 'winning lock has ownerToken': (l) => Boolean(l.ownerToken) });
  } else if (res.status === 409) {
    lockConflicts.add(1);
  } else if (res.status >= 500) {
    unexpected5xx.add(1);
  }
}

export function raceHmsAppointment(data) {
  const res = http.post(
    `${HMS_URL}/appointments`,
    JSON.stringify({
      patientId: data.patientId,
      doctorId: data.doctorId,
      departmentId: data.departmentId,
      branchId: data.branchId,
      appointmentDate: HMS_RACE_DATE,
      startTime: data.startTime,
      endTime: data.endTime,
      reason: 'k6 concurrency race test (auto-cleaned)',
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.hmsToken}`,
        'Idempotency-Key': `k6-race-vu-${__VU}-${Date.now()}`,
      },
      responseCallback: http.expectedStatuses(200, 201, 409),
    },
  );

  if (res.status === 201 || res.status === 200) {
    hmsBookWins.add(1);
  } else if (res.status === 409) {
    hmsBookConflicts.add(1);
  } else if (res.status >= 500) {
    unexpected5xx.add(1);
  }
}
