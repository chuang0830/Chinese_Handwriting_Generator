export class CloudStorageError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "CloudStorageError";
  }
}
export function storageFailure(error: unknown): CloudStorageError {
  if (error instanceof CloudStorageError) return error;
  // Never serialize SDK messages: they can contain endpoints, bucket names or credentials.
  const name = error instanceof Error ? error.name : "";
  // Inspect only known Node network codes, including SDK-wrapped causes.
  // Never return arbitrary error messages, hosts or nested objects.
  let cause: unknown = error;
  for (
    let depth = 0;
    depth < 4 && cause && typeof cause === "object";
    depth++
  ) {
    const code = "code" in cause ? cause.code : undefined;
    if (code === "ENOTFOUND" || code === "EAI_AGAIN")
      return new CloudStorageError(
        "R2_DNS_ERROR",
        "無法解析 R2 S3 端點（DNS）。請確認 R2_ENDPOINT，並檢查目前環境的網路與 DNS 連線。",
        503,
      );
    if (
      code === "ECONNREFUSED" ||
      code === "ENETUNREACH" ||
      code === "EHOSTUNREACH"
    )
      return new CloudStorageError(
        "R2_NETWORK_ERROR",
        "無法連線到 R2 S3 端點，請檢查網路或防火牆設定。",
        503,
      );
    cause = "cause" in cause ? cause.cause : undefined;
  }

  if (["AbortError", "TimeoutError", "RequestTimeout"].includes(name))
    return new CloudStorageError(
      "R2_TIMEOUT",
      "R2 連線逾時，請稍後重試。",
      504,
    );
  if (
    [
      "AccessDenied",
      "InvalidAccessKeyId",
      "SignatureDoesNotMatch",
      "CredentialsProviderError",
    ].includes(name)
  )
    return new CloudStorageError(
      "R2_ACCESS_DENIED",
      "無法讀取 R2，請管理者檢查 API Token 與儲存桶讀取權限。",
      503,
    );
  if (name === "NoSuchBucket")
    return new CloudStorageError(
      "R2_BUCKET_UNAVAILABLE",
      "R2 儲存桶無法使用，請管理者檢查設定。",
      503,
    );
  return new CloudStorageError(
    "R2_UNAVAILABLE",
    "暫時無法讀取雲端字庫，請稍後重試。",
    503,
  );
}
