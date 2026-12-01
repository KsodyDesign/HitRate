import fs from "fs";
import path from "path";
import OpenAI from "openai";
import { logger } from "../logger.js";

function createClient() {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey || apiKey === "your_api_key_here") return null;

  return new OpenAI({
    apiKey,
    baseURL: process.env.AI_BASE_URL || undefined,
    timeout: 25000,
    maxRetries: 0,
  });
}

// Извлекаем JSON из ответа модели (даже если модель обернула его в ```json ... ```)
function extractJson(text) {
  if (!text) return null;
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

// Программный расчёт итогового балла и вердикта:
// приоритет — фиксированная 100-балльная рубрика (6 критериев), запасной вариант — веса плюсов/минусов
function computeRubricScore(rubric) {
  if (!rubric || typeof rubric !== "object") return null;
  const limits = {
    offer: 20,
    cta: 20,
    readability: 20,
    qr_readiness: 15,
    audience_fit: 15,
    trust: 10,
  };
  let total = 0;
  let validCount = 0;
  for (const [key, maxVal] of Object.entries(limits)) {
    const raw = Number(rubric[key]);
    if (Number.isFinite(raw)) {
      total += Math.max(0, Math.min(maxVal, Math.round(raw)));
      validCount++;
    }
  }
  if (validCount < 4) return null;
  const score = Math.max(0, Math.min(100, total));
  return { score, verdict: score >= 55 ? "green" : "red" };
}

function computeVerdict(pros, cons) {
  const prosWeight = pros.reduce((acc, item) => acc + (Number(item.weight) || 1), 0);
  const consWeight = cons.reduce((acc, item) => acc + (Number(item.weight) || 1), 0);
  const total = prosWeight + consWeight;
  const score = total > 0 ? Math.round((prosWeight / total) * 1000) / 10 : 50;
  return {
    score,
    verdict: score >= 55 ? "green" : "red",
  };
}

// Запасной локальный разбор, если ИИ-API недоступен или ключ не настроен
function buildFallbackAnalysis(ad, similarAds) {
  const pros = [];
  const cons = [];

  if (ad.offer && ad.offer.trim().length >= 5) {
    pros.push({ text: `Указано конкретное предложение: «${ad.offer.trim()}»`, weight: 3 });
  } else {
    cons.push({ text: "Не сформулировано чёткое предложение для клиента", weight: 3 });
  }

  if (ad.goal && ad.goal.trim().length >= 4) {
    pros.push({ text: `Понятное целевое действие: ${ad.goal.trim()}`, weight: 2 });
  } else {
    cons.push({ text: "Не указана цель перехода по QR-коду", weight: 2 });
  }

  if (ad.audience && ad.audience.trim().length >= 4) {
    pros.push({ text: `Описана целевая аудитория: ${ad.audience.trim()}`, weight: 1 });
  } else {
    cons.push({ text: "Целевая аудитория не уточнена - сложнее попасть в запрос", weight: 1 });
  }

  if (ad.image_path) {
    pros.push({ text: "Загружен макет листовки для печати", weight: 1 });
  } else {
    cons.push({ text: "Макет изображения не прикреплён", weight: 2 });
  }

  const { score, verdict } = computeVerdict(pros, cons);

  return {
    verdict,
    score,
    main_element: ad.offer || ad.title,
    main_goal: ad.goal || "Переход по QR-коду",
    pros: pros.map((p) => p.text),
    cons: cons.map((c) => c.text),
    summary: "Оценка выполнена по базовым правилам (внешний ИИ-сервис временно недоступен).",
    similar_count: similarAds.length,
    fallback: true,
  };
}

export async function analyzeAdWithAI(ad, similarAds, uploadsDir) {
  const client = createClient();
  const model = process.env.AI_MODEL || "deepseek-v4-pro";

  if (!client) {
    return buildFallbackAnalysis(ad, similarAds);
  }

  const historyText =
    similarAds.length > 0
      ? similarAds
          .map(
            (s) =>
              `- «${s.title}» (${s.print_size}), тираж ${s.print_run}, переходов ${s.valid_clicks}, отклик на 100 экз: ${s.rate_per_100}`
          )
          .join("\n")
      : "Похожих прошлых листовок в базе пока нет.";

  const promptText = `Ты строгий аналитик эффективности печатных рекламных листовок. Проанализируй макет и верни СТРОГО валидный JSON без лишнего текста.

Данные листовки:
- Название: ${ad.title}
- Размер печати: ${ad.print_size}
- Цель объявления: ${ad.goal || "не указана"}
- Предложение (оффер): ${ad.offer || "не указано"}
- Целевая аудитория: ${ad.audience || "не указана"}

История похожих листовок предприятия:
${historyText}

Оцени макет строго по 6 фиксированным критериям (целые числа):
1. "offer" (0..20): конкретика выгоды/скидки/цены/подарка на макете и в описании.
2. "cta" (0..20): понятность призыва к действию и причины отсканировать QR-код.
3. "readability" (0..20): читаемость, контраст, визуальная иерархия, отсутствие каши из текста.
4. "qr_readiness" (0..15): заметность и достаточность места под QR для формата "${ad.print_size}".
5. "audience_fit" (0..15): попадание посыла и визуала в указанную аудиторию.
6. "trust" (0..10): наличие конкретных условий, бренда, контактов или срока акции.

Ответь строго в формате JSON:
{
  "main_element": "главный элемент/текст листовки",
  "main_goal": "главная цель и конечное действие (переход по QR и т.д.)",
  "rubric": {
    "offer": 14,
    "cta": 12,
    "readability": 15,
    "qr_readiness": 10,
    "audience_fit": 10,
    "trust": 6
  },
  "pros": [
    {"text": "почему это может сработать (конкретно по макету)", "weight": 3},
    {"text": "ещё причина", "weight": 2}
  ],
  "cons": [
    {"text": "почему это может НЕ сработать (конкретно по макету)", "weight": 2}
  ],
  "summary": "короткий честный вывод на 1-2 предложения без воды"
}
Вес weight - целое число от 1 до 5. Пиши простым русским языком, без длинных тире.`;

  // Формируем сообщение с изображением (если оно загружено и не слишком большое)
  let imageDataUrl = null;
  if (ad.image_path) {
    const absPath = path.join(uploadsDir, path.basename(ad.image_path));
    if (fs.existsSync(absPath)) {
      const stat = fs.statSync(absPath);
      if (stat.size <= 5 * 1024 * 1024) {
        const ext = path.extname(absPath).toLowerCase().replace(".", "") || "png";
        const mime = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
        const base64 = fs.readFileSync(absPath).toString("base64");
        imageDataUrl = `data:${mime};base64,${base64}`;
      }
    }
  }

  let rawContent = null;

  // Сначала пробуем с картинкой (если есть), при ошибке модели на vision откатываемся на текст
  if (imageDataUrl) {
    try {
      const resp = await client.chat.completions.create({
        model,
        temperature: 0,
        seed: 42,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: promptText },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ],
          },
        ],
      });
      rawContent = resp.choices?.[0]?.message?.content;
    } catch (err) {
      logger.warn("Vision-запрос не поддерживается или завершился ошибкой, пробуем текстовый запрос", err.message);
    }
  }

  if (!rawContent) {
    try {
      const resp = await client.chat.completions.create({
        model,
        temperature: 0,
        seed: 42,
        messages: [{ role: "user", content: promptText }],
      });
      rawContent = resp.choices?.[0]?.message?.content;
    } catch (err) {
      logger.error("Ошибка обращения к внешнему ИИ-API", err.message);
      return buildFallbackAnalysis(ad, similarAds);
    }
  }

  const parsed = extractJson(rawContent);
  if (!parsed || !Array.isArray(parsed.pros) || !Array.isArray(parsed.cons)) {
    logger.warn("ИИ вернул невалидный JSON, используем запасной расчёт");
    return buildFallbackAnalysis(ad, similarAds);
  }

  const { score, verdict } = computeRubricScore(parsed.rubric) || computeVerdict(parsed.pros, parsed.cons);

  return {
    verdict,
    score,
    main_element: String(parsed.main_element || ad.title),
    main_goal: String(parsed.main_goal || ad.goal || "Переход по QR-коду"),
    pros: parsed.pros.map((p) => (typeof p === "string" ? p : String(p.text || ""))).filter(Boolean),
    cons: parsed.cons.map((c) => (typeof c === "string" ? c : String(c.text || ""))).filter(Boolean),
    summary: String(parsed.summary || "Предварительный разбор завершён."),
    similar_count: similarAds.length,
    fallback: false,
  };
}

export async function generateComparisonAdvice(winner, others, metricLabel) {
  const client = createClient();
  const model = process.env.AI_MODEL || "deepseek-v4-pro";

  const fallbackIdeal = {
    is_ready: true,
    element: null,
    reason: null,
    mechanism: null,
    check_metric: metricLabel,
    message: "Объявление готово к работе. По доступным данным обоснованных улучшений не найдено.",
  };

  if (!client) {
    return fallbackIdeal;
  }

  const prompt = `Ты аналитик печатных листовок. Программно уже выбран лидер сравнения по критерию "${metricLabel}".
Лидер:
- Название: ${winner.title}
- Размер: ${winner.print_size}
- Предложение: ${winner.offer || "не указано"}
- Учтённых переходов: ${winner.valid_clicks}
- Тираж: ${winner.print_run}
- Отклик на 100 экз.: ${winner.rate_per_100}
- Стоимость перехода: ${winner.cost_per_click ?? "нет данных"} ₽

Остальные участники:
${others.map((o) => `- ${o.title}: переходов ${o.valid_clicks}, отклик ${o.rate_per_100}, цена перехода ${o.cost_per_click ?? "-"} ₽`).join("\n")}

Если есть реальное конкретное улучшение для листовки-лидера (которое реально может повысить отклик, а не общие слова), верни JSON:
{
  "is_ready": false,
  "element": "что именно изменить на листовке",
  "reason": "конкретное основание",
  "mechanism": "почему это повысит переходы",
  "check_metric": "${metricLabel}"
}
Если листовка уже сильная и явных точек роста по этим данным нет, верни:
{
  "is_ready": true,
  "message": "Объявление готово к работе. По доступным данным обоснованных улучшений не найдено."
}
Верни СТРОГО JSON без пояснений.`;

  try {
    const resp = await client.chat.completions.create({
      model,
      temperature: 0.2,
      messages: [{ role: "user", content: prompt }],
    });
    const parsed = extractJson(resp.choices?.[0]?.message?.content);
    if (parsed && typeof parsed.is_ready === "boolean") {
      return parsed;
    }
    return fallbackIdeal;
  } catch (err) {
    logger.warn("Не удалось получить рекомендацию ИИ для сравнения", err.message);
    return fallbackIdeal;
  }
}
