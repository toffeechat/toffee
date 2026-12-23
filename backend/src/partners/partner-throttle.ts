import type { ExecutionContext } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { authenticateClient } from './partner-clients.js';

/**
 * 서비스 서버 API 요청 제한(2026-12-02 점검 6차 Q3, 사용자 결정 "10배로") — 예전엔 IP 단위라 검볼 사용자 전체가 검볼 서버 IP 하나의
 * 한도(토피로 로그인 분당 60명·구독 확인 분당 600번)를 나눠 써서, 선예매가 몰리면 429로 구독 확인이 실패할 수 있었음.
 * 비밀값 확인이 끝난 요청은 서비스(partner) 단위로 세고 한도를 크게, 확인에 실패한 요청은 지금처럼 IP 단위·작은 한도
 * (비밀값을 맞혀 보려는 시도는 계속 막힘). 서비스 단위 한도는 환경 변수로 바꿀 수 있음(`PARTNER_RATE_LIMIT_<이름>`, 1분당).
 */
interface PartnerRequest {
  ip?: string;
  body?: { clientId?: unknown; clientSecret?: unknown };
}

function verifiedPartner(req: PartnerRequest): string | null {
  const { clientId, clientSecret } = req.body ?? {};
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') return null;
  return authenticateClient(clientId, clientSecret)?.partner ?? null;
}

export function partnerLimit(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env[`PARTNER_RATE_LIMIT_${name}`]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** name: 환경 변수 이름 끝(TOKEN·SUBSCRIPTIONS·REVOKE), partnerDefault: 서비스 단위 기본 한도, ipLimit: 확인 실패 요청의 IP 단위 한도 */
export function PartnerThrottle(name: string, partnerDefault: number, ipLimit: number) {
  return Throttle({
    default: {
      ttl: 60_000,
      limit: (context: ExecutionContext) => (verifiedPartner(context.switchToHttp().getRequest<PartnerRequest>()) ? partnerLimit(name, partnerDefault) : ipLimit),
      getTracker: (req: Record<string, unknown>) => {
        const partner = verifiedPartner(req as PartnerRequest);
        return partner ? `partner:${partner}` : String((req as PartnerRequest).ip ?? 'unknown');
      },
    },
  });
}

export const testing = { verifiedPartner };
