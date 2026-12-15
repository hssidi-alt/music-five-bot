require('dotenv').config();
const { Client, GatewayIntentBits, ActivityType, EmbedBuilder } = require('discord.js');
const { Connectors } = require('shoukaku');
const { Kazagumo, Plugins } = require('kazagumo');
const Spotify = require('kazagumo-spotify');

const TOKENS = [
    process.env.TOKEN_1,
    process.env.TOKEN_2,
    process.env.TOKEN_3,
    process.env.TOKEN_4,
    process.env.TOKEN_5
].filter(Boolean);

const ALLOWED_GUILD = process.env.GUILD_ID;

const Nodes = [{
    name: process.env.LAVALINK_NAME || 'SerenetiaV4',
    url: process.env.LAVALINK_URL,
    auth: process.env.LAVALINK_AUTH,
    secure: process.env.LAVALINK_SECURE === 'true'
}];

const activeBotIds = new Set();

function startBot(token, index) {
    const botNumber = index + 1;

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
    }, new Connectors.DiscordJS(client), Nodes);

    kazagumo.shoukaku.on('ready', (name) => {
        console.log(`[Bot #${botNumber}] Lavalink Node "${name}" متصل وجاهز!`);
    });

    kazagumo.shoukaku.on('error', (name, error) => {
        console.error(`[Bot #${botNumber}] خطأ في لافالنك "${name}":`, error);
    });

    kazagumo.on('playerStart', (player, track) => {
        const channel = client.channels.cache.get(player.textId);
        if (channel) {
            const embed = new EmbedBuilder()
                .setColor('#2b2d31')
                .setDescription(`🎵 **بدأ التشغيل:** [${track.title}](${track.uri})\n👤 **بواسطة:** ${track.requester}`);
            channel.send({ embeds: [embed] }).catch(() => {});
        }
    });

    kazagumo.on('playerEmpty', (player) => {
        const channel = client.channels.cache.get(player.textId);
        if (channel) {
            channel.send('✅ **انتهت قائمة التشغيل.**').catch(() => {});
        }
        player.destroy();
    });

    client.once('ready', () => {
        console.log(`✅ [Bot #${botNumber}] تم تسجيل الدخول باسم: ${client.user.tag}`);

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

        const voiceChannel = message.member.voice.channel;
        if (!voiceChannel) {
            return message.reply('❌ **لازم تكون داخل روم صوتي أول!**');
        }

        const existingPlayer = kazagumo.players.get(message.guild.id);

        if (existingPlayer && existingPlayer.voiceId !== voiceChannel.id) {
            return;
        }

        if (!existingPlayer) {
            const otherBotPresent = voiceChannel.members.some(member =>
                activeBotIds.has(member.id) && member.id !== client.user.id
            );
            if (otherBotPresent) return;
        }

        if (command === 'ش') {
            const query = args.join(' ');
            if (!query) {
                return message.reply('⚠️ **اكتب اسم الأغنية أو حط رابط (يوتيوب / ساوند كلاود / سبوتيفاي)!**\nمثال: `ش شيلة`');
            }

            try {
                const player = await kazagumo.createPlayer({
                    guildId: message.guild.id,
                    textId: message.channel.id,
                    voiceId: voiceChannel.id,
                    volume: 100,
                    deaf: true
                });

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
            if (!existingPlayer) return;
            existingPlayer.skip();
            message.reply('⏭️ **تم تخطي الأغنية.**');
        }

        if (command === 'ت') {
            if (!existingPlayer) return;
            if (existingPlayer.paused) {
                return message.reply('⏸️ **الأغنية متوقفة أصلاً!**');
            }
            existingPlayer.pause(true);
            message.reply('⏸️ **تم إيقاف الأغنية مؤقتاً.**');
        }

        if (command === 'ك') {
            if (!existingPlayer) return;
            if (!existingPlayer.paused) {
                return message.reply('▶️ **الأغنية شغالة أصلاً!**');
            }
            existingPlayer.pause(false);
            message.reply('▶️ **تم استكمال الأغنية.**');
        }
    });

    client.login(token).then(() => {
        activeBotIds.add(client.user.id);
    }).catch(err => {
        console.error(`❌ فشل تسجيل دخول البوت #${botNumber}:`, err.message);
    });
}

TOKENS.forEach((token, index) => {
    setTimeout(() => {
        startBot(token, index);
    }, index * 2000);
});