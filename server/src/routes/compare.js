import { Router } from "express";
import { query } from "../db.js";
import { generateComparisonAdvice } from "../services/aiClient.js";

const router = Router();

const CRITERIA = {
  clicks: { label: "Больше учтённых переходов", higherBetter: true, field: "valid_clicks", unit: "переходов" },
  cpc: { label: "Меньшая стоимость перехода", higherBetter: false, field: "cost_per_click", unit: "₽" },
  rate100: { label: "Больший отклик на 100 экземпляров", higherBetter: true, field: "rate_per_100", unit: "на 100 экз." },
};

async function computeComparison(adIds, criterionKey = "rate100", minDiffPct = 10) {
  const criterion = CRITERIA[criterionKey] || CRITERIA.rate100;

  const { rows } = await query(
    `SELECT
       a.*,
       c.name AS campaign_name,
       ai.score AS ai_score,
       ai.verdict AS ai_verdict,
       COALESCE(SUM(CASE WHEN cl.id IS NOT NULL AND NOT cl.is_test AND NOT cl.is_bot THEN 1 ELSE 0 END), 0)::int AS valid_clicks
     FROM ads a
     JOIN campaigns c ON c.id = a.campaign_id
     LEFT JOIN LATERAL (
       SELECT score, verdict FROM ai_analyses WHERE ad_id = a.id ORDER BY created_at DESC LIMIT 1
     ) ai ON true
     LEFT JOIN qr_links q ON q.ad_id = a.id
     LEFT JOIN qr_clicks cl ON cl.qr_link_id = q.id
     WHERE a.id = ANY($1::int[])
     GROUP BY a.id, c.name, ai.score, ai.verdict`,
    [adIds]
  );

  const items = rows.map((r) => {
    const totalCost = r.is_free ? 0 : Number(r.unit_cost) * Number(r.print_run) + Number(r.extra_cost);
    const clicks = Number(r.valid_clicks) || 0;
    const ratePer100 = r.print_run > 0 ? Math.round((clicks / r.print_run) * 1000) / 10 : 0;
    const costPerClick = clicks > 0 ? Math.round((totalCost / clicks) * 10) / 10 : null;
    const aiScore = r.ai_score !== null && r.ai_score !== undefined ? Number(r.ai_score) : null;

    return {
      id: r.id,
      title: r.title,
      print_size: r.print_size,
      image_path: r.image_path,
      goal: r.goal,
      offer: r.offer,
      print_run: r.print_run,
      total_cost: Math.round(totalCost * 100) / 100,
      valid_clicks: clicks,
      rate_per_100: ratePer100,
      cost_per_click: costPerClick,
      ai_score: aiScore,
      ai_verdict: r.ai_verdict || null,
      metric_value: criterion.field === "cost_per_click" ? costPerClick : (criterion.field === "rate_per_100" ? ratePer100 : clicks),
    };
  });

  // Сортируем по основному критерию, а при равенстве — по второстепенным признакам:
  // 1) реальные переходы, 2) отклик на 100 экз., 3) оценка макета ИИ, 4) меньшие расходы
  items.sort((a, b) => {
    const av = a.metric_value;
    const bv = b.metric_value;
    if (av !== bv) {
      if (av === null) return 1;
      if (bv === null) return -1;
      return criterion.higherBetter ? bv - av : av - bv;
    }
    if (b.valid_clicks !== a.valid_clicks) return b.valid_clicks - a.valid_clicks;
    if (b.rate_per_100 !== a.rate_per_100) return b.rate_per_100 - a.rate_per_100;
    const aAi = a.ai_score ?? -1;
    const bAi = b.ai_score ?? -1;
    if (bAi !== aAi) return bAi - aAi;
    if (a.total_cost !== b.total_cost) return a.total_cost - b.total_cost;
    return a.id - b.id;
  });

  const winner = items[0] || null;
  const runnerUp = items[1] || null;

  let diffAbs = 0;
  let diffPct = null;
  if (winner && runnerUp && winner.metric_value !== null && runnerUp.metric_value !== null) {
    diffAbs = Math.round(Math.abs(winner.metric_value - runnerUp.metric_value) * 10) / 10;
    const base = runnerUp.metric_value;
    if (base > 0) {
      diffPct = Math.round((Math.abs(winner.metric_value - base) / base) * 100);
    } else if (winner.metric_value > 0) {
      diffPct = null; // У второго места 0, процентный отрыв не вычисляется
    } else {
      diffPct = 0;
    }
  }

  // Проверка достаточности данных
  const checks = [];
  const allHavePrintRun = items.every((i) => i.print_run > 0);
  const allHaveClicks = items.every((i) => i.valid_clicks >= 10);
  const sameGoal = new Set(items.map((i) => (i.goal || "").trim().toLowerCase())).size <= 1;

  checks.push({ ok: allHavePrintRun, text: allHavePrintRun ? "Тираж и расходы заполнены" : "Не у всех листовок указан тираж" });
  checks.push({ ok: sameGoal, text: sameGoal ? "Одинаковая цель объявлений" : "У листовок разные цели - сравнивайте аккуратно" });
  checks.push({ ok: allHaveClicks, text: allHaveClicks ? "Достаточно переходов для оценки" : "Мало переходов (< 10) - вывод предварительный" });
  if (winner && runnerUp && winner.metric_value === runnerUp.metric_value) {
    checks.push({
      ok: true,
      text: "Равенство по основному критерию — лидер выбран по переходу/отклику и оценке ИИ",
    });
  }
  if (diffPct === null) {
    checks.push({ ok: true, text: "Лидер уже получает переходы, у остальных пока 0" });
  } else {
    checks.push({
      ok: diffPct >= minDiffPct,
      text: diffPct >= minDiffPct
        ? `Отрыв (${diffPct}%) превышает порог (${minDiffPct}%)`
        : `Отрыв (${diffPct}%) меньше заданного порога (${minDiffPct}%)`,
    });
  }

  return { criterion, items, winner, runnerUp, diffAbs, diffPct, checks };
}

// Сравнить активные объявления («Разница»)
router.post("/", async (req, res, next) => {
  try {
    const { ad_ids = [], criterion = "rate100", min_diff_pct = 10 } = req.body;
    const ids = ad_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);

    if (ids.length < 2) {
      return res.status(400).json({ error: "Выберите минимум 2 объявления для сравнения" });
    }

    const result = await computeComparison(ids, criterion, Number(min_diff_pct) || 10);
    if (!result.winner) {
      return res.status(404).json({ error: "Объявления не найдены" });
    }

    const advice = await generateComparisonAdvice(
      result.winner,
      result.items.slice(1),
      result.criterion.label
    );

    res.json({
      ...result,
      advice,
    });
  } catch (err) {
    next(err);
  }
});

// Экспорт результатов сравнения в CSV
router.post("/export", async (req, res, next) => {
  try {
    const { ad_ids = [], criterion = "rate100" } = req.body;
    const ids = ad_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length < 2) {
      return res.status(400).json({ error: "Выберите минимум 2 объявления" });
    }

    const result = await computeComparison(ids, criterion, 10);
    const header = "Место;Название;Размер;Тираж;Расходы (руб);Переходы;Отклик на 100 экз;Цена перехода (руб)\n";
    const lines = result.items
      .map(
        (item, idx) =>
          `${idx + 1};"${item.title.replace(/"/g, '""')}";"${item.print_size}";${item.print_run};${item.total_cost};${item.valid_clicks};${item.rate_per_100};${item.cost_per_click ?? ""}`
      )
      .join("\n");

    // BOM для корректного открытия кириллицы в Excel на Windows
    const csv = "\uFEFF" + header + lines + "\n";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="hitrate-comparison.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
