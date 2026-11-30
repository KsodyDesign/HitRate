import crypto from "crypto";
import QRCode from "qrcode";
import { Router } from "express";
import { query, pool } from "../db.js";
import { logger } from "../logger.js";

const BOT_PATTERN = /(bot|crawler|spider|preview|facebookexternalhit|telegrambot|whatsapp|curl|wget|python-requests|headless)/i;

function isValidHttpUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export const redirectRouter = Router();
export const qrApiRouter = Router();

// Быстрый постоянный редирект: GET /r/:code
redirectRouter.get("/:code", async (req, res) => {
  try {
    const code = String(req.params.code || "").trim();
    const { rows } = await query(
      `SELECT q.id, q.target_url, a.status AS ad_status
       FROM qr_links q
       JOIN ads a ON a.id = q.ad_id
       WHERE q.short_code = $1`,
      [code]
    );

    if (!rows.length) {
      return res.status(404).send("QR-ссылка не найдена");
    }

    const link = rows[0];
    const ua = String(req.headers["user-agent"] || "");
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "");
    const isBot = BOT_PATTERN.test(ua);
    // Тестовый переход, если объявление ещё в черновике или передан ?test=1
    const isTest = req.query.test === "1" || link.ad_status === "draft";
    const visitorHash = crypto.createHash("sha256").update(`${ip}|${ua}`).digest("hex").slice(0, 32);

    // 302 редирект строго без кеширования браузером, чтобы смена ссылки работала сразу
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    res.redirect(302, link.target_url);

    // Пишем клик в PostgreSQL асинхронно, не задерживая переход пользователя
    query(
      `INSERT INTO qr_clicks (qr_link_id, is_test, is_bot, visitor_hash, user_agent)
       VALUES ($1, $2, $3, $4, $5)`,
      [link.id, isTest, isBot, visitorHash, ua.slice(0, 500)]
    ).catch((err) => logger.error("Ошибка записи клика в БД", err.message));
  } catch (err) {
    logger.error("Ошибка при редиректе QR", err.message);
    return res.status(500).send("Внутренняя ошибка сервера");
  }
});

// Получить QR-код объявления в формате DataURL (PNG) или SVG
qrApiRouter.get("/:adId/image", async (req, res, next) => {
  try {
    const adId = Number(req.params.adId);
    const format = req.query.format === "svg" ? "svg" : "png";

    const { rows } = await query("SELECT short_code FROM qr_links WHERE ad_id = $1", [adId]);
    if (!rows.length) return res.status(404).json({ error: "QR-код не найден" });

    const baseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
    const fullUrl = `${baseUrl}/r/${rows[0].short_code}`;

    if (format === "svg") {
      const svg = await QRCode.toString(fullUrl, { type: "svg", margin: 2, width: 400 });
      res.type("image/svg+xml").send(svg);
    } else {
      const pngBuffer = await QRCode.toBuffer(fullUrl, { type: "png", margin: 2, width: 600, errorCorrectionLevel: "M" });
      res.type("image/png").send(pngBuffer);
    }
  } catch (err) {
    next(err);
  }
});

// Изменить целевой URL для QR с сохранением в историю
qrApiRouter.patch("/:adId/target", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const adId = Number(req.params.adId);
    const newUrl = String(req.body.target_url || "").trim();

    if (!isValidHttpUrl(newUrl)) {
      return res.status(400).json({ error: "Укажите корректный URL (http:// или https://)" });
    }

    await client.query("BEGIN");

    const cur = await client.query("SELECT id, target_url FROM qr_links WHERE ad_id = $1", [adId]);
    if (!cur.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "QR-ссылка не найдена" });
    }

    const link = cur.rows[0];
    if (link.target_url !== newUrl) {
      await client.query("UPDATE qr_links SET target_url = $1 WHERE id = $2", [newUrl, link.id]);
      await client.query(
        `INSERT INTO qr_redirect_history (qr_link_id, old_url, new_url)
         VALUES ($1, $2, $3)`,
        [link.id, link.target_url, newUrl]
      );
    }

    await client.query("COMMIT");
    res.json({ ok: true, target_url: newUrl });
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
});

// Проверка: было ли тестовое сканирование по этому QR (или имитация тестового перехода)
qrApiRouter.post("/:adId/test-scan", async (req, res, next) => {
  try {
    const adId = Number(req.params.adId);
    const { rows } = await query("SELECT id FROM qr_links WHERE ad_id = $1", [adId]);
    if (!rows.length) return res.status(404).json({ error: "QR-ссылка не найдена" });

    await query(
      `INSERT INTO qr_clicks (qr_link_id, is_test, is_bot, visitor_hash, user_agent)
       VALUES ($1, TRUE, FALSE, 'test-check', 'HitRate-Desktop-Test')`,
      [rows[0].id]
    );
    res.json({ ok: true, message: "Тестовый переход зафиксирован и исключён из аналитики" });
  } catch (err) {
    next(err);
  }
});
