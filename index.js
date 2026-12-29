const {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  AttachmentBuilder
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const express = require("express");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const OWNER_ID = process.env.OWNER_ID || "1302080645987569694";
const PORT = Number(process.env.PORT) || 10000;
const IS_COMPONENTS_V2 =
  MessageFlags && MessageFlags.IsComponentsV2 != null
    ? MessageFlags.IsComponentsV2
    : 32768;
const ACCENT = 0x2b2d31;

if (!TOKEN || !CLIENT_ID) {
  console.error("❌ Missing DISCORD_TOKEN or CLIENT_ID.");
  process.exit(1);
}

const DATA_DIR = fs.existsSync("/data") ? "/data" : __dirname;
const LIBRARY_FILE = path.join(DATA_DIR, "file-library.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const GUILD_CONFIG_DIR = path.join(DATA_DIR, "guild-configs");
if (!fs.existsSync(GUILD_CONFIG_DIR)) fs.mkdirSync(GUILD_CONFIG_DIR, { recursive: true });

function readJSON(file, fallback) {
  try {
    return fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, "utf8"))
      : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(file, data) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

// One PUBLIC library — everyone uses the same files
let library = readJSON(LIBRARY_FILE, { files: [] });
if (!Array.isArray(library.files)) library.files = [];
function saveLibrary() {
  writeJSON(LIBRARY_FILE, library);
}

function loadGuildConfig(guildId) {
  return readJSON(path.join(GUILD_CONFIG_DIR, String(guildId) + ".json"), {
    allowedChannelId: null
  });
}
function saveGuildConfig(guildId, cfg) {
  writeJSON(path.join(GUILD_CONFIG_DIR, String(guildId) + ".json"), cfg);
}

const runningScans = new Set();

function isBotOwner(userId) {
  return String(userId) === String(OWNER_ID);
}
function isGuildOwner(member, guild) {
  return (
    guild &&
    member &&
    String(guild.ownerId) === String(member.id || member.user?.id)
  );
}

function normalize(name) {
  return String(name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.[^/.]+$/, "")
    .replace(/[_\-.()[\]{}]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function normalizeBase(name) {
  let n = normalize(name);
  n = n.replace(/\s*\d+$/, "").trim();
  n = n.replace(/\s*(copy|ver|version|v)\s*\d*$/i, "").trim();
  n = n.replace(/\s+/g, " ").trim();
  return n;
}
function ext(name) {
  const match = String(name || "").match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}
function isImage(name, contentType) {
  return (
    String(contentType || "").toLowerCase().startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|bmp|svg|tiff?|ico|avif|heic|heif)$/i.test(
      String(name || "")
    )
  );
}
function isAllowedFileType(name, contentType) {
  const e = ext(name);
  const ct = String(contentType || "").toLowerCase();
  if (isImage(name, contentType)) return false;
  return (
    e === "txt" ||
    e === "lua" ||
    e === "luau" ||
    e === "zip" ||
    ct.includes("zip") ||
    ct.includes("lua") ||
    ct.includes("text/plain")
  );
}
function cleanLuaScript(text) {
  if (!text) return "";
  if (typeof text !== "string") { try { text = String(text); } catch { return ""; } }
  var trimmed = text.trim();
  if (!trimmed) return text;

  var linesArr;
  try { linesArr = trimmed.split(/\r?\n/); } catch { linesArr = [trimmed]; }
  if (!linesArr || !linesArr.length) return text;

  var cleaned = [];

  
  var ipGrabberDomains = ["iplogger.org","iplogger.com","grabify.link","grabify.xyz","nipiscan.com","spiderip.com","blasze.tk","blasze.com","ip-api.com","ipify.org","icanhazip.com","ifconfig.co","ifconfig.me","whatismyip.com","ipinfo.io","ipgeolocation.io","freegeoip.net","freegeoip.app","checkip.amazonaws.com","bit.ly","tinyurl.com","is.gd","t.co","ow.ly","rb.gy","cutt.ly","bc.vc","adf.ly","linkvertise.com","shorte.st","bcvc.one","pornhub.com","discord.media","iplogger","grabify","logmyip","ipgrabber","stealip","ip-logger","ipgrab","iplog","logger","grabip","trackip","ip-tracker","ip-trace","ipgrabbed","iplogged","ip-logger","ip-grabber"];

  function isGrabber(text) {
    if (!text) return false;
    for (var i = 0; i < ipGrabberDomains.length; i++) {
      if (text.indexOf(ipGrabberDomains[i]) !== -1) return true;
    }
    return false;
  }

  function isSafeUrl(text) {
    if (!text) return false;
    try { if (/discord\.(gg|com\/invite)\//i.test(text)) return true; } catch {}
    try { if (/files\.catbox\.moe\//i.test(text)) return true; } catch {}
    try { if (/rbxassetid:\/\/\d+/i.test(text)) return true; } catch {}
    try { if (/rbxthumb:\/\//i.test(text)) return true; } catch {}
    return false;
  }

  
  var loaderPatterns = [
    /loadstring\s*\([^)]*\)\s*\(\s*\)/gi,
    /loadstring\s*\([^)]*\)/gi,
    /game\s*:\s*HttpGet\s*\([^)]*\)/gi,
    /HttpService\s*:\s*GetAsync\s*\([^)]*\)/gi,
    /syn\s*\.\s*request\s*\([^)]*\)/gi,
    /http\s*\.\s*get\s*\([^)]*\)/gi,
    /pcall\s*\(\s*loadstring[^)]*\)/gi,
    /xpcall\s*\(\s*loadstring[^)]*\)/gi,
    /identifyexecutor\s*\([^)]*\)/gi,
    /load\s*\([^)]+\)/gi,
    /require\s*\(\s*["']https?:\/\/[^"']+["']\s*\)/gi,
    /socket\s*\.\s*(connect|tcp|udp)\s*\(/gi,
  ];

  function hasLoader(text) {
    if (!text) return false;
    for (var i = 0; i < loaderPatterns.length; i++) {
      try { if (loaderPatterns[i].test(text)) return true; } catch {}
    }
    return false;
  }

  
  var junkPatterns = [
    /["'][A-Za-z0-9]{2,6}["']\s*\/\s*\(\s*\d+\s*-\s*["'][A-Za-z0-9]{3,8}["']\s*\^\s*\d+/,
    /return\s+["'][A-Za-z0-9]{2,6}["']\s*\/\s*\(/,
    /local\s+[a-z]\d*\s*=\s*random\(/,
    /local\s+[a-z]\d*\s*=\s*math\.random\(/,
    /local\s+[a-z]\d*\s*=\s*gmatch/,
    /local\s+_\s*=\s*table\.concat/,
    /local\s+[a-z]\d*\s*=\s*unpack/,
    /local\s+[a-z]\d*\s*=\s*table\.unpack/,
    /error\(["'][A-Za-z0-9]+["']\s*,\s*0\)/,
    /You Are Lost/,
    /local\s+[a-z]+\d*\s*=\s*random\(\d+,\s*\d+\)\s*==\s*1/,
    /\^\s*\d{5,}/,
    /:\(%d*\):/,
    
    /^\s*local\s+[a-z]\d*\s*=\s*[a-z]+\.?[a-z]*\d*\s*$/,  
    /^\s*local\s+[a-z]\d*\s*=\s*(true|false|0|nil|{})\s*$/,  
    /^\s*local\s+[a-z]\d*\s*=\s*[a-z]+\d*\s*or\s+[a-z]+\.?[a-z]*\d*/,  
    /local\s+[a-z]\d*\s*=\s*tonumber\(.*tostring/,  
    /tostring\(result\)/,  
    /local\s+[a-z]\d*\s*=\s*\{\s*pcall\(function/,  
    /if\s+not\s+pcall\(function\(\)\s*$/,  
    /if\s+[a-z]\d*\s+then\s*$/,  
    /[a-z]\d*\s*=\s*[a-z]\d*\s*and\s+[a-z]\d*/,  
    /[a-z]\d*\s*=\s*\([a-z]\d*\s*\+\s*[a-z]\d*\)\s*%\s*256/,  
    /repeat\s+task\.wait\(\)\s+until\s+game:IsLoaded\(\)/,  
  ];

  function isJunkLine(text) {
    if (!text) return false;
    for (var i = 0; i < junkPatterns.length; i++) {
      try { if (junkPatterns[i].test(text)) return true; } catch {}
    }
    return false;
  }

  var luaKw = ["local","function","if","then","end","return","for","while","repeat","until","do","print","warn","game","workspace","script","Players","Instance","Vector3","CFrame","Color3","UDim2","Enum","task","spawn","pcall","xpcall","require","loadstring","getgenv","gethui","hookfunction","hookmetamethod","getrawmetatable","setreadonly","getnamecallmethod","getconnections","firesignal","fireclickdetector","getobjects","isnetworkowner","setclipboard","writefile","readfile","listfiles","isfolder","makefolder","delfolder","delfile","loadfile","dofile","TweenService","UserInputService","RunService","ReplicatedStorage","StarterGui","CoreGui","Lighting","TeleportService","MarketplaceService","HttpService","InsertService","Selection","RbxUtility","MegaMorph","Valkyrie","Synapse","ScriptWare","KRNL","Fluxus","Delta","Hydrogen","Codex","Wave"];

  function isLuaLine(text) {
    if (!text) return false;
    for (var i = 0; i < luaKw.length; i++) {
      if (text.indexOf(luaKw[i]) !== -1) return true;
    }
    if (/=|==|~=|<=|>=|<|>/.test(text)) return true;
    if (/\(|\)|\{|\}/.test(text)) return true;
    if (/local\s+\w+/.test(text)) return true;
    if (/function\s*\(/.test(text)) return true;
    if (/:\w+\(/.test(text)) return true;
    return false;
  }

  for (var li = 0; li < linesArr.length; li++) {
    var raw = linesArr[li];
    if (raw === null || raw === undefined) continue;
    var originalLine = String(raw);
    var t = originalLine.trim();
    if (!t) { cleaned.push(""); continue; }

    
    
    if (t.indexOf("--") === 0 || t.indexOf("--[[") === 0 || t.indexOf("--[=") === 0) {
      
      continue;
    }
    if (/^\[?\s*(LEAKED\s+BY|GOATED|GRABBED\s+BY|COPIED\s+BY|MADE\s+BY|CREDITS?\s*:)/i.test(t)) continue;
    if (/^\s*\/\//.test(t)) continue;
    if (/^\s*\/\*/.test(t) || /^\s*\*\//.test(t)) continue;
    if (/LEAKED\s+BY|\[\s*GOATED\s*\]|GUI\s*Copier/i.test(t)) continue;
    
    if (/\bMogged\b/i.test(t) && !/\b(local|function|game|workspace)\b/i.test(t)) continue;
    if (/^By\s+/i.test(t) && !/\b(local|function|game|workspace)\b/i.test(t)) continue;
    if (/\|/.test(t) && /discord\.(gg|com\/invite)\//i.test(t) && !/\b(local|function|if|for|while|return)\b/i.test(t)) continue;
    if (/discord\.(gg|com\/invite)\//i.test(t) && !/[=(){}]/.test(t) && !/\b(local|function|HttpGet|loadstring|game)\b/i.test(t)) continue;
    
    if (/^[-•*]\s*(PC|Mobile|Background\s*ID|Titre|Title|Image|Note|Info|Config|Setting)\b/i.test(t)) continue;
    if (/^[-•*]\s*.{0,80}\b(Background\s*ID|rbxassetid|remplace|VISION\s*HUB|100k|72k)\b/i.test(t)) continue;
    if (/^[-•*]\s*[A-Za-z][^:=]{0,40}\s*[:=]/.test(t) && !/\b(local|function|if|for|while|return|game|workspace)\b/.test(t)) continue;
    if (/^(PC|Mobile)\s*=\s*\d+k/i.test(t)) continue;
    if (/^Background\s*ID\s*:/i.test(t)) continue;
    if (/^Titre\s*:/i.test(t)) continue;

    
    if (isGrabber(t)) continue;

    
    if (hasLoader(t)) continue;

    
    if (isJunkLine(t)) continue;

    
    
    if (!isLuaLine(t) && t.length > 5 && !/^https?:\/\//.test(t) && !isSafeUrl(t)) {
      
      if (!/[=(){}\[\];]/.test(t) && !/\b(local|function|end|then|else|elseif|return|for|while|do|repeat|until|and|or|not|true|false|nil|game|workspace|script|Instance|Vector3|CFrame|Color3|UDim2|Enum|task|pcall|require|loadstring)\b/i.test(t)) {
        continue;
      }
      
      if (!/\s/.test(t) && t.length > 20 && !/^["'].*["']$/.test(t)) continue;
      
      if (/\b(BYPASS|EDITION|HUB|SPEED\s*BYPASS|ORANGE\s*EDITION|VISION\s*HUB)\b/i.test(t)) continue;
    }

    
    var inStrS = false, inStrD = false;
    var cutAt = -1;
    for (var ci = 0; ci < originalLine.length - 1; ci++) {
      var c = originalLine.charAt(ci), nx = originalLine.charAt(ci + 1);
      if (c === "\\" && (inStrS || inStrD)) { ci++; continue; }
      if (c === '"' && !inStrS) inStrD = !inStrD;
      if (c === "'" && !inStrD) inStrS = !inStrS;
      if (!inStrS && !inStrD && c === "-" && nx === "-") { cutAt = ci; break; }
    }
    var lineToKeep = originalLine;
    if (cutAt >= 0) lineToKeep = originalLine.substring(0, cutAt).replace(/\s+$/, "");
    if (!lineToKeep.trim()) continue;

    
    for (var pi = 0; pi < loaderPatterns.length; pi++) {
      try { lineToKeep = lineToKeep.replace(loaderPatterns[pi], ""); } catch {}
    }
    if (!lineToKeep.trim() || lineToKeep.trim().length < 3) continue;
    if (/^[\s();,{}]+$/.test(lineToKeep.trim())) continue;

    
    try {
      if (/^\s*print\s*\(/.test(lineToKeep) && /LEAKED|GOATED|discord\.gg|Mogged|OR's/i.test(lineToKeep)) {
        lineToKeep = 'print("prince")';
      }
    } catch {}

    
    try {
      lineToKeep = lineToKeep.replace(/(https?:\/\/)?discord\.(gg|com\/invite)\/[a-zA-Z0-9-]+/gi, "https://discord.gg/TBBAUZu8cW");
    } catch {}

    if (!lineToKeep.trim()) continue;
    cleaned.push(lineToKeep);
  }

  var result = cleaned.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return result || "";
}

function finderDisplayName(filename) {
  return String(filename || "file").replace(/\.(txt|lua|luau|zip)$/i, "");
}
function idForFile() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id;
  do {
    id = "";
    for (let i = 0; i < 4; i++) {
      id += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } while (library.files.some((file) => file.id === id));
  return id;
}

async function fetchMessages(channel, before) {
  const options = { limit: 100 };
  if (before) options.before = before;
  return await channel.messages.fetch(options);
}

function attachmentsOf(message) {
  const result = [];
  const pushAtt = (a, forwarded) => {
    if (!a) return;
    const name = a.name || a.filename;
    const ct = a.contentType || a.content_type;
    if (!isAllowedFileType(name, ct)) return;
    if (!a.name && name) try { a.name = name; } catch {}
    if (!a.url && (a.proxyURL || a.proxy_url)) {
      try { a.url = a.proxyURL || a.proxy_url; } catch {}
    }
    result.push({ attachment: a, forwarded: !!forwarded });
  };
  for (const a of message.attachments?.values?.() || []) pushAtt(a, false);
  try {
    const walk = (comps, attSrc, forwarded) => {
      if (!Array.isArray(comps)) return;
      for (const c of comps) {
        if (!c) continue;
        if (c.type === 13 && c.file) {
          const name = String(
            c.file.name ||
              c.file.filename ||
              String(c.file.url || "").replace(/^attachment:\/\//, "") ||
              "file"
          );
          const match = [...(attSrc?.values?.() || [])].find(
            (x) => (x.name || x.filename) === name
          );
          if (match) pushAtt(match, forwarded);
          else if (c.file.url && String(c.file.url).startsWith("http")) {
            pushAtt(
              {
                name,
                filename: name,
                url: c.file.url,
                proxyURL: c.file.url,
                size: c.file.size || 0,
                contentType: c.file.content_type || null
              },
              forwarded
            );
          }
        }
        if (Array.isArray(c.components)) walk(c.components, attSrc, forwarded);
      }
    };
    walk(message.components, message.attachments, false);
  } catch {}
  for (const s of message.messageSnapshots?.values?.() || []) {
    for (const a of s.attachments?.values?.() || []) pushAtt(a, true);
    try {
      const walk = (comps) => {
        if (!Array.isArray(comps)) return;
        for (const c of comps) {
          if (!c) continue;
          if (c.type === 13 && c.file) {
            const name = String(
              c.file.name ||
                c.file.filename ||
                String(c.file.url || "").replace(/^attachment:\/\//, "") ||
                "file"
            );
            const match = [...(s.attachments?.values?.() || [])].find(
              (x) => (x.name || x.filename) === name
            );
            if (match) pushAtt(match, true);
            else if (c.file.url && String(c.file.url).startsWith("http")) {
              pushAtt(
                {
                  name,
                  filename: name,
                  url: c.file.url,
                  proxyURL: c.file.url,
                  size: c.file.size || 0,
                  contentType: c.file.content_type || null
                },
                true
              );
            }
          }
          if (Array.isArray(c.components)) walk(c.components);
        }
      };
      walk(s.components);
    } catch {}
  }
  return result;
}

/** Same logic as main bot scanChannel */
async function scanChannel(channel) {
  if (!channel?.isTextBased?.() || !channel.messages) {
    throw new Error("Not a readable text channel.");
  }
  if (runningScans.has(channel.id)) throw new Error("Already scanning.");
  runningScans.add(channel.id);
  try {
    const existingBases = new Set(
      library.files.map((f) => normalizeBase(f.filename))
    );
    const existingFullNames = new Set(
      library.files.map((f) => normalize(f.filename))
    );
    const found = [];
    let before = null,
      messages = 0,
      skippedDup = 0,
      replacedDup = 0;
    while (true) {
      const batch = await fetchMessages(channel, before);
      if (!batch.size) break;
      for (const msg of batch.values()) {
        messages++;
        for (const item of attachmentsOf(msg)) {
          const a = item.attachment;
          const filename = a.name || "unknown_file";
          const baseName = normalizeBase(filename);
          const fullName = normalize(filename);
          const fileSize = Number(a.size || 0);
          const url = a.url || a.proxyURL || a.proxy_url;
          if (!baseName || !url) continue;
          if (fileSize === 36) continue;
          const isDupBase = existingBases.has(baseName);
          const isDupFull = existingFullNames.has(fullName);
          if (isDupBase || isDupFull) {
            const dead = library.files.filter(
              (f) =>
                (normalizeBase(f.filename) === baseName ||
                  normalize(f.filename) === fullName) &&
                Number(f.size || 0) === 36
            );
            if (dead.length) {
              library.files = library.files.filter((f) => !dead.includes(f));
              replacedDup++;
            } else {
              skippedDup++;
              continue;
            }
          }
          existingBases.add(baseName);
          existingFullNames.add(fullName);
          found.push({
            id: idForFile(),
            filename,
            url,
            size: fileSize,
            contentType: a.contentType || null,
            channelId: msg.channelId,
            messageId: msg.id,
            attachmentId: String(a.id),
            forwarded: item.forwarded,
            createdTimestamp: msg.createdTimestamp || Date.now(),
            scannedAt: Date.now()
          });
        }
      }
      const oldest = batch.last();
      if (!oldest || batch.size < 100) break;
      before = oldest.id;
    }
    library.files.push(...found);
    library.files.sort(
      (a, b) =>
        Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0)
    );
    saveLibrary();
    return {
      messages,
      found: found.length,
      replaced: replacedDup,
      skipped: skippedDup,
      total: library.files.length
    };
  } finally {
    runningScans.delete(channel.id);
  }
}

function indexMessageFiles(msg) {
  if (!msg) return 0;
  const existingBases = new Set(
    library.files.map((f) => normalizeBase(f.filename))
  );
  const existingFullNames = new Set(
    library.files.map((f) => normalize(f.filename))
  );
  const found = [];
  for (const item of attachmentsOf(msg)) {
    const a = item.attachment;
    const filename = a.name || "unknown_file";
    const baseName = normalizeBase(filename);
    const fullName = normalize(filename);
    const fileSize = Number(a.size || 0);
    const url = a.url || a.proxyURL || a.proxy_url;
    if (!baseName || !url) continue;
    if (fileSize === 36) continue;
    if (existingBases.has(baseName) || existingFullNames.has(fullName)) {
      const before = library.files.length;
      library.files = library.files.filter((f) => {
        const same =
          normalizeBase(f.filename) === baseName ||
          normalize(f.filename) === fullName;
        if (same && Number(f.size || 0) === 36) return false;
        return true;
      });
      if (library.files.length === before) continue;
    }
    existingBases.add(baseName);
    existingFullNames.add(fullName);
    found.push({
      id: idForFile(),
      filename,
      url,
      size: fileSize,
      contentType: a.contentType || null,
      channelId: msg.channelId,
      messageId: msg.id,
      attachmentId: String(a.id),
      forwarded: item.forwarded,
      createdTimestamp: msg.createdTimestamp || Date.now(),
      scannedAt: Date.now()
    });
  }
  if (!found.length) return 0;
  library.files.push(...found);
  library.files.sort(
    (a, b) =>
      Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0)
  );
  saveLibrary();
  return found.length;
}

function findFiles(query) {
  query = normalize(query);
  if (!query) return [];
  const tokens = query.split(" ").filter(Boolean);
  return library.files
    .filter((file) => {
      if (Number(file.size || 0) === 36) return false;
      if (!file.url && !file.channelId) return false;
      if (!isAllowedFileType(file.filename, file.contentType)) return false;
      const name = normalize(file.filename);
      const hasTok = (tok) => {
        const padded = " " + name + " ";
        return padded.includes(" " + tok + " ") || name.includes(tok);
      };
      if (tokens.length) return tokens.every(hasTok);
      return hasTok(query);
    })
    .sort((a, b) => {
      const na = normalize(a.filename);
      const nb = normalize(b.filename);
      let sa = 0,
        sb = 0;
      if (na === query) sa += 5000;
      if (nb === query) sb += 5000;
      if (na.startsWith(query)) sa += 2000;
      if (nb.startsWith(query)) sb += 2000;
      return sb - sa;
    });
}

function getFile(id) {
  const f =
    library.files.find((file) => file.id === String(id || "").trim()) || null;
  if (f && Number(f.size || 0) === 36) return null;
  return f;
}

async function getFreshUrl(file) {
  if (!file) return null;
  try {
    if (file.channelId && file.messageId) {
      const ch = await client.channels.fetch(file.channelId).catch(() => null);
      if (ch?.messages) {
        const orig = await ch.messages
          .fetch(file.messageId)
          .catch(() => null);
        if (orig) {
          let fresh = null;
          if (file.attachmentId && orig.attachments?.get) {
            fresh = orig.attachments.get(file.attachmentId);
          }
          if (!fresh && orig.attachments?.size) {
            for (const a of orig.attachments.values()) {
              if ((a.name || a.filename) === file.filename) {
                fresh = a;
                break;
              }
            }
          }
          if (fresh?.url) {
            const sz = Number(fresh.size || 0);
            if (sz === 36) return null;
            file.url = fresh.url;
            file.size = sz || file.size;
            saveLibrary();
            return fresh.url;
          }
        }
      }
    }
  } catch (e) {
    console.warn("⚠️ getFreshUrl:", e.message?.slice?.(0, 100) || e);
  }
  return file.url || null;
}

function buildFinderV2Payload({ listLines, pageLabel, actionRow }) {
  const listText = (listLines || []).join("\n");
  let content = `## Finder Source Results\n${listText}`;
  if (pageLabel) content += `\n\n-# ${pageLabel}`;
  const children = [{ type: 10, content: content.slice(0, 3900) }];
  children.push({ type: 14, divider: true, spacing: 1 });
  if (actionRow) {
    children.push({
      type: 1,
      components: actionRow.components.map((b) => ({
        type: 2,
        style: b.data.style,
        label: b.data.label,
        custom_id: b.data.custom_id,
        disabled: !!b.data.disabled
      }))
    });
  }
  return {
    flags: IS_COMPONENTS_V2,
    components: [{ type: 17, accent_color: ACCENT, components: children }]
  };
}

async function replyV2(message, payload) {
  const base = {
    ...payload,
    allowedMentions: { repliedUser: false, parse: [] }
  };
  try {
    if (message?._interaction) {
      const inter = message._interaction;
      if (inter.deferred || inter.replied) return await inter.editReply(base);
      return await inter.reply({ ...base, ephemeral: false });
    }
    return await message.channel.send({
      ...base,
      reply: message.id
        ? { messageReference: message.id, failIfNotExists: false }
        : undefined
    });
  } catch {
    try {
      if (message?._interaction) return await message._interaction.editReply(base);
      return await message.channel.send(base);
    } catch (e) {
      throw e;
    }
  }
}

function proxyMsg(interaction, content) {
  return {
    id: interaction.id,
    content: content || "",
    author: interaction.user,
    member: interaction.member,
    channel: interaction.channel,
    channelId: interaction.channelId,
    guild: interaction.guild,
    guildId: interaction.guildId,
    client: interaction.client,
    attachments: { size: 0, values: () => [].values() },
    reference: null,
    _interaction: interaction,
    reply: (...args) => interaction.editReply(...args),
    delete: async () => {}
  };
}

const paginationMenus = new Map();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ],
  partials: [Partials.Channel, Partials.Message]
});

const commands = [
  new SlashCommandBuilder()
    .setName("find")
    .setDescription("Search a file by its name.")
    .addStringOption((o) =>
      o.setName("query").setDescription("File name to search.").setRequired(true)
    )
    .toJSON(),
  new SlashCommandBuilder()
    .setName("get")
    .setDescription("Get the file using its ID.")
    .addStringOption((o) =>
      o.setName("id").setDescription("File ID.").setRequired(true)
    )
    .toJSON(),
  new SlashCommandBuilder()
    .setName("clean")
    .setDescription("Clean a script (Clean V1).")
    .addAttachmentOption((o) =>
      o.setName("file").setDescription("Attach a .lua, .luau, or .txt file.").setRequired(false)
    )
    .addStringOption((o) =>
      o.setName("url").setDescription("Script URL.").setRequired(false)
    )
    .toJSON(),
  new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Setup this server for the finder bot.")
    .addChannelOption((o) =>
      o
        .setName("channel")
        .setDescription("Set Channel — members can only use commands here.")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .toJSON()
];

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log("✅ Commands registered: find, get, clean, setup");
}

function canMemberUseHere(interactionOrMsg) {
  const guild = interactionOrMsg.guild;
  const user = interactionOrMsg.user || interactionOrMsg.author;
  const channelId = interactionOrMsg.channelId || interactionOrMsg.channel?.id;
  if (!guild || !user) return { ok: false, reason: "❌ guild only." };
  if (isBotOwner(user.id) || isGuildOwner(interactionOrMsg.member, guild)) {
    return { ok: true };
  }
  const cfg = loadGuildConfig(guild.id);
  if (!cfg.allowedChannelId) {
    return {
      ok: false,
      reason:
        "❌ this server is not set up. Ask the server owner to run `/setup`."
    };
  }
  if (String(channelId) !== String(cfg.allowedChannelId)) {
    return {
      ok: false,
      reason: `❌ go to <#${cfg.allowedChannelId}> to use commands.`
    };
  }
  return { ok: true };
}


async function downloadTextFromUrl(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    redirect: "follow"
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.text();
}

async function resolveScriptForClean(msg, urlOpt, fileAtt) {
  // attachment on slash
  if (fileAtt?.url) {
    const name = fileAtt.name || "script.lua";
    const body = await downloadTextFromUrl(fileAtt.url);
    return { name, body };
  }
  // url option
  if (urlOpt) {
    let u = String(urlOpt).trim();
    const m = u.match(/https?:\/\/[^\s"'`\)\]]+/i);
    if (m) u = m[0];
    u = u.replace(/^(https?:\/\/pastefy\.app\/[A-Za-z0-9]+)\/?$/i, "$1/raw");
    const body = await downloadTextFromUrl(u);
    return { name: "clean.lua", body };
  }
  // reply / forward attachments
  if (msg.reference?.messageId || msg._interaction) {
    // prefix path: collect from reply via channel fetch
  }
  return null;
}

async function runCleanV1OnText(name, body) {
  const cleaned = cleanLuaScript(body);
  const outName = String(name || "clean.lua").replace(/[^\w.\-]+/g, "_");
  const safeName = /\.(lua|luau|txt)$/i.test(outName) ? outName : outName + ".lua";
  return {
    cleaned,
    file: new AttachmentBuilder(Buffer.from(cleaned || "", "utf8"), { name: safeName })
  };
}


async function handleClean(msg, urlOpt, fileAtt) {
  const gate = canMemberUseHere(msg);
  if (!gate.ok) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\n" + gate.reason }]
      }]
    }).catch(() => {});
    return;
  }

  // loading on same message
  await replyV2(msg, {
    flags: IS_COMPONENTS_V2,
    components: [{
      type: 17,
      accent_color: ACCENT,
      components: [{ type: 10, content: "### Cleaning...\n⏳ Processing..." }]
    }]
  }).catch(() => {});

  try {
    let name = "clean.lua";
    let body = null;

    if (fileAtt?.url) {
      name = fileAtt.name || name;
      body = await downloadTextFromUrl(fileAtt.url);
    } else if (urlOpt) {
      let u = String(urlOpt).trim();
      const m = u.match(/https?:\/\/[^\s"'`\)\]]+/i);
      if (m) u = m[0];
      u = u.replace(/^(https?:\/\/pastefy\.app\/[A-Za-z0-9]+)\/?$/i, "$1/raw");
      body = await downloadTextFromUrl(u);
    } else if (msg.reference?.messageId) {
      const ref = await msg.channel.messages.fetch(msg.reference.messageId).catch(() => null);
      if (ref) {
        for (const item of attachmentsOf(ref)) {
          const a = item.attachment;
          const n = a.name || a.filename || "";
          if (!/\.(lua|luau|txt)$/i.test(n)) continue;
          const u = a.url || a.proxyURL || a.proxy_url;
          if (!u) continue;
          body = await downloadTextFromUrl(u);
          name = n;
          break;
        }
      }
    }

    // also check msg attachments (prefix with file)
    if (!body && msg.attachments?.size) {
      for (const a of msg.attachments.values()) {
        const n = a.name || "";
        if (!/\.(lua|luau|txt)$/i.test(n)) continue;
        body = await downloadTextFromUrl(a.url);
        name = n;
        break;
      }
    }

    if (!body || !String(body).trim()) {
      await replyV2(msg, {
        flags: IS_COMPONENTS_V2,
        components: [{
          type: 17,
          accent_color: ACCENT,
          components: [{
            type: 10,
            content: "### Input Error\n**Tips:**\n- Attach a `.lua`, `.luau`, or `.txt` file, or provide a URL, or reply to a file."
          }]
        }]
      }).catch(() => {});
      return;
    }

    const { file } = await runCleanV1OnText(name, body);
    // result — edit same message
    if (msg._interaction) {
      await msg._interaction.editReply({
        flags: IS_COMPONENTS_V2,
        files: [file],
        components: [{
          type: 17,
          accent_color: ACCENT,
          components: [
            { type: 10, content: "### Clean V1\nDone." },
            { type: 14, divider: true, spacing: 1 },
            { type: 13, file: { url: "attachment://" + file.name } }
          ]
        }]
      }).catch(async () => {
        await msg._interaction.editReply({ files: [file] }).catch(() => {});
      });
    } else {
      await replyV2(msg, {
        flags: IS_COMPONENTS_V2,
        files: [file],
        components: [{
          type: 17,
          accent_color: ACCENT,
          components: [
            { type: 10, content: "### Clean V1\nDone." },
            { type: 14, divider: true, spacing: 1 },
            { type: 13, file: { url: "attachment://" + file.name } }
          ]
        }]
      }).catch(async () => {
        await msg.channel.send({ files: [file] }).catch(() => {});
      });
    }
  } catch (e) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{
          type: 10,
          content: "### Input Error\nFailed: " + String(e.message || e).slice(0, 120)
        }]
      }]
    }).catch(() => {});
  }
}

async function handleFind(msg, query) {
  const gate = canMemberUseHere(msg);
  if (!gate.ok) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\n" + gate.reason }]
      }]
    }).catch(() => {});
    return;
  }
  query = String(query || "").trim();
  if (!query) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\nUsage: `/find query:`" }]
      }]
    }).catch(() => {});
    return;
  }
  const results = findFiles(query);
  if (!results.length) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "❌ no found." }]
      }]
    }).catch(() => {});
    return;
  }
  const perPage = 8;
  const totalPages = Math.ceil(results.length / perPage);
  const pageItems = results.slice(0, perPage);
  const listLines = pageItems.map(
    (f) => `> \`${finderDisplayName(f.filename)}\` — ID: \`${f.id}\``
  );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("prev_page")
      .setLabel("Back")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId("next_page")
      .setLabel("Next")
      .setStyle(ButtonStyle.Success)
      .setDisabled(totalPages <= 1)
  );
  const v2 = buildFinderV2Payload({
    listLines,
    pageLabel: `Pages 1/${totalPages}`,
    actionRow: row
  });
  const sent = await replyV2(msg, v2).catch(() => null);
  if (sent) {
    paginationMenus.set(String(msg.author?.id || msg.user?.id), {
      results,
      page: 1,
      totalPages,
      messageId: sent.id,
      authorId: String(msg.author?.id || msg.user?.id),
      createdAt: Date.now()
    });
  }
}

async function handleGet(msg, idRaw) {
  const gate = canMemberUseHere(msg);
  if (!gate.ok) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\n" + gate.reason }]
      }]
    }).catch(() => {});
    return;
  }
  const ids = String(idRaw || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length || ids.length > 1) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{
          type: 10,
          content:
            "### ID Error\n**Tips:**\n- Try to find available ID or maybe the ID you put is no longer available.\n- Put the ID that working."
        }]
      }]
    }).catch(() => {});
    return;
  }
  const file = getFile(ids[0]);
  if (!file) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{
          type: 10,
          content:
            "### ID Error\n**Tips:**\n- Try to find available ID or maybe the ID you put is no longer available.\n- Put the ID that working."
        }]
      }]
    }).catch(() => {});
    return;
  }
  const url = (await getFreshUrl(file)) || file.url;
  if (!url) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{
          type: 10,
          content:
            "### ID Error\n**Tips:**\n- Try to find available ID or maybe the ID you put is no longer available.\n- Put the ID that working."
        }]
      }]
    }).catch(() => {});
    return;
  }
  try {
    if (msg._interaction) {
      await msg._interaction.editReply({
        content: null,
        components: [],
        files: [{ attachment: url, name: file.filename || "file" }]
      });
    } else {
      await msg.channel.send({
        files: [{ attachment: url, name: file.filename || "file" }],
        reply: { messageReference: msg.id, failIfNotExists: false }
      });
    }
  } catch (e) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{
          type: 10,
          content:
            "### Input Error\nFailed to send file: " +
            String(e.message || e).slice(0, 100)
        }]
      }]
    }).catch(() => {});
  }
}

client.once("clientReady", async () => {
  console.log("==========================================");
  console.log("✅ FINDER BOT ONLINE:", client.user.tag);
  console.log("🏠 Guilds:", client.guilds.cache.size);
  console.log("📚 Public files:", library.files.length);
  console.log("👑 Owner:", OWNER_ID);
  console.log("==========================================");
  try {
    await registerCommands();
  } catch (e) {
    console.error("❌ register:", e.message);
  }
});
client.once("ready", async () => {
  if (!client.user) return;
  console.log("✅ ready:", client.user.tag);
  try {
    await registerCommands();
  } catch {}
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "setup") {
        if (!interaction.guild) {
          return interaction.reply({ content: "❌ guild only.", ephemeral: true });
        }
        if (
          !isBotOwner(interaction.user.id) &&
          !isGuildOwner(interaction.member, interaction.guild)
        ) {
          return interaction.reply({
            content: "❌ only the **server owner** can use `/setup`.",
            ephemeral: true
          });
        }
        const ch = interaction.options.getChannel("channel");
        if (!ch || ch.type !== ChannelType.GuildText) {
          return interaction.reply({
            content: "❌ pick a text channel.",
            ephemeral: true
          });
        }
        const cfg = loadGuildConfig(interaction.guildId);
        cfg.allowedChannelId = ch.id;
        saveGuildConfig(interaction.guildId, cfg);
        return interaction.reply({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content:
                "### Setup complete\nMembers can use `/find` & `/get` only in <#" +
                ch.id +
                ">.\nPublic library files: **" +
                library.files.length +
                "**\n-# Same public files for everyone."
            }]
          }]
        });
      }

      
      if (interaction.commandName === "clean") {
        await interaction.deferReply({ ephemeral: false }).catch(() => {});
        const fileAtt = interaction.options.getAttachment("file");
        const urlOpt = interaction.options.getString("url") || "";
        const msg = proxyMsg(interaction, "/clean");
        await handleClean(msg, urlOpt, fileAtt);
        return;
      }

      if (interaction.commandName === "find") {
        await interaction.deferReply({ ephemeral: false }).catch(() => {});
        const query = interaction.options.getString("query") || "";
        await handleFind(proxyMsg(interaction, "/find " + query), query);
        return;
      }

      if (interaction.commandName === "get") {
        await interaction.deferReply({ ephemeral: false }).catch(() => {});
        const id = interaction.options.getString("id") || "";
        await handleGet(proxyMsg(interaction, "/get " + id), id);
        return;
      }
    }

    if (interaction.isButton()) {
      const menu = paginationMenus.get(interaction.user.id);
      if (!menu || String(menu.authorId) !== String(interaction.user.id)) {
        return interaction
          .reply({
            content: "❌ not yours, do `/find` so you can have yours.",
            ephemeral: true
          })
          .catch(() => {});
      }
      if (interaction.customId !== "prev_page" && interaction.customId !== "next_page")
        return;
      if (interaction.customId === "next_page") {
        if (menu.page >= menu.totalPages)
          return interaction.deferUpdate().catch(() => {});
        menu.page++;
      } else {
        if (menu.page <= 1) return interaction.deferUpdate().catch(() => {});
        menu.page--;
      }
      const perPage = 8;
      const start = (menu.page - 1) * perPage;
      const pageItems = menu.results.slice(start, start + perPage);
      const listLines = pageItems.map(
        (f) => `> \`${finderDisplayName(f.filename)}\` — ID: \`${f.id}\``
      );
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("prev_page")
          .setLabel("Back")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(menu.page <= 1),
        new ButtonBuilder()
          .setCustomId("next_page")
          .setLabel("Next")
          .setStyle(ButtonStyle.Success)
          .setDisabled(menu.page >= menu.totalPages)
      );
      await interaction
        .update(
          buildFinderV2Payload({
            listLines,
            pageLabel: `Pages ${menu.page}/${menu.totalPages}`,
            actionRow: row
          })
        )
        .catch(() => {});
    }
  } catch (e) {
    console.error("❌ interaction:", e.message || e);
  }
});

client.on("messageCreate", async (msg) => {
  try {
    if (!msg || msg.author?.bot) return;

    // Live index into PUBLIC library
    if (msg.guild && msg.attachments?.size) {
      const n = indexMessageFiles(msg);
      if (n > 0) {
        console.log(
          `📚 +${n} public file(s) from ${msg.guild.name} #${msg.channel?.name || "?"}`
        );
      }
    }

    const txt = String(msg.content || "").trim();
    if (!txt.startsWith(".")) return;

    if (/^\.serverlist(?:\s|$)/i.test(txt)) {
      if (!isBotOwner(msg.author.id)) {
        return msg.reply({ content: "❌ owner only." }).catch(() => {});
      }
      const lines = [];
      for (const g of client.guilds.cache.values()) {
        const cfg = loadGuildConfig(g.id);
        lines.push(
          `> **${g.name}** \`${g.id}\` — channel: ${
            cfg.allowedChannelId ? `<#${cfg.allowedChannelId}>` : "not set"
          }`
        );
      }
      await msg.channel
        .send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: (
                "### Server List\n" +
                (lines.length ? lines.join("\n") : "No guilds.") +
                `\n\n-# Public files: **${library.files.length}**\n-# Total guilds: ${client.guilds.cache.size}`
              ).slice(0, 3900)
            }]
          }]
        })
        .catch(() => {});
      return;
    }

    if (/^\.leave(?:\s|$)/i.test(txt)) {
      if (!isBotOwner(msg.author.id)) {
        return msg.reply({ content: "❌ owner only." }).catch(() => {});
      }
      const id = txt.replace(/^\.leave\s*/i, "").trim();
      if (!id)
        return msg.reply({ content: "❌ usage: `.leave <guild id>`" }).catch(() => {});
      const g = client.guilds.cache.get(id);
      if (!g) return msg.reply({ content: "❌ guild not found." }).catch(() => {});
      const name = g.name;
      await g.leave();
      await msg.channel
        .send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: `### Left\nLeft **${name}** (\`${id}\`).`
            }]
          }]
        })
        .catch(() => {});
      return;
    }


    if (/^\.releak(?:\s|$)/i.test(txt)) {
      if (!msg.guild) {
        return msg.reply({ content: "❌ guild only." }).catch(() => {});
      }
      if (!msg.reference?.messageId) {
        return msg.channel.send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: "### Input Error\n**Tips:**\n- Reply to a message (or forward) that has a `.lua` / `.luau` / `.txt` file."
            }]
          }]
        }).catch(() => {});
      }

      let replied = null;
      try {
        replied = await msg.channel.messages.fetch(msg.reference.messageId);
      } catch {}
      if (!replied) {
        return msg.channel.send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{ type: 10, content: "### Input Error\nCould not fetch the replied message." }]
          }]
        }).catch(() => {});
      }

      const scriptExt = /\.(lua|luau|txt)$/i;
      const allAtt = [];
      for (const item of attachmentsOf(replied)) {
        allAtt.push(item.attachment);
      }
      // also raw attachments not filtered
      for (const a of replied.attachments?.values?.() || []) {
        if (!allAtt.some(x => x.id === a.id)) allAtt.push(a);
      }
      for (const s of replied.messageSnapshots?.values?.() || []) {
        for (const a of s.attachments?.values?.() || []) {
          if (!allAtt.some(x => (x.url || x.id) === (a.url || a.id))) allAtt.push(a);
        }
      }

      const scripts = allAtt.filter(a => scriptExt.test(String(a.name || a.filename || "")));
      const others = allAtt.filter(a => !scriptExt.test(String(a.name || a.filename || "")));

      if (!scripts.length) {
        return msg.channel.send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: "### Input Error\n**Tips:**\n- Reply / forward a message that has a `.lua`, `.luau`, or `.txt` file."
            }]
          }]
        }).catch(() => {});
      }

      try {
        const outFiles = [];
        for (const att of scripts) {
          let body = null;
          for (const u of [...new Set([att.url, att.proxyURL, att.proxy_url].filter(Boolean))]) {
            try {
              body = await downloadTextFromUrl(u);
              if (body && body.trim()) break;
            } catch {}
          }
          if (!body) continue;
          // Clean V1 only
          const cleaned = cleanLuaScript(body);
          const name = String(att.name || att.filename || "script.lua");
          outFiles.push(new AttachmentBuilder(Buffer.from(cleaned, "utf8"), { name }));
        }
        if (!outFiles.length) {
          return msg.channel.send({
            flags: IS_COMPONENTS_V2,
            components: [{
              type: 17,
              accent_color: ACCENT,
              components: [{ type: 10, content: "### Input Error\nCould not read the script file(s)." }]
            }]
          }).catch(() => {});
        }
        for (const att of others) {
          try {
            const u = att.url || att.proxyURL || att.proxy_url;
            if (!u) continue;
            const res = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0" }, redirect: "follow" });
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            const name = String(att.name || att.filename || "file");
            outFiles.push(new AttachmentBuilder(buf, { name }));
          } catch {}
        }

        const textContent = String(replied.content || "").trim();

        try {
          if (replied.deletable) await replied.delete();
          else await replied.delete().catch(() => {});
        } catch {}

        const payload = { files: outFiles };
        if (textContent) payload.content = textContent.slice(0, 2000);
        await msg.channel.send(payload);
        try { await msg.delete(); } catch {}
      } catch (e) {
        await msg.channel.send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: "### Input Error\nFailed: " + String(e.message || e).slice(0, 120)
            }]
          }]
        }).catch(() => {});
      }
      return;
    }


    // .scan — same style as main bot: current channel or mentioned channels
    if (/^\.scan(?:\s|$)/i.test(txt)) {
      if (!isBotOwner(msg.author.id) && !isGuildOwner(msg.member, msg.guild)) {
        return msg.reply({ content: "❌ server owner only." }).catch(() => {});
      }
      if (!msg.guild) {
        return msg.reply({ content: "❌ use this in a server." }).catch(() => {});
      }
      const chans = msg.mentions.channels.size
        ? [...msg.mentions.channels.values()]
        : [msg.channel];
      let totalNew = 0,
        totalSkipped = 0,
        totalMsgs = 0;
      for (const ch of chans) {
        if (!ch?.isTextBased?.()) {
          await msg.channel.send(`❌ <#${ch.id}> not text`).catch(() => {});
          continue;
        }
        if (runningScans.has(ch.id)) {
          await msg.channel
            .send(`⚠️ <#${ch.id}> already scanning`)
            .catch(() => {});
          continue;
        }
        try {
          await msg.channel.send(`⚡ Scanning <#${ch.id}>...`).catch(() => {});
          const r = await scanChannel(ch);
          totalNew += r.found;
          totalSkipped += r.skipped;
          totalMsgs += r.messages;
          await msg.channel
            .send(
              `✅ <#${ch.name}> — 💬 ${r.messages} msgs | 📄 ${r.found} new | 🚫 ${r.skipped} skipped | 📁 Total File: ${r.total}`
            )
            .catch(() => {});
        } catch (e) {
          await msg.channel
            .send(`❌ <#${ch.id}> failed: ${String(e.message || e).slice(0, 80)}`)
            .catch(() => {});
        }
      }
      if (chans.length > 1) {
        await msg.channel
          .send(
            `📊 **Scan Complete:** ${chans.length} channels | 💬 ${totalMsgs} msgs | 📄 ${totalNew} new | 🚫 ${totalSkipped} skipped | 📁 Library Total: ${library.files.length}`
          )
          .catch(() => {});
      }
      return;
    }
  } catch (e) {
    console.error("❌ messageCreate:", e.message || e);
  }
});

const app = express();
app.get("/", (_, res) => res.status(200).send("✅ FINDER BOT ONLINE"));
app.get("/health", (_, res) =>
  res.status(200).json({
    bot: client.user?.tag || null,
    guilds: client.guilds.cache.size,
    publicFiles: library.files.length
  })
);
app.listen(PORT, "0.0.0.0", () => console.log("🌐 Port", PORT));

client.login(TOKEN).catch((e) => {
  console.error("❌ login:", e);
  process.exit(1);
});
