import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  /** Runtime role, subject to RLS. */
  DATABASE_URL: z.string().min(1),
  /** Owner role. The worker needs it for the pg-boss schema. */
  DATABASE_URL_ADMIN: z.string().min(1).optional(),
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Public origin the browser uses, e.g. https://app.example.com */
  BETTER_AUTH_URL: z.url(),
  /** Built web app served in production. */
  WEB_DIST: z.string().default('../web/dist'),
  /**
   * Build files of earlier releases (`<dir>/assets/…`), kept by deploy/deploy.sh so a
   * page opened before a deploy can still load the screens it hasn't opened yet.
   */
  ASSET_ARCHIVE: z.string().optional(),

  /** Where uploaded files go: a local directory, or S3-compatible storage (R2, MinIO). */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Local driver: directory for uploads, e.g. a Docker volume. */
  FILE_DIR: z.string().default('./data/files'),
  S3_ENDPOINT: z.url().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  /** Email through Resend. Without both, emails are logged and skipped. */
  RESEND_API_KEY: z.string().optional(),
  /** Sender, e.g. "Fabrikasi <noreply@example.com>" on a domain verified in Resend. */
  EMAIL_FROM: z.string().optional(),
  /** `log` prints emails to the console and treats them as sent: for trying the flow locally. */
  EMAIL_TRANSPORT: z.enum(['resend', 'log']).default('resend'),

  /** "Masuk dengan Google", shown only when both are set. Redirect URI: {BETTER_AUTH_URL}/api/auth/callback/google */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  /** Subscription payments through Xendit (VA, QRIS, e-wallet). Webhook: {BETTER_AUTH_URL}/api/webhooks/xendit */
  XENDIT_SECRET_KEY: z.string().optional(),
  XENDIT_CALLBACK_TOKEN: z.string().optional(),
  /** Without a gateway: where tenants transfer to, shown on the billing page. */
  BILLING_TRANSFER_INFO: z
    .string()
    .default('Transfer ke rekening Fabrikasi, lalu kirim bukti ke support.'),
  /**
   * Organization slug whose company website is this server's home page: visitors who are not
   * signed in see it at `/`, signed-in people get the app. Unset: `/` is always the app.
   */
  HOME_SITE: z
    .string()
    .optional()
    .transform((v) => v || undefined),

  /**
   * AI assistant. The model is `provider:model`, chosen by a platform admin; this is
   * the default until one does. Each provider needs its key; without it the assistant is off.
   */
  AI_CHAT_MODEL: z.string().default('anthropic:claude-opus-5-5'),
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  /** Any OpenAI-compatible API (OpenRouter, DeepSeek, a local model): `compatible:<model>`. */
  AI_COMPATIBLE_BASE_URL: z.url().optional(),
  AI_COMPATIBLE_API_KEY: z.string().optional(),
  /** Who runs that API, named in the consent text (e.g. "Sumopod (DeepSeek)"). */
  AI_COMPATIBLE_LABEL: z.string().optional(),
})

export const env = schema.parse(process.env)

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
