import http from 'k6/http';
import { check, sleep } from 'k6'; // 新增 sleep

// 新增測試設定
export const options = {
  stages: [
    { duration: '10s', target: 10 },
    { duration: '20s', target: 30 },
    { duration: '10s', target: 0 },
  ],

  thresholds: {
    http_req_duration: ['p(95)<10'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};
export default function () {
  const response = http.get('http://host.docker.internal:4001/health');

  check(response, {
    'HTTP status is 200': (res) => res.status === 200,
    'API code is 1': (res) => res.status === 200 && res.json('code') === 1,
    'Health status is ok': (res) => res.status === 200 && res.json('data.status') === 'ok',
  });

  // sleep(1); // 新增等待時間
}
