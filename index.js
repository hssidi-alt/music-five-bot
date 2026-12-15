require('dotenv').config();
const { Client, GatewayIntentBits, ActivityType, EmbedBuilder } = require('discord.js');
const { Connectors } = require('shoukaku');
const { Kazagumo, Plugins } = require('kazagumo');
const Spotify = require('kazagumo-spotify');

const BOTS_CONFIG = [
    { token: process.env.TOKEN_1, voiceChannelId: process.env.VOICE_CHANNEL_1 },
    { token: process.env.TOKEN_2, voiceChannelId: process.env.VOICE_CHANNEL_2 },
    { token: process.env.TOKEN_3, voiceChannelId: process.env.VOICE_CHANNEL_3 },
    { token: process.env.TOKEN_4, voiceChannelId: process.env.VOICE_CHANNEL_4 },
    { token: process.env.TOKEN_5, voiceChannelId: process.env.VOICE_CHANNEL_5 }
].filter(bot => Boolean(bot.token));

const ALLOWED_GUILD = process.env.GUILD_ID;

// قائمة نودات Lavalink v4 مجانية متعددة (لو فصل واحد يشبك على اللي بعده تلقائياً)
const BASE_NODES = [
    {
        name: 'AjieDev-V4',
        url: 'lava-v4.ajieblogs.eu.org:443',
        auth: 'https://dsc.gg/ajidevserver',
        secure: true
    },
    {
        name: 'Serenetia-V4',
        url: 'lavalinkv4.serenetia.com:443',
        auth: 'https://seretia.link/discord',
        secure: true
    },
    {
        name: 'Jirayu-V4',
        url: 'lavalink.jirayu.net:13592',
        auth: 'youshallnotpass',
        secure: false
    },
    {
        name: 'Lavalink-SSL',
        url: 'lava-all.ajieblogs.eu.org:443',
        auth: 'https://dsc.gg/ajidevserver',
        secure: true
    }
];

// إذا أضفت نود خاص في Variables يضيفه أول القائمة
if (process.env.LAVALINK_URL && process.env.LAVALINK_AUTH) {
    const exists = BASE_NODES.some(n => n.url === process.env.LAVALINK_URL);
    if (!exists) {
        BASE_NODES.unshift({
            name: process.env.LAVALINK_NAME || 'CustomNode',
            url: process.env.LAVALINK_URL,
            auth: process.env.LAVALINK_AUTH,
            secure: process.env.LAVALINK_SECURE === 'true'
        });
    }
}

// تدوير ترتيب النودات لكل بوت عشان ما يتجمعون الـ 5 على نود واحد بنفس اللحظة
function getRotatedNodes(index) {
    const shift = index % BASE_NODES.length;
    return [...BASE_NODES.slice(shift), ...BASE_NODES.slice(0, shift)];
}

async function joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber, textChannelId = null) {
    if (!voiceChannelId || !ALLOWED_GUILD) return null;

    const guild = client.guilds.cache.get(ALLOWED_GUILD);
    if (!guild) return null;

    const channel = guild.channels.cache.get(voiceChannelId);
    if (!channel || !channel.isVoiceBased()) {
        console.error(`❌ [Bot #${botNumber}] الروم الصوتي غير موجود أو ليس صوتياً: ${voiceChannelId}`);
        return null;
    }

    let player = kazagumo.players.get(guild.id);
    if (!player) {
        player = await kazagumo.createPlayer({
            guildId: guild.id,
            textId: textChannelId || channel.id,
            voiceId: channel.id,
            volume: 100,
            deaf: true
        });
    } else if (player.voiceId !== channel.id) {
        await player.setVoiceChannel(channel.id);
    }

    return player;
}

function startBot(botConfig, index) {
    const botNumber = index + 1;
    const { token, voiceChannelId } = botConfig;

    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildVoiceStates,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.MessageContent
        ]
    });

    const plugins = [
        new Plugins.PlayerMoved(client)
    ];

    if (process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
        plugins.push(new Spotify({
            clientId: process.env.SPOTIFY_CLIENT_ID,
            clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
            playlistPageLimit: 1,
            albumPageLimit: 1,
            searchLimit: 10,
            searchMarket: 'SA'
        }));
    }

    const kazagumo = new Kazagumo({
        defaultSearchEngine: 'youtube',
        plugins: plugins,
        send: (guildId, payload) => {
            const guild = client.guilds.cache.get(guildId);
            if (guild) guild.shard.send(payload);
        }
    }, new Connectors.DiscordJS(client), getRotatedNodes(index), {
        moveOnDisconnect: true,
        resumable: false,
        reconnectTries: 10,
        reconnectInterval: 15000,
        restTimeout: 15000
    });

    kazagumo.shoukaku.on('ready', async (name) => {
        console.log(`✅ [Bot #${botNumber}] متصل بسيرفر الصوت "${name}"!`);
        try {
            await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber);
            console.log(`🔊 [Bot #${botNumber}] دخل رومه الثابت: ${voiceChannelId}`);
        } catch (err) {
            console.error(`❌ [Bot #${botNumber}] تعذر دخول الروم الثابت:`, err.message);
        }
    });

    kazagumo.shoukaku.on('error', (name, error) => {
        console.error(`⚠️ [Bot #${botNumber}] تنبيه من "${name}":`, error.message || error);
    });

    kazagumo.on('playerStart', (player, track) => {
        const channel = client.channels.cache.get(player.textId);
        if (channel && channel.isTextBased()) {
            const embed = new EmbedBuilder()
                .setColor('#2b2d31')
                .setDescription(`🎵 **بدأ التشغيل:** [${track.title}](${track.uri})\n👤 **بواسطة:** ${track.requester}`);
            channel.send({ embeds: [embed] }).catch(() => {});
        }
    });

    kazagumo.on('playerEmpty', async (player) => {
        const channel = client.channels.cache.get(player.textId);
        if (channel && channel.isTextBased()) {
            channel.send('✅ **انتهت قائمة التشغيل.**').catch(() => {});
        }
        try {
            await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber, player.textId);
        } catch (_) {}
    });

    client.on('voiceStateUpdate', async (oldState, newState) => {
        if (!voiceChannelId || newState.member?.id !== client.user?.id) return;
        if (newState.channelId !== voiceChannelId) {
            setTimeout(async () => {
                try {
                    await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber);
                } catch (_) {}
            }, 4000);
        }
    });

    client.once('ready', async () => {
        console.log(`🤖 [Bot #${botNumber}] تم تسجيل الدخول: ${client.user.tag}`);

        client.user.setPresence({
            activities: [{
                name: 'by : سكونا العتيبي - بلاك',
                type: ActivityType.Playing
            }],
            status: 'online'
        });

        client.guilds.cache.forEach(guild => {
            if (ALLOWED_GUILD && guild.id !== ALLOWED_GUILD) {
                guild.leave().catch(() => {});
            }
        });

        try {
            await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber);
        } catch (_) {}
    });

    client.on('guildCreate', (guild) => {
        if (ALLOWED_GUILD && guild.id !== ALLOWED_GUILD) {
            guild.leave().catch(() => {});
        }
    });

    client.on('messageCreate', async (message) => {
        if (message.author.bot || !message.guild) return;
        if (ALLOWED_GUILD && message.guild.id !== ALLOWED_GUILD) return;

        const args = message.content.trim().split(/ +/);
        const command = args.shift();

        if (!['ش', 'س', 'ت', 'ك'].includes(command)) return;

        // كل بوت يرد فقط إذا كان العضو داخل الروم الصوتي المخصص لهذا البوت
        if (!voiceChannelId || message.member.voice.channelId !== voiceChannelId) {
            return;
        }

        const existingPlayer = kazagumo.players.get(message.guild.id);

        if (command === 'ش') {
            const query = args.join(' ');
            if (!query) {
                return message.reply('⚠️ **اكتب اسم الأغنية أو حط رابط (يوتيوب / ساوند كلاود / سبوتيفاي)!**\nمثال: `ش شيلة`');
            }

            try {
                const player = await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber, message.channel.id);
                if (!player) {
                    return message.reply('❌ **تعذر الاتصال بالروم الصوتي المحدد لهذا البوت.**');
                }
                player.textId = message.channel.id;

                const result = await kazagumo.search(query, { requester: message.author });
                if (!result.tracks.length) {
                    return message.reply('❌ **ما لقيت أي نتيجة لطلبك!**');
                }

                if (result.type === 'PLAYLIST') {
                    for (let track of result.tracks) player.queue.add(track);
                    message.reply(`🎶 **تمت إضافة قائمة التشغيل:** \`${result.playlistName}\` (${result.tracks.length} مقطع)`);
                } else {
                    player.queue.add(result.tracks[0]);
                    if (player.playing || player.paused) {
                        message.reply(`➕ **تمت الإضافة للطابور:** \`${result.tracks[0].title}\``);
                    }
                }

                if (!player.playing && !player.paused) player.play();

            } catch (err) {
                console.error(err);
                message.reply('❌ **حدث خطأ أثناء محاولة التشغيل.**');
            }
        }

        if (command === 'س') {
            if (!existingPlayer || !existingPlayer.queue.current) return;
            existingPlayer.skip();
            message.reply('⏭️ **تم تخطي الأغنية.**');
        }

        if (command === 'ت') {
            if (!existingPlayer || !existingPlayer.queue.current) return;
            if (existingPlayer.paused) {
                return message.reply('⏸️ **الأغنية متوقفة أصلاً!**');
            }
            existingPlayer.pause(true);
            message.reply('⏸️ **تم إيقاف الأغنية مؤقتاً.**');
        }

        if (command === 'ك') {
            if (!existingPlayer || !existingPlayer.queue.current) return;
            if (!existingPlayer.paused) {
                return message.reply('▶️ **الأغنية شغالة أصلاً!**');
            }
            existingPlayer.pause(false);
            message.reply('▶️ **تم استكمال الأغنية.**');
        }
    });

    client.login(token).catch(err => {
        console.error(`❌ فشل تسجيل دخول البوت #${botNumber}:`, err.message);
    });
}

// تشغيل البوتات بفاصل 5 ثواني بين كل بوت لتخفيف الضغط
BOTS_CONFIG.forEach((botConfig, index) => {
    setTimeout(() => {
        startBot(botConfig, index);
    }, index * 5000);
});