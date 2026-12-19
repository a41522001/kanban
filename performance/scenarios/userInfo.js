import http from 'k6/http';
import { check } from 'k6';
// 共用 API 網址
const BASE_URL = 'http://host.docker.internal:4001/v1/api';

// export const options = {
//   vus: 1,
//   duration: '30s',
//   noCookiesReset: true,
//   batch: 40,
//   batchPerHost: 40,
// };
export const options = {
  vus: 40,
  duration: '30s',
  noCookiesReset: true,
};
// 測試開始前執行一次
export function setup() {
  const payload = JSON.stringify({
    email: __ENV.EMAIL,
    password: __ENV.PASSWORD,
  });

  const response = http.post(`${BASE_URL}/auth/login`, payload, {
    headers: {
      'Content-Type': 'application/json',
    },
  });

  // ④ 確認登入成功
  if (response.status !== 200) {
    throw new Error(`登入失敗，HTTP Status: ${response.status}`);
  }

  // ⑤ 取得 Session Cookie
  const sessionId = response.cookies.sessionId?.[0]?.value;

  if (!sessionId) {
    throw new Error('登入成功，但未取得 sessionId');
  }

  return { sessionId };
}
// export default function (data) {
//   const jar = http.cookieJar();

//   if (__ITER === 0) {
//     jar.set(BASE_URL, 'sessionId', data.sessionId, {
//       path: '/',
//     });
//   }

//   const requests = Array.from({ length: 40 }, () => ['GET', `${BASE_URL}/user/userInfo`]);

//   const responses = http.batch(requests);

//   responses.forEach((response) => {
//     check(response, {
//       'HTTP status is 200': (res) => res.status === 200,
//       'API code is 1': (res) => res.status === 200 && res.json('code') === 1,
//       'Email exists': (res) => res.status === 200 && !!res.json('data.email'),
//     });
//   });
// }
export default function (data) {
  const jar = http.cookieJar();

  if (__ITER === 0) {
    jar.set(BASE_URL, 'sessionId', data.sessionId, {
      path: '/',
    });
  }

  const response = http.get(`${BASE_URL}/user/userInfo`);

  check(response, {
    'HTTP status is 200': (res) => res.status === 200,
    'API code is 1': (res) => res.status === 200 && res.json('code') === 1,
    'Email exists': (res) => res.status === 200 && !!res.json('data.email'),
  });
}
