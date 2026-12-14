/*
 * VintPilot — appel à Claude via le SDK officiel (@anthropic-ai/sdk, empaqueté dans anthropic.bundle.js).
 * Tourne là où le SDK est chargé : service worker de l'extension Chrome, ou directement dans le userscript iPad.
 * La clé API reste dans le stockage local du navigateur ; elle n'est envoyée qu'à api.anthropic.com.
 */
(function (root) {
  const DEFAULT_MODEL = "claude-opus-5-5";

  /**
   * @param {object} req  { system, content, schema?, effort?, maxTokens?, model? }
   * @param {string} apiKey
   * @returns {Promise<{text?: string, data?: object}>}
   */
  async function run(req, apiKey) {
    if (!apiKey) throw new Error("Clé API Claude manquante : ajoute-la dans les options (⚙ > Assistant IA).");
    const client = new root.VP.Anthropic({
      apiKey,
      dangerouslyAllowBrowser: true, // outil perso : la clé est la tienne et reste sur ton appareil
      fetch: root.VP.aiFetch || undefined, // iPad : passe par GM.xmlHttpRequest pour contourner la CSP de Vinted
      maxRetries: 2,
      timeout: 120000,
    });
    const outputConfig = { effort: req.effort || "low" };
    if (req.schema) outputConfig.format = { type: "json_schema", schema: req.schema };

    const response = await client.beta.messages.create({
      model: req.model || DEFAULT_MODEL,
      max_tokens: req.maxTokens || 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // si le modèle refuse, l'API relance sur un modèle de secours
      system: req.system,
      messages: [{ role: "user", content: req.content }],
      output_config: outputConfig,
    });

    if (response.stop_reason === "refusal") throw new Error("Claude a refusé cette demande.");
    if (response.stop_reason === "max_tokens") throw new Error("Réponse de l'IA coupée (trop longue).");
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    if (!req.schema) return { text };
    try {
      return { data: JSON.parse(text) };
    } catch (_) {
      throw new Error("Réponse de l'IA illisible.");
    }
  }

  function describeError(e) {
    const status = e && e.status;
    if (status === 401) return "Clé API Claude invalide : vérifie-la dans les options.";
    if (status === 402 || (e && /credit|billing/i.test(e.message || ""))) return "Crédit API Claude épuisé : recharge ton compte sur console.anthropic.com.";
    if (status === 429) return "Trop de requêtes vers Claude : réessaie dans une minute.";
    return (e && e.message) || String(e);
  }

  root.VP = root.VP || {};
  root.VP.aiCore = { run, describeError, DEFAULT_MODEL };
})(globalThis);
