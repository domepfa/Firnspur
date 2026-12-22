// Liest eine öffentliche Seite des SAC-Tourenportals und gibt die Fakten strukturiert zurück:
// Ziel, Höhe, Route, Schwierigkeit, Zeiten, Höhenmeter; bei Hütten Lage, Öffnungsmonate, Plätze
// und Zustiege. Beschreibungen und Bilder werden nicht übernommen (Urheberrecht); sacDescription liefert
// den Text nur als Grundlage für eine kurze Zusammenfassung der Fakten in eigenen Worten (sacDetails).
// Kostenpflichtige Routen liefern nur, was ohne Login sichtbar ist (paid: true).
// Ohne Abhängigkeiten, damit es auch lokal mit den gespeicherten Seiten getestet werden kann.

const SAC_HOST = 'www.sac-cas.ch';

// Nur Seiten des Tourenportals: https://www.sac-cas.ch/<lang>/…/<Nummer>/[<art>/<Nummer>/]
function sacParseUrl(raw){
  let u;
  try{ u = new URL(String(raw || '').trim()); }catch(e){ return null; }
  if(u.protocol !== 'https:' || u.hostname !== SAC_HOST) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if(!/^(de|fr|it|en)$/.test(parts[0] || '')) return null;
  // Ziel: erste Nummer (auch «capanna-cristallina-cas-2147000069»), Route: Nummer nach dem Disziplin-Teil
  let destId = '', routeId = '', disc = '';
  for(let i = 2; i < parts.length; i++){
    const m = parts[i].match(/(?:^|-)(\d{1,12})$/);
    if(!destId && m){ destId = m[1]; continue; }
    if(destId && !disc && !/^\d+$/.test(parts[i])){ disc = parts[i]; continue; }
    if(destId && disc && m){ routeId = m[1]; break; }
  }
  if(!destId) return null;
  return {url: 'https://' + SAC_HOST + u.pathname.replace(/\/?$/, '/'), lang: parts[0], destId, routeId, disc: sacKind(disc)};
}
function sacKind(s){
  s = String(s || '').toLowerCase();
  if(!s) return '';
  if(/ski|scialp/.test(s)) return 'skitour';
  if(/schneeschuh|raquette|ciaspol|snowshoe/.test(s)) return 'schneeschuh';
  if(/hoch|alpine|alpinisme|alpinismo|alpine_tour/.test(s)) return 'hochtour';
  if(/kletter|escalade|arrampic|climb/.test(s)) return 'klettern';
  if(/wander|randonn|escurs|hiking/.test(s)) return 'wandern';
  return 'andere';
}

const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', shy: ''};
function sacText(html){
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e)=>{
      if(e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
    })
    .replace(/\s+/g, ' ').trim();
}
// «3–3:30 h, 540 Hm» → {time: '3–3:30', hm: '540'}
function sacUpDown(s){
  s = sacText(s);
  const t = s.match(/(\d{1,2}(?::\d{2})?(?:\s*[–-]\s*\d{1,2}(?::\d{2})?)?)\s*h\b/);
  const h = s.match(/(\d[\d’'\s]*)\s*Hm/);
  return {time: t ? t[1].replace(/\s+/g, '') : '', hm: h ? h[1].replace(/[’'\s]/g, '') : ''};
}
// Schweizer Landeskoordinaten LV95 → WGS84 (Näherungsformel swisstopo, ~1 m)
function sacLv95(e, n){
  const y = (e - 2600000) / 1e6, x = (n - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return {lat: Math.round(lat * 100 / 36 * 1e6) / 1e6, lon: Math.round(lon * 100 / 36 * 1e6) / 1e6};
}
const SAC_MONTHS = {jan: 'jan', feb: 'feb', 'mär': 'maer', mar: 'maer', apr: 'apr', mai: 'mai', may: 'mai', jun: 'jun', jul: 'jul', aug: 'aug', sep: 'sep', okt: 'okt', oct: 'okt', nov: 'nov', dez: 'dez', dec: 'dez'};
// Monatsleiste «Hütte bewartet» / «Schutzraum offen»: {full: ['feb', …], partial: ['jan', …]}
function sacCalendar(html, label){
  const i = html.search(new RegExp('<dt[^>]*>\\s*(?:' + label + ')\\s*</dt>', 'i'));
  if(i < 0) return null;
  const end = html.indexOf('</ul>', i);
  const seg = html.slice(i, end > 0 ? end : i + 6000);
  const full = [], partial = [];
  const re = /<li class="[^"]*m-info-table-calendar__item--([a-z]+)[^"]*"[^>]*>\s*([A-Za-zäÄ]{3})/g;
  let m;
  while((m = re.exec(seg))){
    const k = SAC_MONTHS[m[2].toLowerCase()];
    if(!k) continue;
    if(m[1] === 'open') full.push(k); else if(m[1] === 'partially') partial.push(k);
  }
  return {full, partial};
}
function sacInfoValue(html, label){
  const i = html.search(new RegExp('<dt[^>]*m-info-table__label[^>]*>\\s*(?:' + label + ')\\s*</dt>', 'i'));
  if(i < 0) return '';
  const end = html.indexOf('</dl>', i);
  return sacText(html.slice(i, end > 0 ? end : i + 3000).replace(/^[\s\S]*?<\/dt>/, ''));
}

function sacParsePage(html, meta){
  html = String(html || '');
  meta = meta || {};
  const out = {sacUrl: meta.url || '', destId: meta.destId || '', routeId: meta.routeId || '', kind: '', paid: false};
  // Kopf: <h2 class="m-introduction__headline">Name <span>(Normalroute)</span> <span class="…subline">Ziel 3085 m</span></h2>
  const hm = html.match(/<h2 class="m-introduction__headline[^"]*">([\s\S]*?)<\/h2>/);
  if(hm){
    const head = hm[1];
    const sub = (head.match(/<span class="m-introduction__subline[^"]*">([\s\S]*?)<\/span>/) || [])[1] || '';
    const main = sacText(head.replace(/<span[\s\S]*?<\/span>/g, ' '));
    out.normal = /\(Normalroute\)|\(voie normale\)|\(via normale\)|\(normal route\)/i.test(sacText(head));
    const s = sacText(sub);
    const am = s.match(/^(.*?)\s*(\d[\d’']{2,5})\s*m$/);
    if(meta.routeId){
      out.route = main;
      out.ziel = am ? am[1].trim() : s;
      out.zielHoehe = am ? am[2].replace(/[’']/g, '') : '';
    }else{
      out.ziel = main;
      out.zielHoehe = am ? am[2].replace(/[’']/g, '') : (s.match(/(\d{3,4})\s*m/) || [])[1] || '';
    }
  }
  // Kennzahlen der Route
  const val = (lbl)=>{
    const m = html.match(new RegExp('<dt class="m-route-info__label[^"]*">\\s*(?:' + lbl + ')\\s*</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>', 'i'));
    return m ? m[1] : '';
  };
  const diff = sacText(val('Schwierigkeit|Difficulté|Difficoltà|Difficulty'));
  if(diff) out.difficulty = diff;
  const up = val('Aufstieg|Montée|Salita|Ascent'), down = val('Abstieg|Descente|Discesa|Descent');
  if(up) out.ascent = sacUpDown(up);
  if(down) out.descent = sacUpDown(down);
  if(/Dieser Inhalt ist kostenpflichtig|contenu est payant|contenuto è a pagamento|content is subject to a charge/i.test(html)) out.paid = true;
  // Disziplin: aus dem Link, sonst aus der Karte der Seite
  const mo = html.match(/data-init="Map" data-map-options='([^']*)'/);
  let mapOpt = null;
  if(mo){ try{ mapOpt = JSON.parse(mo[1].replace(/&quot;/g, '"')); }catch(e){ mapOpt = null; } }
  out.kind = meta.disc || (mapOpt && mapOpt.discipline ? sacKind(mapOpt.discipline) : '') || (meta.routeId ? 'andere' : 'ziel');
  // Hütte / Tourenziel ohne Route
  if(!meta.routeId){
    if(mapOpt && Array.isArray(mapOpt.center) && mapOpt.center[0] > 2400000 && mapOpt.center[1] > 1050000){
      Object.assign(out, sacLv95(+mapOpt.center[0], +mapOpt.center[1]));
    }
    const staffed = sacCalendar(html, 'Hütte bewartet|Cabane gardiennée|Capanna custodita|Hut staffed');
    const shelter = sacCalendar(html, 'Schutzraum offen|Local d.hiver ouvert|Locale invernale aperto|Shelter open|Winterraum offen');
    if(staffed || shelter || /m-info-table__label[^>]*>\s*(Hüttentelefon|Kapazität)/.test(html)) out.kind = 'huette';
    if(staffed) out.staffed = staffed;
    if(shelter) out.shelter = shelter;
    const cap = sacInfoValue(html, 'Kapazität|Capacité|Capacità|Capacity');
    const beds = cap.match(/Schlafpl\S*:?\s*(\d+)/i), sh = cap.match(/Schutzraum:?\s*(\d+)/i);
    if(beds) out.beds = beds[1];
    if(sh) out.shelterBeds = sh[1];
    const tel = sacInfoValue(html, 'Hüttentelefon|Téléphone de la cabane|Telefono capanna|Hut phone');
    if(tel) out.phone = (tel.match(/\+?[\d\s]{9,}/) || [tel])[0].trim();
    const web = sacInfoValue(html, 'Online');
    const w = web.match(/https?:\/\/\S+/);
    if(w) out.web = w[0];
    // Zustiege (erste Tabelle der Routenauswahl)
    const zi = html.search(/<h3 class="m-route-selector__headline[^"]*">\s*(Zustiege|Accès|Accessi|Access)/);
    if(zi >= 0){
      const tEnd = html.indexOf('</table>', zi);
      const tbl = html.slice(zi, tEnd > 0 ? tEnd : zi + 60000);
      out.access = [];
      (tbl.match(/<tr class="m-route-selector__row[\s\S]*?<\/tr>/g) || []).forEach(row=>{
        const tds = row.match(/<td[\s\S]*?<\/td>/g) || [];
        if(!tds.length) return;
        const name = sacText((tds[0].match(/m-route-selector__label[^"]*">([\s\S]*?)<\/span>/) || [])[1] || '');
        if(!name) return;
        const href = (tds[0].match(/href="([^"]+)"/) || [])[1] || '';
        const dm = tds[0].match(/m-route-selector__label-column--([a-z-]+)/);
        const r = {name, normal: /Normalroute|voie normale|via normale|normal route/i.test(sacText(tds[0])), kind: sacKind(dm ? dm[1] : href.split('/').slice(-3, -2)[0])};
        if(tds[1]) r.difficulty = sacText(tds[1]);
        if(tds[2]) r.ascent = sacUpDown(tds[2]);
        if(tds[3]) r.descent = sacUpDown(tds[3]);
        if(tds[4]){ const ex = sacText(tds[4]); if(ex) r.exposition = ex.split(/\s*,\s*/); }
        if(/^https:\/\/www\.sac-cas\.ch\//.test(href)) r.url = href;
        out.access.push(r);
      });
      out.access = out.access.slice(0, 12);
    }
  }
  return out;
}

// Öffentlicher Beschreibungstext der Seite (Einleitung, Abschnitte der Routenbeschreibung, Zusatzinformationen)
// als Rohstoff für eine kurze Zusammenfassung in eigenen Worten. Wird nicht unverändert weitergegeben.
function sacDescription(html){
  html = String(html || '');
  const out = [];
  const intro = html.match(/<div class="m-introduction__copy c-rich-text">([\s\S]*?)<\/div>/);
  if(intro) out.push(sacText(intro[1]));
  const lead = html.match(/<div class="m-rich-text">\s*<div class="c-rich-text">((?:(?!<\/div>)[\s\S])*)<\/div>/);
  if(lead) out.push(sacText(lead[1]));
  // Routenbeschreibung: Akkordeon mit Titel (m-accordion__button) und Text (m-route-accordion__description)
  const re = /<a class="m-accordion__button[^"]*"[^>]*>((?:(?!<\/a>)[\s\S])*)<\/a>\s*<div class="m-accordion__body"[^>]*>\s*<div class="m-route-accordion__description[^"]*">((?:(?!<\/div>)[\s\S])*)<\/div>/g;
  let m;
  while((m = re.exec(html))){
    const t = sacText(m[1].replace(/<div[\s\S]*$/, '')), d = sacText(m[2]);
    if(d) out.push((t ? t + ': ' : '') + d);
  }
  // Zusatzinformationen (Text-Einträge, keine Kalender)
  const re2 = /<dt class="m-info-table__label[^"]*">((?:(?!<\/dt>)[\s\S])*)<\/dt>\s*<dd class="m-info-table__dd">\s*<div class="m-info-table-text__content">([\s\S]*?)<\/div>\s*<\/div>/g;
  while((m = re2.exec(html))){
    const t = sacText(m[1]), d = sacText(m[2]);
    if(d && !/^(Hüttentelefon|Online|Kapazität)/.test(t)) out.push(t + ': ' + d);
  }
  // Dienstleistungen der Hütte (Liste)
  const sv = html.match(/<dt class="m-info-table__label[^"]*">\s*(Dienstleistungen|Services|Servizi)\s*<\/dt>\s*<dd[^>]*>\s*<ul class="m-info-table-service-list__list[^"]*">((?:(?!<\/ul>)[\s\S])*)<\/ul>/);
  if(sv){
    const items = (sv[2].match(/<li[\s\S]*?<\/li>/g) || []).map(sacText).filter(Boolean);
    if(items.length) out.push(sv[1] + ': ' + items.join(', '));
  }
  return out.join('\n').slice(0, 15000);
}

// Hütten-Webseite: nur öffentliche http(s)-Adressen mit Namen (keine IP, kein localhost)
function sacSafeWebUrl(raw){
  let u;
  try{ u = new URL(String(raw || '').trim()); }catch(e){ return null; }
  if(!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if(!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h) || /\.(goog|internal)$/.test(h) || h === 'metadata.google.internal') return null;
  if(u.port && !/^(80|443)$/.test(u.port)) return null;
  return u;
}
// Sichtbarer Text einer Webseite und Links auf derselben Seite, die nach Preisen, Reservation oder Öffnungszeiten klingen
const SAC_WEB_KEYS = /preis|tarif|price|prix|prezz|reserv|buch|booking|prenot|öffnung|oeffnung|offen|ouvert|apert|opening|saison|info|übernacht|uebernacht|hütte|huette|cabane|capanna|winterraum/i;
function sacSiteText(html, baseUrl){
  html = String(html || '');
  const base = sacSafeWebUrl(baseUrl);
  const links = [];
  const re = /<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while((m = re.exec(html)) && links.length < 400){
    let u;
    try{ u = new URL(m[1].replace(/&amp;/g, '&'), base ? base.href : undefined); }catch(e){ continue; }
    if(!base || u.hostname !== base.hostname || !/^https?:$/.test(u.protocol)) continue;
    if(/\.(pdf|jpe?g|png|gif|zip|docx?)$/i.test(u.pathname)) continue;
    const label = sacText(m[2]).slice(0, 80);
    if(SAC_WEB_KEYS.test(label + ' ' + u.pathname)) links.push({url: u.href.split('#')[0], label});
  }
  const seen = new Set(), uniq = links.filter(l=> !seen.has(l.url) && seen.add(l.url) && l.url !== (base && base.href));
  const body = html.replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, ' ');
  return {text: sacText(body).slice(0, 12000), links: uniq};
}

module.exports = {sacParseUrl, sacParsePage, sacKind, sacLv95, sacDescription, sacSafeWebUrl, sacSiteText, SAC_HOST};
