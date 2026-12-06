import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const WEB_URL = __ENV.WEB_URL || 'http://127.0.0.1:3100';
const BFF_URL = __ENV.BFF_URL || 'http://127.0.0.1:4100/api/v1';

export const webDuration = new Trend('web_req_duration', true);
export const bffDuration = new Trend('bff_search_duration', true);
export const unexpectedErrors = new Rate('unexpected_errors');

export const options = {
  scenarios: {
    public_web_pages: {
      executor: 'constant-vus',
      exec: 'browsePublicWeb',
      vus: 20,
      duration: '10s',
    },
    bff_search_and_catalog: {
      executor: 'shared-iterations',
      exec: 'queryBffSearch',
      vus: 5,
      // Stay within BFF per-IP global ThrottlerGuard (100/60s) from single load generator IP
      iterations: 80,
      maxDuration: '20s',
    },
  },
  thresholds: {
    unexpected_errors: ['rate==0'],
    web_req_duration: ['p(95)<300'],
    bff_search_duration: ['p(95)<200'],
  },
};

export function browsePublicWeb() {
  const routes = [`${WEB_URL}/en`, `${WEB_URL}/en/departments`, `${WEB_URL}/en/doctors`, `${WEB_URL}/hi`];
  const target = routes[(__VU + __ITER) % routes.length];
  const res = http.get(target);
  webDuration.add(res.timings.duration);
  const ok = check(res, { 'web 200 OK': (r) => r.status === 200 });
  unexpectedErrors.add(!ok);
}

export function queryBffSearch() {
  const endpoints = [
    `${BFF_URL}/public/departments?locale=en`,
    `${BFF_URL}/public/doctors?locale=en`,
    `${BFF_URL}/public/search?q=cardiology&locale=en`,
    `${BFF_URL}/public/search?q=orthopaedics&locale=hi`,
  ];
  const target = endpoints[(__VU + __ITER) % endpoints.length];
  const res = http.get(target);
  bffDuration.add(res.timings.duration);
  const ok = check(res, { 'bff search/catalog 200 OK': (r) => r.status === 200 });
  unexpectedErrors.add(!ok);
}
