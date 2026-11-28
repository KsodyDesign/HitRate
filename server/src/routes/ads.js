import crypto from "crypto";
import path from "path";
import fs from "fs";
import multer from "multer";
import { Router } from "express";
import { query, pool } from "../db.js";

const UPLOADS_DIR = path.resolve(import.meta.dirname, "..", "..", "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || ".png").toLowerCase() || ".png";
    cb(null, `ad_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // до 20 МБ по ТЗ
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpeg|jpg|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error("Разрешены только изображения PNG, JPG или WEBP"));
  },
});

function generateShortCode() {
  return "hr" + crypto.randomBytes(3).toString("hex");
}

function isValidHttpUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const router = Router();

// Список объявлений (фильтры: campaignId, status, days)
router.get("/", async (req, res, next) => {
  try {
    const { campaignId, status, days } = req.query;
    const where = [];
    const params = [];

    if (campaignId) {
      params.push(Number(campaignId));
      where.push(`a.campaign_id = $${params.length}`);
    }
    if (status) {
      if (status === "inactive") {
        where.push(`a.status <> 'active'`);
      } else {
        params.push(String(status));
        where.push(`a.status = $${params.length}`);
      }
    }

    let clickTimeCondition = "";
    if (days && Number(days) > 0) {
      params.push(Number(days));
      clickTimeCondition = `AND cl.clicked_at >= NOW() - ($${params.length}::int * INTERVAL '1 day')`;
    }

    const whereClause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const sql = `
      SELECT
        a.*,
        c.name AS campaign_name,
        q.short_code,
        q.target_url,
        COALESCE(SUM(CASE WHEN cl.id IS NOT NULL AND NOT cl.is_test AND NOT cl.is_bot ${clickTimeCondition} THEN 1 ELSE 0 END), 0)::int AS valid_clicks,
        (
          SELECT ai.verdict FROM ai_analyses ai
          WHERE ai.ad_id = a.id ORDER BY ai.created_at DESC LIMIT 1
        ) AS ai_verdict,
        (
          SELECT ai.score FROM ai_analyses ai
          WHERE ai.ad_id = a.id ORDER BY ai.created_at DESC LIMIT 1
        ) AS ai_score
      FROM ads a
      JOIN campaigns c ON c.id = a.campaign_id
      LEFT JOIN qr_links q ON q.ad_id = a.id
      LEFT JOIN qr_clicks cl ON cl.qr_link_id = q.id
      ${whereClause}
      GROUP BY a.id, c.name, q.short_code, q.target_url
      ORDER BY a.created_at DESC
    `;

    const { rows } = await query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Подробная карточка объявления: KPI, график по дням, анализ ИИ, история
router.get("/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const adRes = await query(
      `SELECT a.*, c.name AS campaign_name, q.id AS qr_link_id, q.short_code, q.target_url
       FROM ads a
       JOIN campaigns c ON c.id = a.campaign_id
       LEFT JOIN qr_links q ON q.ad_id = a.id
       WHERE a.id = $1`,
      [id]
    );
    if (!adRes.rows.length) return res.status(404).json({ error: "Объявление не найдено" });

    const ad = adRes.rows[0];
    const qrLinkId = ad.qr_link_id;

    // Сводка кликов
    let stats = { total_clicks: 0, valid_clicks: 0, excluded_clicks: 0, unique_visitors: 0 };
    let daily = [];
    let history = [];

    if (qrLinkId) {
      const stRes = await query(
        `SELECT
           COUNT(*)::int AS total_clicks,
           COALESCE(SUM(CASE WHEN NOT is_test AND NOT is_bot THEN 1 ELSE 0 END), 0)::int AS valid_clicks,
           COALESCE(SUM(CASE WHEN is_test OR is_bot THEN 1 ELSE 0 END), 0)::int AS excluded_clicks,
           COUNT(DISTINCT CASE WHEN NOT is_test AND NOT is_bot THEN visitor_hash END)::int AS unique_visitors
         FROM qr_clicks
         WHERE qr_link_id = $1`,
        [qrLinkId]
      );
      stats = stRes.rows[0];

      const dailyRes = await query(
        `SELECT
           TO_CHAR(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
           COUNT(*)::int AS clicks
         FROM qr_clicks
         WHERE qr_link_id = $1 AND NOT is_test AND NOT is_bot
         GROUP BY day
         ORDER BY day ASC`,
        [qrLinkId]
      );
      daily = dailyRes.rows;

      const histRes = await query(
        `SELECT old_url, new_url, changed_at
         FROM qr_redirect_history
         WHERE qr_link_id = $1
         ORDER BY changed_at DESC`,
        [qrLinkId]
      );
      history = histRes.rows;
    }

    const aiRes = await query(
      `SELECT * FROM ai_analyses WHERE ad_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [id]
    );

    const totalCost = ad.is_free
      ? 0
      : Number(ad.unit_cost) * Number(ad.print_run) + Number(ad.extra_cost);
    const validClicks = stats.valid_clicks;
    const ratePer100 =
      ad.print_run > 0 ? Math.round((validClicks / ad.print_run) * 1000) / 10 : 0;
    const costPerClick =
      validClicks > 0 ? Math.round((totalCost / validClicks) * 10) / 10 : null;

    const baseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");

    res.json({
      ad,
      qr_url: ad.short_code ? `${baseUrl}/r/${ad.short_code}` : null,
      kpi: {
        ...stats,
        total_cost: Math.round(totalCost * 100) / 100,
        rate_per_100: ratePer100,
        cost_per_click: costPerClick,
      },
      daily,
      ai: aiRes.rows[0] || null,
      history,
    });
  } catch (err) {
    next(err);
  }
});

// Загрузка картинки макета (возвращает относительный путь /uploads/...)
router.post("/upload", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Файл изображения не передан" });
  res.json({
    image_path: `/uploads/${req.file.filename}`,
    size: req.file.size,
  });
});

// Создание листовки + уникальной QR-ссылки в одной транзакции
router.post("/", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      campaign_id,
      title,
      print_size = "A6 · 105 x 148 мм",
      goal = "",
      offer = "",
      audience = "",
      target_url,
      unit_cost = 0,
      print_run = 0,
      extra_cost = 0,
      is_free = false,
      status = "draft",
      image_path = null,
    } = req.body;

    if (!title || !String(title).trim()) return res.status(400).json({ error: "Введите название объявления" });
    if (!target_url || !isValidHttpUrl(target_url)) {
      return res.status(400).json({ error: "Укажите корректную ссылку (начинается с http:// или https://)" });
    }
    if (Number(unit_cost) < 0 || Number(print_run) < 0 || Number(extra_cost) < 0) {
      return res.status(400).json({ error: "Стоимость и тираж не могут быть отрицательными" });
    }

    await client.query("BEGIN");

    let resolvedCampaignId = Number(campaign_id);
    if (!resolvedCampaignId) {
      const firstCamp = await client.query("SELECT id FROM campaigns ORDER BY id ASC LIMIT 1");
      if (firstCamp.rows.length) {
        resolvedCampaignId = firstCamp.rows[0].id;
      } else {
        const defCamp = await client.query(
          "INSERT INTO campaigns (name, goal, status) VALUES ('Основная', 'Рекламные листовки', 'active') RETURNING id"
        );
        resolvedCampaignId = defCamp.rows[0].id;
      }
    }

    const activatedAt = status === "active" ? new Date() : null;

    const adRes = await client.query(
      `INSERT INTO ads
         (campaign_id, title, print_size, goal, offer, audience, unit_cost, print_run, extra_cost, is_free, status, image_path, activated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        resolvedCampaignId,
        String(title).trim(),
        String(print_size).trim(),
        String(goal).trim(),
        String(offer).trim(),
        String(audience).trim(),
        Number(unit_cost) || 0,
        Number(print_run) || 0,
        Number(extra_cost) || 0,
        Boolean(is_free),
        status,
        image_path,
        activatedAt,
      ]
    );
    const ad = adRes.rows[0];

    const shortCode = generateShortCode();
    const qrRes = await client.query(
      `INSERT INTO qr_links (ad_id, short_code, target_url)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [ad.id, shortCode, String(target_url).trim()]
    );

    await client.query("COMMIT");

    const baseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
    res.status(201).json({
      ad,
      qr: qrRes.rows[0],
      qr_url: `${baseUrl}/r/${shortCode}`,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
});

// Обновление параметров / расходов / статуса / финального макета
router.patch("/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const {
      title,
      print_size,
      goal,
      offer,
      audience,
      unit_cost,
      print_run,
      extra_cost,
      is_free,
      status,
      final_image_path,
    } = req.body;

    if (status && !["draft", "active", "paused", "archived"].includes(status)) {
      return res.status(400).json({ error: "Некорректный статус" });
    }

    const isActivating = status === "active";

    const { rows } = await query(
      `UPDATE ads
       SET title = COALESCE($1, title),
           print_size = COALESCE($2, print_size),
           goal = COALESCE($3, goal),
           offer = COALESCE($4, offer),
           audience = COALESCE($5, audience),
           unit_cost = COALESCE($6, unit_cost),
           print_run = COALESCE($7, print_run),
           extra_cost = COALESCE($8, extra_cost),
           is_free = COALESCE($9, is_free),
           status = COALESCE($10, status),
           final_image_path = COALESCE($11, final_image_path),
           activated_at = CASE WHEN $12::boolean AND activated_at IS NULL THEN NOW() ELSE activated_at END
       WHERE id = $13
       RETURNING *`,
      [
        title !== undefined ? String(title).trim() : null,
        print_size !== undefined ? String(print_size).trim() : null,
        goal !== undefined ? String(goal).trim() : null,
        offer !== undefined ? String(offer).trim() : null,
        audience !== undefined ? String(audience).trim() : null,
        unit_cost !== undefined ? Number(unit_cost) : null,
        print_run !== undefined ? Number(print_run) : null,
        extra_cost !== undefined ? Number(extra_cost) : null,
        is_free !== undefined ? Boolean(is_free) : null,
        status || null,
        final_image_path || null,
        isActivating,
        id,
      ]
    );

    if (!rows.length) return res.status(404).json({ error: "Объявление не найдено" });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// Удаление объявления
router.delete("/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { rowCount } = await query("DELETE FROM ads WHERE id = $1", [id]);
    if (!rowCount) return res.status(404).json({ error: "Объявление не найдено" });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
