import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Router } from "express";
import { query } from "../db.js";
import { analyzeAdWithAI } from "../services/aiClient.js";

const UPLOADS_DIR = path.resolve(import.meta.dirname, "..", "..", "uploads");
const router = Router();

let cacheTableReady = false;
async function ensureCacheTable() {
  if (cacheTableReady) return;
  await query(`
    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      result_json JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )
  `);
  cacheTableReady = true;
}

function buildCacheKey(ad) {
  let imgHash = "no-image";
  if (ad.image_path) {
    const absPath = path.join(UPLOADS_DIR, path.basename(ad.image_path));
    if (fs.existsSync(absPath)) {
      imgHash = crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
    }
  }
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  const raw = [imgHash, norm(ad.print_size), norm(ad.goal), norm(ad.offer), norm(ad.audience)].join("|");
  return crypto.createHash("sha256").update(raw).digest("hex");
}

// Запуск ИИ-анализа для конкретного объявления
router.post("/:id/analyze", async (req, res, next) => {
  try {
    const adId = Number(req.params.id);

    const adRes = await query("SELECT * FROM ads WHERE id = $1", [adId]);
    if (!adRes.rows.length) return res.status(404).json({ error: "Объявление не найдено" });
    const ad = adRes.rows[0];

    // Подтягиваем до 5 последних активных/архивных листовок для исторического контекста
    const simRes = await query(
      `SELECT
         a.title,
         a.print_size,
         a.print_run,
         COALESCE(SUM(CASE WHEN cl.id IS NOT NULL AND NOT cl.is_test AND NOT cl.is_bot THEN 1 ELSE 0 END), 0)::int AS valid_clicks
       FROM ads a
       LEFT JOIN qr_links q ON q.ad_id = a.id
       LEFT JOIN qr_clicks cl ON cl.qr_link_id = q.id
       WHERE a.id <> $1 AND a.status IN ('active', 'archived')
       GROUP BY a.id
       ORDER BY a.created_at DESC
       LIMIT 5`,
      [adId]
    );

    const similarAds = simRes.rows.map((s) => ({
      ...s,
      rate_per_100: s.print_run > 0 ? Math.round((s.valid_clicks / s.print_run) * 1000) / 10 : 0,
    }));

    await ensureCacheTable();
    const cacheKey = buildCacheKey(ad);
    const cached = await query("SELECT result_json FROM ai_cache WHERE cache_key = $1", [cacheKey]);

    let result;
    if (cached.rows.length) {
      result = {
        ...cached.rows[0].result_json,
        similar_count: similarAds.length,
        fallback: false,
      };
    } else {
      result = await analyzeAdWithAI(ad, similarAds, UPLOADS_DIR);
      if (!result.fallback) {
        await query(
          `INSERT INTO ai_cache (cache_key, result_json)
           VALUES ($1, $2::jsonb)
           ON CONFLICT (cache_key) DO NOTHING`,
          [cacheKey, JSON.stringify(result)]
        );
      }
    }

    // Сохраняем результат анализа в PostgreSQL
    const saved = await query(
      `INSERT INTO ai_analyses
         (ad_id, verdict, score, main_element, main_goal, pros_json, cons_json, summary, similar_count)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
       RETURNING *`,
      [
        adId,
        result.verdict,
        result.score,
        result.main_element,
        result.main_goal,
        JSON.stringify(result.pros),
        JSON.stringify(result.cons),
        result.summary,
        result.similar_count,
      ]
    );

    res.json({
      analysis: saved.rows[0],
      fallback: result.fallback,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
