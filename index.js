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
const crypto = require("crypto");
const express = require("express");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const OWNER_ID = process.env.OWNER_ID || "1302080645987569694";
// Main server = global library (shared with every guild)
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
function loadGuildLibrary(guildId) {
  const lib = readJSON(path.join(guildDir(guildId), "file-library.json"), {
    files: []
  });
  if (!Array.isArray(lib.files)) lib.files = [];
  return lib;
}
function saveGuildLibrary(guildId, lib) {
  writeJSON(path.join(guildDir(guildId), "file-library.json"), lib);
}

function isBotOwner(userId) {
  return String(userId) === String(OWNER_ID);
}
function isGuildOwner(member, guild) {
  return guild && member && String(guild.ownerId) === String(member.id || member.user?.id);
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

/** Local guild files + global (main server) files */
function allSearchableFiles(guildId) {
  const local = loadGuildLibrary(guildId).files || [];
  const taggedLocal = local.map((f) => ({ ...f, _scope: "local" }));
  if (String(guildId) === String(GLOBAL_GUILD_ID)) return taggedLocal;
  const globalLib = loadGuildLibrary(GLOBAL_GUILD_ID).files || [];
  const taggedGlobal = globalLib.map((f) => ({ ...f, _scope: "global" }));
  // prefer local id collisions
  const seen = new Set(taggedLocal.map((f) => f.id));
  const merged = [...taggedLocal];
  for (const f of taggedGlobal) {
    if (!seen.has(f.id)) merged.push(f);
  }
  return merged;
}

function findFilesInGuild(guildId, query) {
  const q = normalize(query);
  if (!q) return [];
  const tokens = q.split(" ").filter(Boolean);
  const files = allSearchableFiles(guildId);
  return files.filter((f) => {
    if (!isAllowedExt(f.filename || f.name)) return false;
    if (Number(f.size || 0) === 36) return false;
    const name = normalize(f.filename || f.name || "");
    if (!name) return false;
    if (tokens.length) {
      return tokens.every((tok) => (" " + name + " ").includes(" " + tok + " ") || name.includes(tok));
    }
    return name.includes(q);
  });
}

function getFileById(guildId, id) {
  const want = String(id || "").trim();
  if (!want) return null;
  const files = allSearchableFiles(guildId);
  const f = files.find((x) => String(x.id) === want) || null;
  if (!f) return null;
  if (Number(f.size || 0) === 36) return null;
  if (!isAllowedExt(f.filename || f.name)) return null;
  return f;
}

function indexMessageFiles(guildId, msg) {
  if (!msg?.attachments?.size && !msg?.attachments?.length) return 0;
  const lib = loadGuildLibrary(guildId);
  const existingIds = new Set((lib.files || []).map((f) => f.id));
  let n = 0;
  const list =
    typeof msg.attachments.values === "function"
      ? [...msg.attachments.values()]
      : Array.isArray(msg.attachments)
        ? msg.attachments
        : [...(msg.attachments || [])];

  for (const a of list) {
    const name = a.name || a.filename || "";
    if (!isAllowedExt(name)) continue;
    const url = a.url || a.proxyURL || a.proxy_url;
    if (!url) continue;
    const size = Number(a.size || 0);
    if (size === 36) continue;
    const exists = lib.files.some(
      (f) =>
        f.url === url ||
        (f.messageId === msg.id && f.filename === name) ||
        (f.filename === name && f.size === size && f.channelId === msg.channelId)
    );
    if (exists) continue;
    lib.files.push({
      id: makeId(existingIds),
      filename: name,
      url,
      proxyURL: a.proxyURL || a.proxy_url || url,
      size,
      channelId: String(msg.channelId || msg.channel?.id || ""),
      messageId: String(msg.id || ""),
      attachmentId: a.id ? String(a.id) : null,
      guildId: String(guildId),
      addedAt: Date.now()
    });
    existingIds.add(lib.files[lib.files.length - 1].id);
    n++;
  }
  if (n) saveGuildLibrary(guildId, lib);
  return n;
}

async function getFreshUrl(file) {
  if (!file) return null;
  try {
    if (file.channelId && file.messageId) {
      const ch = await client.channels.fetch(file.channelId).catch(() => null);
      if (ch && ch.messages) {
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
            // persist into the library it belongs to
            const gid = file.guildId || GLOBAL_GUILD_ID;
            const lib = loadGuildLibrary(gid);
            const hit = lib.files.find((x) => x.id === file.id);
            if (hit) {
              hit.url = file.url;
              hit.size = file.size;
              saveGuildLibrary(gid, lib);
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

async function replyV2(message, payload) {
  const base = {
    ...payload,
    allowedMentions: { repliedUser: false, parse: [] },
    reply: message?.id
      ? { messageReference: message.id, failIfNotExists: false }
      : undefined
  };
  try {
    if (message?._interaction) {
      const inter = message._interaction;
      if (inter.deferred || inter.replied) return await inter.editReply(base);
      return await inter.reply({ ...base, ephemeral: false });
    }
    return await message.channel.send(base);
  } catch {
    const { reply, ...rest } = base;
    return await message.channel.send(rest);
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
      reason: "❌ this server is not set up. Ask the server owner to run `/setup`."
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
  const guildId = msg.guildId || msg.guild?.id;
  if (!guildId) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\nGuild only." }]
      }]
    }).catch(() => {});
    return;
  }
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
  const results = findFilesInGuild(guildId, query);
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
      guildId,
      createdAt: Date.now()
    });
  }
}

async function handleGet(msg, idRaw) {
  const guildId = msg.guildId || msg.guild?.id;
  if (!guildId) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### Input Error\nGuild only." }]
      }]
    }).catch(() => {});
    return;
  }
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
  if (!ids.length) {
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
  // free bot: 1 id only
  if (ids.length > 1) {
    await replyV2(msg, {
      flags: IS_COMPONENTS_V2,
      components: [{
        type: 17,
        accent_color: ACCENT,
        components: [{ type: 10, content: "### ID Error\nOnly **1** ID at a time." }]
      }]
    }).catch(() => {});
    return;
  }
  const file = getFileById(guildId, ids[0]);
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
  // Just the file — no "Here you go!"
  try {
    if (msg._interaction) {
      await msg._interaction.editReply({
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
          content: "### Input Error\nFailed to send file: " + String(e.message || e).slice(0, 100)
        }]
      }]
    }).catch(() => {});
  }
}

client.once("clientReady", async () => {
  console.log("==========================================");
  console.log("✅ FINDER BOT ONLINE:", client.user.tag);
  console.log("🏠 Guilds:", client.guilds.cache.size);
  console.log("🌍 Global guild:", GLOBAL_GUILD_ID);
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
          return interaction.reply({ content: "❌ pick a text channel.", ephemeral: true });
        }
        const cfg = loadGuildConfig(interaction.guildId);
        cfg.allowedChannelId = ch.id;
        saveGuildConfig(interaction.guildId, cfg);
        const lib = loadGuildLibrary(interaction.guildId);
        const globalCount = loadGuildLibrary(GLOBAL_GUILD_ID).files?.length || 0;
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
                ">.\nThis server files: **" +
                (lib.files?.length || 0) +
                "**\nGlobal files: **" +
                globalCount +
                "**"
            }]
          }]
        });
      }

      if (interaction.commandName === "find") {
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
      if (interaction.customId !== "prev_page" && interaction.customId !== "next_page") return;

      if (interaction.customId === "next_page") {
        if (menu.page >= menu.totalPages) return interaction.deferUpdate().catch(() => {});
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
      await interaction.update(v2).catch(() => {});
    }
  } catch (e) {
    console.error("❌ interaction:", e.message || e);
  }
});

client.on("messageCreate", async (msg) => {
  try {
    if (!msg || msg.author?.bot) return;

    // Auto-index allowed files in the set channel
    if (msg.guild && msg.attachments?.size) {
      const cfg = loadGuildConfig(msg.guild.id);
      if (cfg.allowedChannelId && String(msg.channelId) === String(cfg.allowedChannelId)) {
        const n = indexMessageFiles(msg.guild.id, msg);
        if (n > 0) {
          console.log(`📚 +${n} file(s) [.txt/.lua/.luau/.zip] in ${msg.guild.name}`);
        }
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
        const lib = loadGuildLibrary(g.id);
        const cfg = loadGuildConfig(g.id);
        const tag = String(g.id) === String(GLOBAL_GUILD_ID) ? " 🌍 GLOBAL" : "";
        lines.push(
          `> **${g.name}** \`${g.id}\`${tag} — files: **${lib.files?.length || 0}** — channel: ${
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
              content:
                "### Server List\n" +
                (lines.length ? lines.join("\n") : "No guilds.") +
                `\n\n-# Total guilds: ${client.guilds.cache.size}`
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
      if (!id) return msg.reply({ content: "❌ usage: `.leave <guild id>`" }).catch(() => {});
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
            components: [{ type: 10, content: `### Left\nLeft **${name}** (\`${id}\`).` }]
          }]
        })
        .catch(() => {});
      return;
    }

    if (/^\.scan(?:\s|$)/i.test(txt)) {
      if (!msg.guild) return msg.reply({ content: "❌ guild only." }).catch(() => {});
      if (!isBotOwner(msg.author.id) && !isGuildOwner(msg.member, msg.guild)) {
        return msg.reply({ content: "❌ server owner only." }).catch(() => {});
      }
      const status = await msg.channel
        .send({
          flags: IS_COMPONENTS_V2,
          components: [{
            type: 17,
            accent_color: ACCENT,
            components: [{
              type: 10,
              content: "### Scanning...\n⏳ Only `.txt` `.lua` `.luau` `.zip` files..."
            }]
          }]
        })
        .catch(() => null);

      let scanned = 0;
      let added = 0;
      let skipped = 0;
      let lastId = undefined;
      try {
        for (let i = 0; i < 50; i++) {
          const batch = await msg.channel.messages.fetch({
            limit: 100,
            ...(lastId ? { before: lastId } : {})
          });
          if (!batch.size) break;
          for (const m of batch.values()) {
            scanned++;
            if (!m.attachments?.size) continue;
            for (const a of m.attachments.values()) {
              const name = a.name || a.filename || "";
              if (!isAllowedExt(name)) {
                skipped++;
                continue;
              }
            }
            added += indexMessageFiles(msg.guild.id, m);
            lastId = m.id;
          }
          if (batch.size < 100) break;
        }
      } catch (e) {
        console.error("scan:", e.message);
      }
      const lib = loadGuildLibrary(msg.guild.id);
      const isGlobal = String(msg.guild.id) === String(GLOBAL_GUILD_ID);
      const done = {
        flags: IS_COMPONENTS_V2,
        components: [{
          type: 17,
          accent_color: ACCENT,
          components: [{
            type: 10,
            content:
              `### Scan complete\nMessages checked: **${scanned}**\nNew files added: **${added}**\nSkipped (not .txt/.lua/.luau/.zip): **${skipped}**\nLibrary size: **${lib.files?.length || 0}**` +
              (isGlobal ? "\n-# This is the **GLOBAL** library (shared to all servers)." : "\n-# This server only (+ global files in /find).")
          }]
        }]
      };
      if (status?.edit) await status.edit(done).catch(() => msg.channel.send(done));
      else await msg.channel.send(done).catch(() => {});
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
    globalGuild: GLOBAL_GUILD_ID
  })
);
app.listen(PORT, "0.0.0.0", () => console.log("🌐 Port", PORT));

client.login(TOKEN).catch((e) => {
  console.error("❌ login:", e);
  process.exit(1);
});
