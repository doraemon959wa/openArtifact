export interface AppEnv {
  DB: D1Database
  FILES: R2Bucket
  UNLOCK_RATE_LIMITER: RateLimit
  /** Sign-in codes mailed to one address. */
  SIGN_IN_EMAIL_RATE_LIMITER: RateLimit
  /** Sign-in codes asked for from one network address. */
  SIGN_IN_ADDRESS_RATE_LIMITER: RateLimit
  /** Abuse reports sent from one network address. */
  REPORT_RATE_LIMITER: RateLimit
  /** Shared-data writes by visitors who are not signed in, from one network address. */
  SHARED_DATA_WRITE_RATE_LIMITER: RateLimit
  SHARED_DATA_PERSON_RATE_LIMITER: RateLimit
  USERCONTENT_ORIGIN: string
  /** Where the MCP Worker runs; the settings page shows agents this address. */
  MCP_ORIGIN: string
  /** Optional public HTTPS origin when running behind a TLS-terminating reverse proxy. */
  APP_ORIGIN?: string
  BETTER_AUTH_SECRET: string
  /** Shared with the usercontent Worker, which checks the signed file URLs the app hands out. */
  USERCONTENT_SIGNING_KEY: string
  /** Comma-separated email domains whose people may create an account, or "*" for any address; unset lets only the founder sign up. */
  ALLOWED_EMAIL_DOMAINS?: string
  /** Comma-separated emails allowed to edit deployment-wide settings; unset grants access to the earliest registered account. */
  INSTANCE_ADMIN_EMAILS?: string
  /** Set to "true" to disable email OTP sign-in when at least one SSO/OAuth provider is active. */
  DISABLE_EMAIL_SIGN_IN?: string
  /** Optional shared workspace ID that new accounts automatically join and land in by default. */
  DEFAULT_WORKSPACE_ID?: string
  /** Optional positive integer overriding the default 24-hour publish limit per person (300). */
  PUBLISHES_PER_PERSON_PER_DAY?: string
  /** "console" prints mail to the log for local development; "cloudflare" sends through the EMAIL binding. */
  MAILER?: string
  /** Cloudflare Email Service binding, used when MAILER is "cloudflare". */
  EMAIL?: SendEmail
  /** Where abuse reports on public pages are mailed, for the operator; unset stores them without mailing anyone. */
  ABUSE_REPORT_EMAIL?: string
  /** Sender for MAILER=cloudflare, on a domain verified in Cloudflare Email Service. */
  MAIL_FROM?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Company SSO through any OpenID Connect provider (Okta, Azure AD, Feishu, DingTalk, ...). */
  OIDC_DISCOVERY_URL?: string
  OIDC_CLIENT_ID?: string
  OIDC_CLIENT_SECRET?: string
  OIDC_DISPLAY_NAME?: string
  /** The interface language when neither the person nor their browser picks one: "zh-CN" (the default) or "en". */
  DEFAULT_LOCALE?: string
  /** Workers AI, which translates a title such as a Chinese one into the English words of its address; unbound in local development. */
  AI?: Ai
}
