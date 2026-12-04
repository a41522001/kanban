import { defineScript } from 'redis';

export type ActivatePasswordResetTokenInput = {
  tokenKey: string;
  latestKey: string;
  jobId: string;
  tokenHash: string;
  userId: string;
  passwordFingerprint: string;
  expiresAtMs: number;
};

export type ValidatePasswordResetTokenInput = {
  tokenKey: string;
  latestKey: string;
  userId: string;
  tokenHash: string;
  passwordFingerprint: string;
};

export const ACTIVATE_PASSWORD_RESET_TOKEN_SCRIPT = defineScript({
  SCRIPT: `
    -- 1. 讀取兩個 key 和五個參數
    local tokenKey = KEYS[1]
    local latestKey = KEYS[2]
    local jobId = ARGV[1]
    local tokenHash = ARGV[2]
    local userId = ARGV[3]
    local passwordFingerprint = ARGV[4]
    local expiresAtMs = tonumber(ARGV[5])

    -- 2. 在寫入前檢查連結是否已到期
    local time = redis.call('TIME')
    local nowMs = tonumber(time[1]) * 1000
      + math.floor(tonumber(time[2]) / 1000)

    if expiresAtMs <= nowMs then
      return 0
    end

    -- 3. 比較這個帳號上一次啟用的 job
    local latestJobId = redis.call('HGET', latestKey, 'jobId')

    if latestJobId then
      if #jobId < #latestJobId
        or (#jobId == #latestJobId and jobId < latestJobId) then
        return 0
      end

      if jobId == latestJobId then
        if redis.call('HGET', latestKey, 'tokenHash') ~= tokenHash then
          return 0
        end

        return redis.call('EXISTS', tokenKey)
      end
    end

    -- 4. 啟用新連結，並把它標為最新
    local tokenData = cjson.encode({
      userId = userId,
      passwordFingerprint = passwordFingerprint,
      expiresAtMs = expiresAtMs
    })

    redis.call('SET', tokenKey, tokenData, 'PXAT', ARGV[5])
    redis.call('HSET', latestKey, 'jobId', jobId, 'tokenHash', tokenHash)
    return 1
  `,
  NUMBER_OF_KEYS: 2,
  parseCommand(parser, input: ActivatePasswordResetTokenInput) {
    parser.pushKey(input.tokenKey);
    parser.pushKey(input.latestKey);

    parser.push(input.jobId);
    parser.push(input.tokenHash);
    parser.push(input.userId);
    parser.push(input.passwordFingerprint);
    parser.push(input.expiresAtMs.toString());
  },
  transformReply(reply: number): boolean {
    return reply === 1;
  },
});

export const VALIDATE_PASSWORD_RESET_TOKEN_SCRIPT = defineScript({
  SCRIPT: `
    local raw = redis.call('GET', KEYS[1])
    if not raw then
      return 0
    end

    local ok, tokenData = pcall(cjson.decode, raw)
    if not ok or type(tokenData) ~= 'table' then
      return 0
    end

    -- 1. 確認帳號與目前的密碼指紋
    if tokenData.userId ~= ARGV[1]
      or tokenData.passwordFingerprint ~= ARGV[3] then
      return 0
    end

    -- 2. 確認連結還沒到期
    local time = redis.call('TIME')
    local nowMs = tonumber(time[1]) * 1000
      + math.floor(tonumber(time[2]) / 1000)

    if type(tokenData.expiresAtMs) ~= 'number'
      or tokenData.expiresAtMs <= nowMs then
      return 0
    end

    -- 3. 確認這條連結仍是最新的
    local latestTokenHash = redis.call('HGET', KEYS[2], 'tokenHash')
    if latestTokenHash ~= ARGV[2] then
      return 0
    end

    return 1
  `,
  NUMBER_OF_KEYS: 2,
  parseCommand(parser, input: ValidatePasswordResetTokenInput) {
    parser.pushKey(input.tokenKey);
    parser.pushKey(input.latestKey);

    parser.push(input.userId);
    parser.push(input.tokenHash);
    parser.push(input.passwordFingerprint);
  },
  transformReply(reply: number): boolean {
    return reply === 1;
  },
});

export const PASSWORD_RESET_SCRIPTS = {
  activatePasswordResetToken: ACTIVATE_PASSWORD_RESET_TOKEN_SCRIPT,
  validatePasswordResetToken: VALIDATE_PASSWORD_RESET_TOKEN_SCRIPT,
};
