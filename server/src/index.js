import "dotenv/config";
import path from "path";
import express from "express";
import cors from "cors";
import { checkDbConnection, formatError } from "./db.js";
import { logger } from "./logger.js";
import campaignsRouter from "./routes/campaigns.js";
import adsRouter from "./routes/ads.js";
import { redirectRouter, qrApiRouter } from "./routes/qr.js";
import aiRouter from "./routes/ai.js";
import compareRouter from "./routes/compare.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));

// Раздача загруженных макетов листовок
const UPLOADS_DIR = path.resolve(import.meta.dirname, "..", "uploads");
app.use("/uploads", express.static(UPLOADS_DIR));

// Проверка состояния сервера и БД
app.get("/api/health", async (_req, res) => {
  try {
    const dbTime = await checkDbConnection();
    res.json({ ok: true, db: "connected", dbTime });
  } catch (err) {
    res.status(500).json({ ok: false, db: "error", error: formatError(err) });
  }
});

// Основные маршруты API
app.use("/api/campaigns", campaignsRouter);
app.use("/api/ads", adsRouter);
app.use("/api/ads", aiRouter);
app.use("/api/qr", qrApiRouter);
app.use("/api/compare", compareRouter);

// Публичный маршрут QR-редиректов
app.use("/r", redirectRouter);

// Централизованный обработчик ошибок
app.use((err, _req, res, _next) => {
  const msg = formatError(err);
  logger.error("Необработанная ошибка API", msg);
  res.status(err.status || 500).json({
    error: msg || "Внутренняя ошибка сервера",
  });
});

app.listen(PORT, async () => {
  logger.info(`Сервер HitRate запущен на порту ${PORT}`);
  try {
    await checkDbConnection();
    logger.info("Подключение к PostgreSQL успешно установлено");
  } catch (err) {
    logger.warn("PostgreSQL пока недоступен (проверьте DATABASE_URL или запустите docker compose up -d)", formatError(err));
  }
});
