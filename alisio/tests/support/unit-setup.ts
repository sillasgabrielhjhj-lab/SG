// Variáveis mínimas para importar módulos de servidor nos testes unitários (sem conexão real).
process.env.DATABASE_URL ??= "postgresql://unit:unit@localhost:5432/unit_test";
process.env.AUTH_SECRET ??= "unit-test-secret-unit-test-secret-1234";
process.env.DATA_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
process.env.LOG_LEVEL ??= "error";
