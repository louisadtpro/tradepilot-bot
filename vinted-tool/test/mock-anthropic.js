/* Fausse API Claude (api.anthropic.com) pour les tests : aucune requête réelle, aucun coût */
const zlib = require("zlib");
const aiCalls = [];

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "POST, OPTIONS",
};

function anthropic(route) {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  const body = JSON.parse(req.postData() || "{}");
  const h = req.headers();
  aiCalls.push({ body, headers: h });
  const reply = (status, json) => route.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(json) });
  const key = h["x-api-key"] || String(h.authorization || "").replace(/^Bearer /, "");
  if (key !== "sk-ant-test") return reply(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });

  const schema = body.output_config && body.output_config.format && body.output_config.format.schema;
  let data;
  const nImages = (body.messages[0].content || []).filter((c) => c.type === "image").length;
  if (schema && schema.properties.items && schema.properties.items.type === "array") {
    // Rangement : deux articles (première moitié, seconde moitié)
    const half = Math.ceil(nImages / 2);
    const nums = Array.from({ length: nImages }, (_, i) => i + 1);
    data = { items: [
      { photos: nums.slice(0, half), cover: 1, label: "jean Levi's bleu" },
      { photos: nums.slice(half), cover: half + 1, label: "pull marine" },
    ].filter((g) => g.photos.length) };
  } else if (schema && schema.properties.style) {
    data = { style: "Titres courts, marque en premier. Tutoiement. Mesures à plat. 3 hashtags." };
  } else if (schema && schema.properties.category_path) {
    const transcript = JSON.stringify(body.messages);
    const jean = /jean/i.test(transcript);
    data = jean ? {
      title: "Jean Levi's 501 bleu brut W32 L32", description: "Jean Levi's 501 coupe droite, bleu brut.\nTrès bon état.\n#levis #501 #jean",
      brand: "Levi's", gender: "Hommes", category_path: "Hommes > Vêtements > Jeans > Jeans droits", size: "W32",
      condition: "Très bon état", colors: ["Bleu"], material: "Coton", measurements: [{ name: "Tour de taille", cm: 41 }],
      missing_measurements: ["Entrejambe"], defects: [], sku_seen: "", uncertain: ["size"],
      price_low: 18, price_suggested: 25, price_high: 32, search_query: "levi's 501", package_size: "moyen", tips: "",
    } : {
      title: "Pull marine en laine", description: "Pull bleu marine en laine.\nBon état.",
      brand: "Marque Inconnue", gender: "Femmes", category_path: "Femmes > Vêtements > Pulls", size: "M",
      condition: "Bon état", colors: ["Marine"], material: "", measurements: [], missing_measurements: [], defects: ["Petite bouloche"],
      sku_seen: "B7", uncertain: [], price_low: 8, price_suggested: 12, price_high: 15, search_query: "", package_size: "petit", tips: "Ajoute une photo de l'étiquette.",
    };
  } else if (schema && schema.properties.title) {
    data = {
      title: "Pull Zara laine mérinos bleu marine M",
      description: "Pull Zara en laine mérinos, bleu marine, taille M.\nPorté deux fois, très bon état.\n#zara #pull #laine",
      suggested_price: 18, brand: "Zara", category: "Femmes > Vêtements > Pulls", size: "M",
      condition: "Très bon état", tips: "Ajoute une photo de l'étiquette.",
    };
  } else {
    const transcript = JSON.stringify(body.messages);
    data = /remboursement|cassé/i.test(transcript)
      ? { action: "skip", message: "", reason: "Litige : le vendeur doit répondre lui-même." }
      : { action: "reply", message: "Bonjour ! Oui il est toujours disponible, en taille M 😊", reason: "" };
  }
  return reply(200, {
    id: "msg_test", type: "message", role: "assistant", model: body.model,
    content: [{ type: "text", text: JSON.stringify(data) }],
    stop_reason: "end_turn", stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  });
}

/** PNG uni de w×h pixels (les photos de test doivent dépasser 200 px) */
function solidPng(w, h, [r, g, b] = [30, 60, 120]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Faux formulaire « Vendre un article » */
const sellPage = `<!doctype html><html><head><meta name="csrf-token" content="tok123"></head>
<body><a href="/member/42-me">profil</a>
<img src="https://images.example/photo1.png" width="300" height="300">
<input name="title"><textarea name="description"></textarea><input name="price">
<script>window.__x = {"current_user":{"id":42}}</script></body></html>`;

/** Faux bordereau PDF (format A6 paysage, comme un bordereau Mondial Relay) */
async function labelPdf(name) {
  const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 298]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 10, y: 10, width: 400, height: 278, borderWidth: 3, borderColor: rgb(0, 0, 0), color: rgb(1, 1, 1) });
  page.drawText("BORDEREAU " + name, { x: 30, y: 200, size: 24, font });
  page.drawText("||| |||| | ||| || |||| ||", { x: 30, y: 120, size: 30, font });
  return Buffer.from(await doc.save());
}

module.exports = { anthropic, aiCalls, solidPng, sellPage, labelPdf };
