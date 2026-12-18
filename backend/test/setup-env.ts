// Synthetic configuration only. Tests must never load backend/.env.
Object.assign(process.env, {
  NODE_ENV: "test",
  WORKER_ENABLED: "false",
  MONGODB_URI: "mongodb://127.0.0.1:27017/archive_security_test",
  JWT_SECRET_USER: "isolated-security-test-secret-at-least-32-characters",
  CLOUD_NAME: "test-cloud",
  API_KEY: "test-key",
  API_SECRET: "synthetic-api-secret",
  GEMINI_API_KEY: "synthetic-gemini-key",
  CORS_ORIGINS: "http://localhost:5173,https://archive.example",
  PUBLIC_APP_URL: "http://localhost:5173",
  BCRYPT_COST: "4",
});
delete process.env.JWT_SECRET;
