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
  MessageFlags
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const OWNER_ID = process.env.OWNER_ID || "1302080645987569694";
// Main server library — every scan from any server writes HERE only
const GLOBAL_GUILD_ID = process.env.GLOBAL_GUILD_ID || "1574395604157595659";
const PORT = Number(process.env.PORT) || 10000;
const IS_COMPONENTS_V2 =
  MessageFlags && MessageFlags.IsComponentsV2 != null
    ? MessageFlags.IsComponentsV2
    : 32768;
const ACCENT = 0x2b2d31;
const ALLOWED_EXTS = new Set(["txt", "lua", "luau", "zip"]);

if (!TOKEN || !CLIENT_ID) {
  console.error("❌ Missing DISCORD_TOKEN or CLIENT_ID.");
  process.exit(1);
}

const DATA_DIR = fs.existsSync("/data") ? "/data" : __dirname;
const GUILDS_DIR = path.join(DATA_DIR, "guilds");
if (!fs.existsSync(GUILDS_DIR)) fs.mkdirSync(GUILDS_DIR, { recursive: true });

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

function guildDir(guildId) {
  const d = path.join(GUILDS_DIR, String(guildId));
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  return d;
}
function loadGuildConfig(guildId) {
  return readJSON(path.join(guildDir(guildId), "config.json"), {
    allowedChannelId: null
  });
}
function saveGuildConfig(guildId, cfg) {
  writeJSON(path.join(guildDir(guildId), "config.json"), cfg);
}

// Single global library (main server id) — all files from every server land here
function globalLibPath() {
  return path.join(guildDir(GLOBAL_GUILD_ID), "file-library.json");
}
function loadGlobalLibrary() {
  const lib = readJSON(globalLibPath(), { files: [] });
  if (!Array.isArray(lib.files)) lib.files = [];
  return lib;
}
function saveGlobalLibrary(lib) {
  writeJSON(globalLibPath(), lib);
}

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
function isAllowedExt(name) {
  const n = String(name || "");
  const i = n.lastIndexOf(".");
  if (i < 0) return false;
  return ALLOWED_EXTS.has(n.slice(i + 1).toLowerCase());
}
function makeId(existingIds) {
  let id;
  do {
    id = crypto.randomBytes(2).toString("hex");
  } while (existingIds && existingIds.has(id));
  return id;
}
function finderDisplayName(filename) {
  return String(filename || "file").replace(/\.(txt|lua|luau|zip)$/i, "");
}
function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findFiles(query) {
  const q = normalize(query);
  if (!q) return [];
  const tokens = q.split(" ").filter(Boolean);
  const files = loadGlobalLibrary().files || [];
  return files.filter((f) => {
    if (!isAllowedExt(f.filename || f.name)) return false;
    if (Number(f.size || 0) === 36) return false;
    const name = normalize(f.filename || f.name || "");
    if (!name) return false;
    if (tokens.length) {
      return tokens.every(
        (tok) =>
          (" " + name + " ").includes(" " + tok + " ") || name.includes(tok)
      );
    }
    return name.includes(q);
  });
}

function getFileById(id) {
  const want = String(id || "").trim();
  if (!want) return null;
  const f =
    (loadGlobalLibrary().files || []).find((x) => String(x.id) === want) ||
    null;
  if (!f) return null;
  if (Number(f.size || 0) === 36) return null;
  if (!isAllowedExt(f.filename || f.name)) return null;
  return f;
}

/** Always writes into the MAIN (global) library — never into other servers' libs */
function indexMessageFiles(msg, sourceGuildId) {
  const atts = collectAttachments(msg);
  if (!atts.length) return 0;

  const lib = loadGlobalLibrary();
  const existingIds = new Set(lib.files.map((f) => f.id));
  let n = 0;

  for (const a of atts) {
    const name = a.name || a.filename || "";
    if (!isAllowedExt(name)) continue;
    const url = a.url || a.proxyURL || a.proxy_url;
    if (!url) continue;
    const size = Number(a.size || 0);
    if (size === 36) continue;

    const exists = lib.files.some(
      (f) =>
        f.url === url ||
        (String(f.messageId) === String(msg.id) && f.filename === name) ||
        (f.filename === name &&
          f.size === size &&
          String(f.channelId) === String(msg.channelId || msg.channel?.id))
    );
    if (exists) continue;

    const id = makeId(existingIds);
    existingIds.add(id);
    lib.files.push({
      id,
      filename: name,
      url,
      proxyURL: a.proxyURL || a.proxy_url || url,
      size,
      channelId: String(msg.channelId || msg.channel?.id || ""),
      messageId: String(msg.id || ""),
      attachmentId: a.id ? String(a.id) : null,
      sourceGuildId: String(sourceGuildId || msg.guildId || msg.guild?.id || ""),
      guildId: String(GLOBAL_GUILD_ID),
      addedAt: Date.now()
    });
    n++;
  }
  if (n) saveGlobalLibrary(lib);
  return n;
}

function collectAttachments(msg) {
  if (!msg) return [];
  try {
    if (msg.attachments && typeof msg.attachments.values === "function") {
      return [...msg.attachments.values()];
    }
  } catch {}
  try {
    if (Array.isArray(msg.attachments)) return msg.attachments;
  } catch {}
  try {
    if (msg.attachments?.size) {
      const out = [];
      msg.attachments.forEach((a) => out.push(a));
      return out;
    }
  } catch {}
  return [];
}

async function getFreshUrl(file) {
  if (!file) return null;
  try {
    if (file.channelId && file.messageId) {
      const ch = await client.channels.fetch(file.channelId).catch(() => null);
      if (ch?.messages) {
        const orig = await ch.messages.fetch(file.messageId).catch(() => null);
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
            const lib = loadGlobalLibrary();
            const hit = lib.files.find((x) => x.id === file.id);
            if (hit) {
              hit.url = file.url;
              hit.size = file.size;
              saveGlobalLibrary(lib);
            }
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

/** One message only — edit deferred/loading reply, never delete it */
async function replyV2(message, payload) {
  const base = {
    ...payload,
    allowedMentions: { repliedUser: false, parse: [] }
  };
  try {
    if (message?._interaction) {
      const inter = message._interaction;
      if (inter.deferred || inter.replied) {
        return await inter.editReply(base);
      }
      return await inter.reply({ ...base, ephemeral: false });
    }
    // prefix: reply without wiping user command
    if (message?.channel?.send) {
      return await message.channel.send({
        ...base,
        reply: message.id
          ? { messageReference: message.id, failIfNotExists: false }
          : undefined
      });
    }
  } catch (e1) {
    try {
      if (message?._interaction) {
        return await message._interaction.editReply(base);
      }
      return await message.channel.send(base);
    } catch (e2) {
      console.warn("⚠️ replyV2:", e2.message?.slice?.(0, 120));
      throw e2;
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
  console.log("✅ Commands registered: find, get, setup");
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
  const file = getFileById(ids[0]);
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
  // File only — no "Here you go!", edit same slash reply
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

/** Scan every text channel in a guild; files always go to GLOBAL library */
async function scanGuildChannels(guild, onProgress) {
  let scanned = 0;
  let added = 0;
  let skipped = 0;
  let channelsDone = 0;
  const channels = guild.channels.cache.filter(
    (c) =>
      c.type === ChannelType.GuildText ||
      c.type === ChannelType.GuildAnnouncement
  );

  for (const ch of channels.values()) {
    channelsDone++;
    if (typeof onProgress === "function") {
      try {
        await onProgress({ channelsDone, totalChannels: channels.size, scanned, added, skipped, channelName: ch.name });
      } catch {}
    }
    let lastId = undefined;
    try {
      for (let page = 0; page < 30; page++) {
        const batch = await ch.messages.fetch({
          limit: 100,
          ...(lastId ? { before: lastId } : {})
        });
        if (!batch.size) break;
        for (const m of batch.values()) {
          scanned++;
          const atts = collectAttachments(m);
          if (!atts.length) continue;
          for (const a of atts) {
            if (!isAllowedExt(a.name || a.filename || "")) skipped++;
          }
          added += indexMessageFiles(m, guild.id);
          lastId = m.id;
        }
        if (batch.size < 100) break;
      }
    } catch (e) {
      console.warn(`⚠️ scan #${ch.name}:`, e.message?.slice?.(0, 80) || e);
    }
  }
  return { scanned, added, skipped, channelsDone, totalChannels: channels.size };
}

client.once("clientReady", async () => {
  console.log("==========================================");
  console.log("✅ FINDER BOT ONLINE:", client.user.tag);
  console.log("🏠 Guilds:", client.guilds.cache.size);
  console.log("🌍 Global library guild:", GLOBAL_GUILD_ID);
  console.log("📚 Global files:", loadGlobalLibrary().files.length);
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
        const globalCount = loadGlobalLibrary().files.length;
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
                ">.\nGlobal library files: **" +
                globalCount +
                "**\n-# Scanned files from any server go to the main library."
            }]
          }]
        });
      }

      if (interaction.commandName === "find") {
        // One message: defer → edit (never delete)
        await interaction.deferReply({ ephemeral: false }).catch(() => {});
        const query = interaction.options.getString("query") || "";
        const msg = proxyMsg(interaction, "/find " + query);
        await handleFind(msg, query);
        return;
      }

      if (interaction.commandName === "get") {
        await interaction.deferReply({ ephemeral: false }).catch(() => {});
        const id = interaction.options.getString("id") || "";
        const msg = proxyMsg(interaction, "/get " + id);
        await handleGet(msg, id);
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
      const v2 = buildFinderV2Payload({
        listLines,
        pageLabel: `Pages ${menu.page}/${menu.totalPages}`,
        actionRow: row
      });
      // update = edit same message (does not remove)
      await interaction.update(v2).catch(() => {});
    }
  } catch (e) {
    console.error("❌ interaction:", e.message || e);
  }
});

client.on("messageCreate", async (msg) => {
  try {
    if (!msg || msg.author?.bot) return;

    // Live index: any allowed file posted anywhere bot can see → GLOBAL library
    if (msg.guild && collectAttachments(msg).length) {
      const n = indexMessageFiles(msg, msg.guild.id);
      if (n > 0) {
        console.log(
          `📚 +${n} → global lib from ${msg.guild.name} #${msg.channel?.name || "?"}`
        );
      }
    }

    const txt = String(msg.content || "").trim();
    if (!txt.startsWith(".")) return;

    if (/^\.serverlist(?:\s|$)/i.test(txt)) {
      if (!isBotOwner(msg.author.id)) {
        return msg.reply({ content: "❌ owner only." }).catch(() => {});
      }
      const globalCount = loadGlobalLibrary().files.length;
      const lines = [];
      for (const g of client.guilds.cache.values()) {
        const cfg = loadGuildConfig(g.id);
        const tag =
          String(g.id) === String(GLOBAL_GUILD_ID) ? " 🌍 MAIN/GLOBAL" : "";
        lines.push(
          `> **${g.name}** \`${g.id}\`${tag} — channel: ${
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
                `\n\n-# Global library files: **${globalCount}**\n-# Total guilds: ${client.guilds.cache.size}`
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

    // .scan — whole SERVER (all text channels), files → GLOBAL library only
    if (/^\.scan(?:\s|$)/i.test(txt)) {
      if (!msg.guild)
        return msg.reply({ content: "❌ guild only." }).catch(() => {});
      if (!isBotOwner(msg.author.id) && !isGuildOwner(msg.member, msg.guild)) {
        return msg.reply({ content: "❌ server owner only." }).catch(() => {});
      }

      // status message — edit in place, do not delete
      let statusMsg = await msg.channel
        .send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content:
                "### Scanning server...\n⏳ All channels · only `.txt` `.lua` `.luau` `.zip`\nFiles save to **main global** library."
            }]
          }]
        })
        .catch(() => null);

      let lastEdit = 0;
      const result = await scanGuildChannels(msg.guild, async (p) => {
        const now = Date.now();
        if (now - lastEdit < 2500) return;
        lastEdit = now;
        if (!statusMsg?.edit) return;
        await statusMsg
          .edit({
            flags: IS_COMPONENTS_V2,
            components: [{
              type: 17,
              accent_color: ACCENT,
              components: [{
                type: 10,
                content:
                  `### Scanning server...\nChannel **${p.channelsDone}/${p.totalChannels}** \`#${p.channelName}\`\nMessages: **${p.scanned}** · Added: **${p.added}**`
              }]
            }]
          })
          .catch(() => {});
      });

      const libCount = loadGlobalLibrary().files.length;
      const donePayload = {
        flags: IS_COMPONENTS_V2,
        components: [{
          type: 17,
          accent_color: ACCENT,
          components: [{
            type: 10,
            content:
              `### Scan complete\nChannels: **${result.channelsDone}/${result.totalChannels}**\nMessages checked: **${result.scanned}**\nNew files added: **${result.added}**\nSkipped (wrong ext): **${result.skipped}**\nGlobal library size: **${libCount}**\n-# All files stored on main server library only.`
          }]
        }]
      };
      if (statusMsg?.edit) await statusMsg.edit(donePayload).catch(() => msg.channel.send(donePayload));
      else await msg.channel.send(donePayload).catch(() => {});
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
    globalGuild: GLOBAL_GUILD_ID,
    globalFiles: loadGlobalLibrary().files.length
  })
);
app.listen(PORT, "0.0.0.0", () => console.log("🌐 Port", PORT));

client.login(TOKEN).catch((e) => {
  console.error("❌ login:", e);
  process.exit(1);
});
