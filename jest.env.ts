// Runs before every test file, before any module reads the environment.
//
// next/jest loads .env files, and a developer's file can turn on real
// services. Tests must never call a paid API, write to a real database, or
// send email, so this file turns all of them off, whatever the files say.
process.env.AI_PROVIDER = 'mock';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DATABASE_URL;
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASSWORD;
delete process.env.EMAIL_FROM;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
delete process.env.ADMIN_EMAILS;
