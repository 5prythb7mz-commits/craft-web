// Craft - analisi del dispositivo, download giusto e uso senza internet.
"use strict";

const APPS = [
  { id: "filmcraft",   nome: "FilmCraft",   cosa: "Montaggio video, colore e audio", ver: "0.21.1" },
  { id: "effectcraft", nome: "EffectCraft", cosa: "Grafica animata ed effetti",      ver: "0.26.0" },
  { id: "soundcraft",  nome: "SoundCraft",  cosa: "Musica e suono",                  ver: "0.21.0" },
];
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...figli) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
  }
  for (const f of figli) n.append(f);
  return n;
};
const mb = (b) => (b / 1048576).toFixed(b > 104857600 ? 0 : 1).replace(".", ",") + " MB";

// ------------------------------------------------------------ 1. analisi
async function analizza() {
  const s = { so: "sconosciuto", arch: "", bit: "", modello: "" };
  const uad = navigator.userAgentData;
  if (uad && uad.getHighEntropyValues) {
    try {
      const v = await uad.getHighEntropyValues(["architecture", "bitness", "model", "platformVersion"]);
      s.so = v.platform || uad.platform; s.arch = v.architecture || ""; s.bit = v.bitness || ""; s.modello = v.model || "";
    } catch { s.so = uad.platform; }
  }
  const ua = navigator.userAgent;
  if (s.so === "sconosciuto" || !s.so) {
    if (/CrOS/.test(ua)) s.so = "Chrome OS";
    else if (/Windows/.test(ua)) s.so = "Windows";
    else if (/Android/.test(ua)) s.so = "Android";
    else if (/iPhone|iPad/.test(ua)) s.so = "iOS";
    else if (/Mac OS X/.test(ua)) s.so = "macOS";
    else if (/Linux/.test(ua)) s.so = "Linux";
  }
  if (!s.arch) {
    if (/aarch64|arm64|ARM/i.test(ua)) { s.arch = "arm"; s.bit = "64"; }
    else if (/x86_64|x64|Win64|WOW64|amd64/i.test(ua)) { s.arch = "x86"; s.bit = "64"; }
    else if (/CrOS/.test(ua)) { s.arch = /CrOS (\S+)/.exec(ua)?.[1]?.includes("aarch64") ? "arm" : "x86"; s.bit = "64"; }
  }
  s.nuclei = navigator.hardwareConcurrency || 0;
  s.ram = navigator.deviceMemory || 0;           // Chrome lo arrotonda e si ferma a 8
  s.schermo = screen.width ? `${screen.width}×${screen.height}` + (devicePixelRatio > 1 ? ` (densità ${devicePixelRatio}x)` : "") : "?";
  s.webgpu = false; s.gpu = "";
  if (navigator.gpu) {
    try {
      const a = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (a) { s.webgpu = true; const i = a.info || {}; s.gpu = [i.vendor, i.architecture, i.description].filter(Boolean).join(" "); }
    } catch {}
  }
  if (!s.gpu) {
    try {
      const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
      const ext = gl && gl.getExtension("WEBGL_debug_renderer_info");
      if (ext) s.gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    } catch {}
  }
  if (navigator.storage?.estimate) {
    try { const e = await navigator.storage.estimate(); s.spazio = e.quota - e.usage; } catch {}
  }
  return s;
}

function giudizio(s) {
  const punti = [];
  let livello = "buono";
  if (s.nuclei && s.nuclei < 4) { livello = "debole"; punti.push(`solo ${s.nuclei} nuclei di processore`); }
  if (s.ram && s.ram < 8) { livello = livello === "debole" ? "debole" : "medio"; punti.push(`circa ${s.ram} GB di memoria`); }
  if (!s.webgpu) { livello = livello === "buono" ? "medio" : livello; punti.push("WebGPU non disponibile (la grafica in Chrome usa WebGL2, piu' lenta)"); }
  const testo = {
    buono: "Adatto al montaggio, anche 4K con copie leggere.",
    medio: "Va bene per montaggi in Full HD; col 4K meglio lavorare su copie leggere.",
    debole: "Montaggi semplici in Full HD; il 4K sara' lento.",
  }[livello];
  return { livello, testo, punti };
}

// ------------------------------------------------------------ 2. versioni ufficiali
async function rilascio(app) {
  try {
    const r = await fetch(`https://api.github.com/repos/storytold/${app.id}/releases/latest`, { cache: "no-store" });
    if (!r.ok) throw 0;
    const d = await r.json();
    return { ver: d.tag_name.replace(/^v/, ""), assets: d.assets };
  } catch {
    return { ver: app.ver, assets: null };
  }
}

function sceltaFile(s) {
  const a64 = s.arch === "arm";
  switch (s.so) {
    case "Windows":
      if (a64) return [{ suf: "windows-arm64.msi", tipo: "Installatore Windows (ARM)" }, { suf: "windows-arm64-portable.zip", tipo: "Versione portatile" }];
      if (s.bit === "32") return [{ suf: "windows-x86.msi", tipo: "Installatore Windows (32 bit)" }];
      return [{ suf: "windows-x64.msi", tipo: "Installatore Windows" }, { suf: "windows-x64-portable.zip", tipo: "Versione portatile (senza installare)" }];
    case "macOS":
      return [{ suf: "macos-universal.dmg", tipo: "App per Mac" }];
    case "Linux":
      return [{ suf: `linux-${a64 ? "aarch64" : "x86_64"}.deb`, tipo: "Pacchetto Debian/Ubuntu" }, { suf: `linux-${a64 ? "aarch64" : "x86_64"}.AppImage`, tipo: "AppImage (qualsiasi Linux)" }];
    default:
      return [];
  }
}

async function mostraDownload(s) {
  const box = $("#download");
  box.replaceChildren();
  const scelte = sceltaFile(s);
  if (s.so === "Chrome OS") {
    box.append(el("p", {}, "Su Chromebook usa Craft in Chrome (sopra): non serve scaricare altro. ",
      "Se vuoi anche i programmi Linux, che hanno più funzioni ma richiedono Linux attivo, scarica ",
      el("a", { href: "craft-installer_1.2.0_all.deb", download: "" }, "l'installatore automatico (10 KB)"),
      ", mettilo in «File Linux» e nel Terminale scrivi:"),
      el("p", {}, el("code", {}, "sudo apt install -y ~/craft-installer_1.2.0_all.deb && craft-installa")),
      el("p", { class: "nota" }, "Scarica le ultime versioni ufficiali, controlla impronte e contenuto, passa l'antivirus e solo allora installa. Google non permette più di installare i .deb col doppio clic."));
    return;
  }
  if (!scelte.length) {
    box.append(el("p", {}, `Su ${s.so} i programmi non si installano: usa le versioni nel browser qui sopra, oppure apri questa pagina da un computer.`));
    return;
  }
  const rel = await Promise.all(APPS.map(rilascio));
  APPS.forEach((app, i) => {
    const r = rel[i];
    const riga = el("div", { class: "dl" }, el("b", {}, `${app.nome} ${r.ver}`));
    for (const sc of scelte) {
      const nome = `${app.id}-${r.ver}-${sc.suf}`;
      const asset = r.assets?.find((x) => x.name === nome);
      const url = asset?.browser_download_url || `https://github.com/storytold/${app.id}/releases/download/v${r.ver}/${nome}`;
      const info = asset ? ` · ${mb(asset.size)}` : "";
      const link = el("a", { class: "btn", href: url, rel: "noopener" }, `⬇ ${sc.tipo}${info}`);
      riga.append(link);
      if (asset?.digest) riga.append(el("code", { title: "Impronta SHA256 ufficiale" }, asset.digest.replace("sha256:", "SHA256 ")));
    }
    box.append(riga);
  });
  if (s.so === "Windows") {
    box.append(el("p", { class: "nota" },
      "Dopo lo scaricamento puoi controllare che il file sia identico all'originale: in PowerShell scrivi ",
      el("code", {}, "Get-FileHash $HOME\\Downloads\\nome-del-file"), " e confronta con l'impronta qui sopra. ",
      "Al primo avvio Windows deve indicare come editore «Learning Machines Inc»."));
  }
}

function mostraSpecifiche(s) {
  const g = giudizio(s);
  const righe = [
    ["Sistema", s.so + (s.modello ? ` (${s.modello})` : "")],
    ["Processore", `${s.arch === "arm" ? "ARM" : s.arch === "x86" ? "Intel/AMD" : "?"} ${s.bit ? s.bit + " bit" : ""} · ${s.nuclei || "?"} nuclei`],
    ["Memoria", s.ram ? `circa ${s.ram} GB` : "non indicata dal browser"],
    ["Scheda video", (s.gpu || "non indicata") + (s.webgpu ? " · WebGPU sì" : " · WebGPU no")],
    ["Schermo", s.schermo],
  ];
  if (s.spazio) righe.push(["Spazio per l'uso offline", mb(s.spazio)]);
  const t = $("#spec"); t.replaceChildren();
  for (const [k, v] of righe) t.append(el("tr", {}, el("th", {}, k), el("td", {}, v)));
  $("#giudizio").replaceChildren(el("b", { class: g.livello }, g.testo), ...(g.punti.length ? [el("br"), "Motivo: " + g.punti.join("; ") + "."] : []));
}

// ------------------------------------------------------------ 3. installazione e uso offline
let promptInstalla = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptInstalla = e; $("#installa").hidden = false; });
window.addEventListener("appinstalled", () => { $("#installa").hidden = true; $("#statoInstalla").textContent = "Craft è installato: lo trovi tra le app."; });

async function installa() {
  if (!promptInstalla) return;
  promptInstalla.prompt();
  await promptInstalla.userChoice;
  promptInstalla = null;
  $("#installa").hidden = true;
}

const CACHE = "craft-offline-v1";
async function scaricaOffline() {
  const btn = $("#offline"), stato = $("#statoOffline");
  btn.disabled = true;
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
    const elenco = await (await fetch("files.json", { cache: "no-store" })).json();
    const cache = await caches.open(CACHE);
    let fatto = 0, byte = 0;
    for (const f of elenco.files) {
      stato.textContent = `Scarico ${f.path} (${fatto + 1}/${elenco.files.length}, ${mb(byte)} di ${mb(elenco.totale)})...`;
      const gia = await cache.match(f.path);
      if (!gia) {
        const r = await fetch(f.path, { cache: "reload" });
        if (!r.ok) throw new Error(`${f.path}: ${r.status}`);
        await cache.put(f.path, r);
      }
      fatto++; byte += f.size;
    }
    localStorage.setItem("craftOffline", elenco.versione);
    stato.textContent = `Fatto: ${elenco.files.length} file (${mb(byte)}). Ora Craft funziona anche senza internet.`;
  } catch (e) {
    stato.textContent = "Scaricamento interrotto: " + e.message + ". Riprova: riparte da dove si era fermato.";
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------ avvio
(async () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  $("#installa").addEventListener("click", installa);
  $("#offline").addEventListener("click", scaricaOffline);
  if (localStorage.getItem("craftOffline")) $("#statoOffline").textContent = "Già scaricato: funziona anche senza internet.";
  const s = await analizza();
  mostraSpecifiche(s);
  if (s.so === "Chrome OS") $("#consigloChrome").hidden = false;
  await mostraDownload(s);
})();
