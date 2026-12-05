// База стандартных полиграфических и цифровых форматов листовок.
// wMm <= hMm (нормализовано к портрету; альбомная ориентация определяется автоматически).
const LEAFLET_FORMATS = [
  // ISO A-серия
  { id: "A3", name: "A3", wMm: 297, hMm: 420, priority: 2 },
  { id: "A4", name: "A4", wMm: 210, hMm: 297, priority: 0 },
  { id: "A5", name: "A5", wMm: 148, hMm: 210, priority: 0 },
  { id: "A6", name: "A6", wMm: 105, hMm: 148, priority: 0 },
  { id: "A7", name: "A7", wMm: 74, hMm: 105, priority: 1 },
  { id: "A8", name: "A8", wMm: 52, hMm: 74, priority: 3 },

  // ISO B-серия
  { id: "B4", name: "B4", wMm: 250, hMm: 353, priority: 3 },
  { id: "B5", name: "B5", wMm: 176, hMm: 250, priority: 2 },
  { id: "B6", name: "B6", wMm: 125, hMm: 176, priority: 2 },
  { id: "B7", name: "B7", wMm: 88, hMm: 125, priority: 3 },

  // Еврофлаеры и узкие листовки
  { id: "DL", name: "Евро", wMm: 99, hMm: 210, priority: 0 },
  { id: "EURO_100", name: "Флаер", wMm: 100, hMm: 200, priority: 1 },
  { id: "LONG_A4_3", name: "Узкая 1/3 A4", wMm: 105, hMm: 297, priority: 2 },
  { id: "MINI_EURO", name: "Мини-флаер", wMm: 70, hMm: 150, priority: 3 },

  // Типовые флаеры и открытки
  { id: "FL_100_150", name: "Флаер", wMm: 100, hMm: 150, priority: 1 },
  { id: "FL_100_140", name: "Флаер", wMm: 100, hMm: 140, priority: 2 },
  { id: "FL_90_130", name: "Мини-флаер", wMm: 90, hMm: 130, priority: 2 },
  { id: "FL_120_170", name: "Открытка", wMm: 120, hMm: 170, priority: 2 },
  { id: "FL_130_180", name: "Открытка", wMm: 130, hMm: 180, priority: 2 },
  { id: "FL_140_200", name: "Листовка", wMm: 140, hMm: 200, priority: 2 },
  { id: "FL_200_250", name: "Листовка", wMm: 200, hMm: 250, priority: 3 },

  // Квадратные листовки
  { id: "SQ_100", name: "Квадрат", wMm: 100, hMm: 100, priority: 2 },
  { id: "SQ_148", name: "Квадрат A5", wMm: 148, hMm: 148, priority: 1 },
  { id: "SQ_210", name: "Квадрат A4", wMm: 210, hMm: 210, priority: 2 },

  // Карманные карточки / визитки
  { id: "CARD_RU", name: "Карточка", wMm: 50, hMm: 90, priority: 2 },
  { id: "CARD_EU", name: "Еврокарточка", wMm: 55, hMm: 85, priority: 2 },

  // Международные / редакторские форматы (Canva, Figma, US)
  { id: "LETTER", name: "Letter", wMm: 216, hMm: 279, priority: 2 },
  { id: "HALF_LETTER", name: "Half Letter", wMm: 140, hMm: 216, priority: 3 },
  { id: "TABLOID", name: "Tabloid", wMm: 279, hMm: 432, priority: 4 },
  { id: "R_4_5", name: "Формат 4:5", wMm: 120, hMm: 150, priority: 2 },
  { id: "R_3_4", name: "Формат 3:4", wMm: 150, hMm: 200, priority: 2 },
  { id: "R_4_3", name: "Формат 4:3", wMm: 150, hMm: 200, priority: 4 },
  { id: "R_16_9", name: "Широкая 16:9", wMm: 112, hMm: 200, priority: 3 },
];

const DPI_CANDIDATES = [
  { dpi: 300, weight: 0.0 },
  { dpi: 150, weight: 0.005 },
  { dpi: 96, weight: 0.009 },
  { dpi: 72, weight: 0.011 },
  { dpi: 200, weight: 0.015 },
];

function formatLeafletLabel(fmt, isLandscape, isSquare) {
  if (isSquare) {
    return `${fmt.name} · ${fmt.wMm} x ${fmt.hMm} мм`;
  }
  const w = isLandscape ? fmt.hMm : fmt.wMm;
  const h = isLandscape ? fmt.wMm : fmt.hMm;
  return isLandscape
    ? `${fmt.name} · ${w} x ${h} мм (альбом.)`
    : `${fmt.name} · ${w} x ${h} мм`;
}

function detectLeafletFormat(width, height) {
  if (!width || !height) return null;

  const isSquare = Math.abs(width - height) <= Math.max(width, height) * 0.03;
  const isLandscape = !isSquare && width > height;
  const shortPx = Math.min(width, height);
  const longPx = Math.max(width, height);
  const imgRatio = longPx / shortPx;

  let bestExact = null;
  let bestRatio = null;

  for (const fmt of LEAFLET_FORMATS) {
    const fmtRatio = fmt.hMm / fmt.wMm;
    const ratioDiff = Math.abs(imgRatio - fmtRatio) / fmtRatio;

    // 1. Проверяем близость к реальным пикселям печати при стандартных DPI
    for (const d of DPI_CANDIDATES) {
      const refShort = (fmt.wMm / 25.4) * d.dpi;
      const refLong = (fmt.hMm / 25.4) * d.dpi;
      const pxErr = Math.hypot((shortPx - refShort) / refShort, (longPx - refLong) / refLong);
      const score = pxErr + d.weight + fmt.priority * 0.003;

      if (!bestExact || score < bestExact.score) {
        bestExact = {
          fmt,
          dpi: d.dpi,
          pxErr,
          ratioDiff,
          score,
        };
      }
    }

    // 2. Запасной вариант: подбор ближайшего формата по соотношению сторон + близости к 200-300 DPI
    const impliedDpi = (shortPx * 25.4) / fmt.wMm;
    const dpiDistance = impliedDpi < 65 ? (65 - impliedDpi) / 200 : impliedDpi > 400 ? (impliedDpi - 400) / 300 : Math.abs(impliedDpi - 220) / 800;
    const rScore = ratioDiff + dpiDistance * 0.05 + fmt.priority * 0.008;

    if (!bestRatio || rScore < bestRatio.score) {
      bestRatio = {
        fmt,
        dpi: Math.round(impliedDpi),
        ratioDiff,
        score: rScore,
      };
    }
  }

  // Если нашли близкое совпадение по пикселям (погрешность <= 8%), берём его
  const chosen = bestExact && bestExact.pxErr <= 0.08 ? bestExact : bestRatio;
  const label = formatLeafletLabel(chosen.fmt, isLandscape, chosen.fmt.wMm === chosen.fmt.hMm);

  return {
    label,
    format: chosen.fmt,
    dpi: chosen.dpi,
    isExactMatch: Boolean(bestExact && bestExact.pxErr <= 0.08),
    width,
    height,
  };
}

// Базовый список для выпадающего списка до автоопределения
const DEFAULT_SIZE_OPTIONS = [
  "A6 · 105 x 148 мм",
  "A5 · 148 x 210 мм",
  "A4 · 210 x 297 мм",
  "Евро · 99 x 210 мм",
  "Флаер · 100 x 150 мм",
  "Квадрат A5 · 148 x 148 мм",
  "A3 · 297 x 420 мм",
  "A7 · 74 x 105 мм",
  "B5 · 176 x 250 мм",
  "Letter · 216 x 279 мм",
];
