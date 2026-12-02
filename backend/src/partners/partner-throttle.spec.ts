import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partnerLimit, testing } from './partner-throttle.js';

const ENV = { GUMBALL_OAUTH_CLIENT_ID: 'gumball-dev', GUMBALL_OAUTH_CLIENT_SECRET: 'secret-value', GUMBALL_OAUTH_REDIRECT_URIS: 'https://gumball.test/auth/toffee' };

describe('서비스 서버 API 요청 제한(점검 6차 Q3)', () => {
  const saved = { ...process.env };
  beforeEach(() => Object.assign(process.env, ENV));
  afterEach(() => {
    process.env = { ...saved };
  });

  it('비밀값이 맞을 때만 서비스로 셈 — 틀리거나 없으면 IP 단위', () => {
    expect(testing.verifiedPartner({ body: { clientId: 'gumball-dev', clientSecret: 'secret-value' } })).toBe('gumball');
    expect(testing.verifiedPartner({ body: { clientId: 'gumball-dev', clientSecret: 'wrong' } })).toBeNull();
    expect(testing.verifiedPartner({ body: { clientId: 'gumball-dev' } })).toBeNull();
    expect(testing.verifiedPartner({})).toBeNull();
  });

  it('서비스 단위 한도는 환경 변수로 바꿀 수 있고, 이상한 값이면 기본값', () => {
    expect(partnerLimit('TOKEN', 600, {})).toBe(600);
    expect(partnerLimit('TOKEN', 600, { PARTNER_RATE_LIMIT_TOKEN: '1200' })).toBe(1200);
    expect(partnerLimit('TOKEN', 600, { PARTNER_RATE_LIMIT_TOKEN: 'x' })).toBe(600);
    expect(partnerLimit('TOKEN', 600, { PARTNER_RATE_LIMIT_TOKEN: '0' })).toBe(600);
  });
});
