/*
 * VintPilot — identité visuelle partagée : logo (un cintre dont le crochet est une flèche
 * qui tourne : les annonces qui se remettent en ligne toutes seules) et icônes au trait.
 * Expose globalThis.VP.brand. Aucun émoji dans l'interface : ces icônes les remplacent.
 */
(function (root) {
  root.VP = root.VP || {};

  // Pictogramme du logo, dessiné sur une grille de 32
  const MARK = '<path d="M16 13.4v-2.1A3.3 3.3 0 1 0 12.7 8" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>'
    + '<path d="M10.6 6.9l2.1 2.4 2.2-2.3" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<path d="M16 13.4L4.6 21.4c-1.1.8-.6 2.5.8 2.5h21.2c1.4 0 1.9-1.7.8-2.5L16 13.4z" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/>';

  /** Logo complet : pastille mûre et cintre blanc (pour les icônes et l'en-tête) */
  function logo(size = 32, { bg = "#5A2D7A", fg = "#FFFFFF" } = {}) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">`
      + `<rect width="32" height="32" rx="9" fill="${bg}"/>`
      + `<g color="${fg}" transform="translate(3.2 4) scale(.8)">${MARK}</g></svg>`;
  }
  /** Pictogramme seul, couleur du texte (pour le bouton flottant) */
  function mark(size = 26) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">${MARK}</svg>`;
  }

  // Icônes 24×24 au trait (stroke = currentColor)
  const P = {
    home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    tag: '<path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l8 8a1.4 1.4 0 0 1 0 2l-6.6 6.6a1.4 1.4 0 0 1-2 0z"/><circle cx="8.2" cy="8.2" r="1.4"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.3 14.8c1.7.6 2.9 2.2 3.2 4.7"/>',
    box: '<path d="M3.8 7.6 12 3.5l8.2 4.1v8.8L12 20.5l-8.2-4.1z"/><path d="M3.8 7.6 12 11.7l8.2-4.1M12 11.7v8.8M7.9 5.5l8.2 4.1"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".6"/><circle cx="4.8" cy="12" r=".6"/><circle cx="4.8" cy="17.5" r=".6"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevron: '<path d="M9.5 6 15.5 12l-6 6"/>',
    play: '<path d="M8 5.5v13l10-6.5z"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
    printer: '<path d="M7 9V3.8h10V9"/><rect x="3.5" y="9" width="17" height="7.5" rx="1.5"/><path d="M7 14h10v6.2H7z"/>',
    share: '<path d="M12 3.5v11M8 7.5l4-4 4 4"/><path d="M6.5 11H5a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V12a1 1 0 0 0-1-1h-1.5"/>',
    doc: '<path d="M6 3.5h8l4.5 4.5v12.5H6z"/><path d="M14 3.5V8h4.5M9 13h6M9 16.5h6"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1.5"/><path d="M15.5 8.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1h3.5"/>',
    wand: '<path d="M4 20 15 9"/><path d="M15 9l2-2"/><path d="M18 3.5v3M16.5 5h3M8 3.5v2M7 4.5h2M19.5 11.5v2M18.5 12.5h2"/>',
    heart: '<path d="M12 19.5s-7.5-4.5-7.5-9.6A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.3c0 5.1-7.5 9.6-7.5 9.6z"/>',
    offer: '<path d="M4 12.5 11.5 5H19v7.5L11.5 20z"/><path d="M9.5 12.5l5-5"/>',
    chat: '<path d="M4.5 5.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h-1a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M3 9h18M12 9v11M12 9c-1.5-3-5-4-5-1.5S12 9 12 9zM12 9c1.5-3 5-4 5-1.5S12 9 12 9z"/>',
    insert: '<path d="M12 4v10M8 10l4 4 4-4"/><path d="M5 19.5h14"/>',
    alert: '<path d="M12 4.5 21 19.5H3z"/><path d="M12 10v4M12 16.8v.2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    wrench: '<path d="M14.5 4a5 5 0 0 0-4.8 6.4L4 16.1V20h3.9l5.7-5.7A5 5 0 0 0 20 9.5l-3 3-3.5-1-1-3.5 3-3a5 5 0 0 0-1-.5z"/>',
  };
  function icon(name, size = 20) {
    const fill = name === "play" || name === "stop" ? "currentColor" : "none";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
  }
  /** Même chose en élément DOM (pour les pages qui construisent leur interface en JS) */
  function iconEl(name, size) {
    const t = document.createElement("template");
    t.innerHTML = icon(name, size);
    return t.content.firstChild;
  }
  function logoEl(size, opts) {
    const t = document.createElement("template");
    t.innerHTML = logo(size, opts);
    return t.content.firstChild;
  }

  root.VP.brand = { logo, mark, icon, iconEl, logoEl, names: Object.keys(P) };
})(globalThis);
