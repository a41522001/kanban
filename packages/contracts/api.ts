/** 單一欄位的驗證錯誤資訊。 */
export interface FieldError<TValue = unknown> {
  value: TValue | null;
  messages: string[];
}
/** API 對外使用的結果代碼。 */
export enum ApiCode {
  /** 請求成功 */
  Success = 1,
  /** DTO 或 request payload 驗證失敗 */
  ValidationError = 1000,
  /** 帳號或密碼錯誤 */
  InvalidCredentials = 2001,
  /** Email 已被註冊 */
  EmailAlreadyRegistered = 2002,
  /** 尚未登入、Session 不存在或已失效 */
  Unauthenticated = 2003,
  /** 驗證連結無效、已過期或已使用 */
  AuthVerifyFail = 2004,
  /** 密碼正確，但信箱尚未驗證 */
  EmailVerificationRequired = 2005,
  /** 驗證信重寄冷卻中 */
  EmailVerificationCooldown = 2006,
  /** 帳號已建立，但驗證信未能入列 */
  SignupEmailQueueFailed = 2007,
  /** 重寄驗證信未能入列 */
  VerificationEmailQueueFailed = 2008,
  /** 登入嘗試次數過多，暫時無法登入 */
  LoginRateLimited = 2009,
  /** 註冊次數過多，暫時無法註冊 */
  SignupRateLimited = 2010,
  /** 密碼重設連結已無法使用 */
  PasswordResetTokenInvalid = 2011,
  /** 找不到自己可存取的資源 */
  ResourceNotFound = 3001,
  /** 未被 AppException 明確分類的預期 HTTP 錯誤 */
  RequestError = 4000,
  /** 未預期的伺服器錯誤 */
  InternalError = 5000,
  /** Avatar 無法解碼、真實格式不符、動圖或尺寸／像素超限 */
  AvatarInvalidImage = 6001,
  /** Avatar 檔案超過大小上限 */
  AvatarFileTooLarge = 6002,
  /** Avatar declared MIME 不在允許清單 */
  AvatarUnsupportedType = 6003,
  /** Avatar 上傳超過頻率限制 */
  AvatarRateLimited = 6004,
  /** Avatar 寫檔或資料庫暫時失敗 */
  AvatarStorageUnavailable = 6005,
  /** 卡片已被其他人修改，expectedVersion 與目前版本不符 */
  CardVersionConflict = 7001,
  /** 專案的卡片類別已達 50 個上限 */
  CardCategoryLimitExceeded = 7002,
  /** 移動卡片時 afterCardId 已不在目標欄位（被移走或封存），看板需要重新載入 */
  CardMoveConflict = 7003,
  /** 移動欄位時 afterColumnId 已不在同一專案（被封存），看板需要重新載入 */
  ColumnMoveConflict = 7004,
  /** 欄位內容已變更，expectedVersion 與目前版本不符 */
  ColumnVersionConflict = 7005,
  /** 封存確認後欄位內的未封存卡片集合已改變 */
  ColumnCardsConflict = 7006,
  /** 單獨封存的卡片必須先還原原欄位 */
  CardRestoreColumnArchived = 7007,
  /** 專案必須至少保留一位 OWNER，無法降級、移除或離開最後一位 OWNER */
  ProjectLastOwnerConflict = 8001,
}
/** 以欄位名稱索引的驗證錯誤集合。 */
export type FieldErrors = Record<string, FieldError>;

/** 所有 API 回應共用的外層結構。 */
export interface ApiResponse<TData> {
  code: ApiCode;
  data: TData | null;
  message: string;
  time: string;
  error: FieldErrors | null;
}
/** 較簡化的 API 結果型別，適合非標準回應或前端處理結果。 */
export interface ApiResult<T> {
  data?: T;
  message?: string;
  code?: ApiCode;
}
