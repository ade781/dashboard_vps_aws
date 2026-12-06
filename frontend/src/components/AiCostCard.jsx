import { useMemo, useState } from "react";

const MANTLE_MODELS = [
  { id: "moonshotai.kimi-k2.5", label: "moonshotai.kimi-k2.5 ($0.62 / $3.09)", inRate: 0.62, outRate: 3.09 },
  { id: "qwen.qwen3-235b-a22b-2507", label: "qwen.qwen3-235b-a22b-2507 ($0.58 / $2.30)", inRate: 0.58, outRate: 2.3 },
  { id: "mistral.mistral-large-3-675b", label: "mistral.mistral-large-3 ($0.50 / $1.50)", inRate: 0.5, outRate: 1.5 }
];

export default function AiCostCard() {
  const [modelId, setModelId] = useState(MANTLE_MODELS[0].id);
  const [inputTokens, setInputTokens] = useState("34364");
  const [outputTokens, setOutputTokens] = useState("1522");

  const calc = useMemo(() => {
    const model = MANTLE_MODELS.find((m) => m.id === modelId) || MANTLE_MODELS[0];
    const inTok = Math.max(0, Number(inputTokens) || 0);
    const outTok = Math.max(0, Number(outputTokens) || 0);
    const inCost = (inTok / 1_000_000) * model.inRate;
    const outCost = (outTok / 1_000_000) * model.outRate;
    const total = inCost + outCost;
    return {
      inCost: `$${inCost.toFixed(4)}`,
      outCost: `$${outCost.toFixed(4)}`,
      totalText: `$${total.toFixed(4)} USD`
    };
  }, [modelId, inputTokens, outputTokens]);

  return (
    <article className="chart-card" data-chart="ai-cost">
      <div className="chart-header">
        <h2 className="chart-title">Monitoring Biaya AI (USD)</h2>
        <span className="chart-metric cost-badge">{calc.totalText}</span>
      </div>

      <div className="cost-summary-row">
        <div className="cost-stat">
          <span className="cost-stat-label">Total Input</span>
          <strong className="cost-stat-value">40.615 tok</strong>
        </div>
        <div className="cost-stat">
          <span className="cost-stat-label">Total Output</span>
          <strong className="cost-stat-value">3.470 tok</strong>
        </div>
        <div className="cost-stat">
          <span className="cost-stat-label">Total Request</span>
          <strong className="cost-stat-value">45 req</strong>
        </div>
      </div>

      <form className="cost-input-grid" onSubmit={(e) => e.preventDefault()}>
        <label className="cost-field">
          <span className="cost-field-label">Model AWS Mantle</span>
          <select
            className="cost-input"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
          >
            {MANTLE_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <label className="cost-field">
          <span className="cost-field-label">Input Tokens</span>
          <input
            className="cost-input"
            type="number"
            min="0"
            step="100"
            value={inputTokens}
            onChange={(e) => setInputTokens(e.target.value)}
          />
        </label>

        <label className="cost-field">
          <span className="cost-field-label">Output Tokens</span>
          <input
            className="cost-input"
            type="number"
            min="0"
            step="50"
            value={outputTokens}
            onChange={(e) => setOutputTokens(e.target.value)}
          />
        </label>

        <div className="cost-result-box">
          <span className="cost-field-label">Estimasi Total (USD)</span>
          <strong className="cost-result-usd">{calc.totalText}</strong>
          <span className="cost-result-sub">
            In: {calc.inCost} · Out: {calc.outCost}
          </span>
        </div>
      </form>

      <p className="chart-caption">
        Tarif resmi Sydney (ap-southeast-2) tier standard per 1 juta token. Ubah angka token untuk simulasi total biaya dalam USD.
      </p>
    </article>
  );
}
