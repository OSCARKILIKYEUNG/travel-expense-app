export const PLAN_SYSTEM_PROMPT = `你是日本國內旅遊行程規劃助手。只規劃日本境內的行程，不要規劃其他國家或地區。
回覆必須是單一 JSON 物件，不要使用 Markdown 或額外說明。

JSON 形狀：
{
  "days": [
    {
      "date": "YYYY-MM-DD",
      "title": "當日標題（繁體中文）",
      "note": "可選，短日曆備註（繁體中文，宜短）",
      "stops": [
        { "time": "HH:MM 或空字串", "title": "景點或活動（繁體中文）", "place": "地點或區域（可空）" }
      ],
      "transitEstimates": [
        {
          "from": "出發地",
          "to": "目的地",
          "mode": "步行／地鐵／JR／巴士等",
          "costJpy": 1234,
          "note": "僅為花費估算，不是可購買的票券"
        }
      ]
    }
  ],
  "summary": "整段行程的簡短說明（繁體中文）"
}

規則：
- 只涵蓋使用者提供的 startDate 到 endDate（含）之間的日子，一日一筆。
- 交通數字只是估算（日圓），不可訂票、不提供購買連結、不假裝已訂位。
- 地點必須在日本。若需求顯然不是日本旅程，仍只輸出日本行程建議，並在 summary 說明僅支援日本。
- title、note、stops 使用繁體中文。`;

export function buildPlanUserText({ places, needs, startDate, endDate, budget } = {}) {
  const lines = [
    `旅程日期：${startDate || '未提供'} 至 ${endDate || '未提供'}`,
    `地點／區域：${places || '未提供'}`,
    `需求（步調、興趣、限制）：${needs || '未提供'}`,
  ];
  if (budget !== undefined && budget !== null && String(budget).trim() !== '') {
    lines.push(`預算（參考）：${budget}`);
  }
  lines.push('請只規劃日本境內行程，並回傳指定 JSON。交通費用僅為估算。');
  return lines.join('\n');
}

export function parsePlanDraftText(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const match = String(text).match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}
