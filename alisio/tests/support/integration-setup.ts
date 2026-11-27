import "dotenv/config";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-123";
process.env.DATA_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.PAYMENT_PROVIDER = "dev";
process.env.PAYMENT_WEBHOOK_SECRET ??= "test-webhook-secret-123456";
process.env.EMAIL_PROVIDER = "console";
process.env.STORAGE_PROVIDER = "local";
process.env.DEMO_SUPPLIERS_ENABLED = "true";
process.env.APP_ENV = "development";
process.env.FX_PROVIDER = "static";
process.env.FX_STATIC_RATES = '{"USD":5,"EUR":6}';
process.env.LOG_LEVEL = "error";
