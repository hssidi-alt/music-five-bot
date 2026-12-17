require('dotenv').config();
const { Client, GatewayIntentBits, ActivityType, EmbedBuilder } = require('discord.js');
const { Connectors } = require('shoukaku');
const { Kazagumo, Plugins } = require('kazagumo');
const Spotify = require('kazagumo-spotify');

const BOTS_CONFIG = [
    { token: process.env.TOKEN_1, voiceChannelId: process.env.VOICE_CHANNEL_1 || '1583046836908724245' },
    { token: process.env.TOKEN_2, voiceChannelId: process.env.VOICE_CHANNEL_2 || '1583046911701815348' },
    { token: process.env.TOKEN_3, voiceChannelId: process.env.VOICE_CHANNEL_3 || '1583046987580706986' },
    { token: process.env.TOKEN_4, voiceChannelId: process.env.VOICE_CHANNEL_4 || '1583047058909175930' },
    { token: process.env.TOKEN_5, voiceChannelId: process.env.VOICE_CHANNEL_5 || '1583047170695893002' }
].filter(bot => Boolean(bot.token));

const ALLOWED_GUILD = process.env.GUILD_ID || '1573313947413774496';

const BASE_NODES = [
    {
        name: 'Nazha-SG1',
        url: 'sg-1.nazha.online:443',
        auth: 'https://discord.gg/XeSCnk57ZF',
        secure: true
    },
    {
        name: 'Nazha-SG2',
        url: 'sg-2.nazha.online:443',
        auth: 'https://discord.gg/XeSCnk57ZF',
        secure: true
    },
    {
        name: 'Nazha-SG3',
        url: 'sg-3.nazha.online:443',
        auth: 'https://discord.gg/XeSCnk57ZF',
        secure: true
    },
    {
        name: 'Nazha-Main',
        url: 'lavalink.nazha.online:443',
        auth: 'https://discord.gg/XeSCnk57ZF',
        secure: true
    },
    {
        name: 'HeavenCloud-Free',
        url: 'free-lava.heavencloud.in:4000',
        auth: 'heavencloud.in',
        secure: false
    },
    {
        name: 'Trinium-V4',
        url: 'lavalink-v4.triniumhost.com:443',
        auth: 'free',
        secure: true
    },
    {
        name: 'Jirayu-Main',
        url: 'lavalink.jirayu.net:13592',
        auth: 'youshallnotpass',
        secure: false
    }
];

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

function getRotatedNodes(index) {
    const shift = index % BASE_NODES.length;
    return [...BASE_NODES.slice(shift), ...BASE_NODES.slice(0, shift)];
}

function hasConnectedNode(kazagumo) {
    return [...kazagumo.shoukaku.nodes.values()].some(node => node.state === 2);
}

async function waitForNode(kazagumo, timeoutMs = 12000) {
    if (hasConnectedNode(kazagumo)) return true;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        await new Promise(r => setTimeout(r, 600));
        if (hasConnectedNode(kazagumo)) return true;
    }
    return false;
}

async function joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber, textChannelId = null) {
    if (!voiceChannelId || !ALLOWED_GUILD) return null;

    const guild = client.guilds.cache.get(ALLOWED_GUILD);
    if (!guild) return null;

    const channel = guild.channels.cache.get(voiceChannelId);
    if (!channel || !channel.isVoiceBased()) {
        console.error(`[Bot #${botNumber}] الروم الصوتي غير موجود او ليس صوتيا: ${voiceChannelId}`);
        return null;
    }

    const readyNode = await waitForNode(kazagumo, 12000);
    if (!readyNode) {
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
        reconnectTries: 20,
        reconnectInterval: 20000,
        restTimeout: 15000
    });

    kazagumo.shoukaku.on('ready', async (name) => {
        console.log(`[Bot #${botNumber}] متصل بسيرفر الصوت: ${name}`);
        try {
            await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber);
        } catch (_) {}
    });

    kazagumo.shoukaku.on('error', (name, error) => {
        const msg = error?.message || String(error);
        if (
            msg.includes('429') ||
            msg.includes('certificate has expired') ||
            msg.includes('Unexpected server response: 200') ||
            msg.includes('Websocket closed before a connection was established')
        ) {
            return;
        }
        console.error(`[Bot #${botNumber}] تنبيه من ${name}: ${msg}`);
    });

    kazagumo.on('playerStart', (player, track) => {
        if (player.loop === 'track') return;
        const channel = client.channels.cache.get(player.textId);
        if (channel && channel.isTextBased()) {
            const embed = new EmbedBuilder()
                .setColor('#2b2d31')
                .setDescription(`**بدأ التشغيل:** [${track.title}](${track.uri})\n**بواسطة:** ${track.requester}`);
            channel.send({ embeds: [embed] }).catch(() => {});
        }
    });

    kazagumo.on('playerEmpty', async (player) => {
        const channel = client.channels.cache.get(player.textId);
        if (channel && channel.isTextBased()) {
            channel.send('**انتهت قائمة التشغيل.**').catch(() => {});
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
            }, 3000);
        }
    });

    client.once('clientReady', async () => {
        console.log(`[Bot #${botNumber}] تم تسجيل الدخول: ${client.user.tag}`);

        client.user.setPresence({
            activities: [{
                name: 'by : سكونا العتيبي',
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

        const content = message.content.trim();

        if (!voiceChannelId || message.member?.voice?.channelId !== voiceChannelId) {
            return;
        }

        if (content === 'اوامر البوت' || content === 'أوامر البوت') {
            const helpEmbed = new EmbedBuilder()
                .setColor('#2b2d31')
                .setTitle('اوامر بوت الاغاني')
                .setDescription([
                    '**ش <اسم الاغنية او الرابط>** : تشغيل اغنية من يوتيوب او ساوند كلاود او سبوتيفاي',
                    '**ت** : تفعيل او ايقاف تكرار الاغنية الحالية',
                    '**و** : ايقاف الاغنية مؤقتا او استكمالها',
                    '**ص <رقم من 1 الى 150>** : رفع او خفض مستوى الصوت',
                    '**اوامر البوت** : عرض قائمة الاوامر'
                ].join('\n'))
                .setFooter({ text: 'by : سكونا العتيبي' });

            return message.reply({ embeds: [helpEmbed] }).catch(() => {});
        }

        const args = content.split(/ +/);
        const command = args.shift();

        if (!['ش', 'ت', 'و', 'ص'].includes(command)) return;

        const existingPlayer = kazagumo.players.get(message.guild.id);

        if (command === 'ش') {
            const query = args.join(' ');
            if (!query) {
                return message.reply('**اكتب اسم الاغنية او حط الرابط بعد الامر.**\nمثال: `ش شيلة`');
            }

            const statusMsg = await message.reply('**جاري البحث...**').catch(() => null);

            try {
                const player = await joinAssignedVoice(client, kazagumo, voiceChannelId, botNumber, message.channel.id);
                if (!player) {
                    const errText = '**سيرفرات الصوت مشغولة حاليا، حاول بعد ثواني.**';
                    return statusMsg ? statusMsg.edit(errText) : message.reply(errText);
                }
                player.textId = message.channel.id;

                const result = await kazagumo.search(query, { requester: message.author });
                if (!result.tracks.length) {
                    const notFoundText = '**ما لقيت اي نتيجة لطلبك.**';
                    return statusMsg ? statusMsg.edit(notFoundText) : message.reply(notFoundText);
                }

                if (result.type === 'PLAYLIST') {
                    for (let track of result.tracks) player.queue.add(track);
                    const plText = `**تمت اضافة قائمة التشغيل:** \`${result.playlistName}\` (${result.tracks.length} مقطع)`;
                    if (statusMsg) await statusMsg.edit(plText).catch(() => {});
                } else {
                    player.queue.add(result.tracks[0]);
                    if (player.playing || player.paused) {
                        const addText = `**تمت الاضافة للطابور:** \`${result.tracks[0].title}\``;
                        if (statusMsg) await statusMsg.edit(addText).catch(() => {});
                    } else if (statusMsg) {
                        await statusMsg.delete().catch(() => {});
                    }
                }

                if (!player.playing && !player.paused) player.play();

            } catch (err) {
                console.error(`[Bot #${botNumber}] خطا اثناء التشغيل: ${err.message || err}`);
                const failText = '**حدث خطا اثناء محاولة التشغيل، جرب مرة ثانية.**';
                if (statusMsg) statusMsg.edit(failText).catch(() => {});
                else message.reply(failText).catch(() => {});
            }
        }

        if (command === 'ت') {
            if (!existingPlayer || !existingPlayer.queue.current) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            if (existingPlayer.loop === 'track') {
                existingPlayer.setLoop('none');
                return message.reply('**تم ايقاف التكرار.**');
            } else {
                existingPlayer.setLoop('track');
                return message.reply('**تم تفعيل تكرار الاغنية الحالية.**');
            }
        }

        if (command === 'و') {
            if (!existingPlayer || !existingPlayer.queue.current) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            if (existingPlayer.paused) {
                existingPlayer.pause(false);
                return message.reply('**تم استكمال الاغنية.**');
            } else {
                existingPlayer.pause(true);
                return message.reply('**تم ايقاف الاغنية مؤقتا.**');
            }
        }

        if (command === 'ص') {
            if (!existingPlayer || !existingPlayer.queue.current) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            const volume = parseInt(args[0], 10);
            if (isNaN(volume) || volume < 1 || volume > 150) {
                return message.reply(`**مستوى الصوت الحالي:** \`${existingPlayer.volume}%\`\nلتغييره اكتب رقم من 1 الى 150 مثل: \`ص 80\``);
            }

            await existingPlayer.setVolume(volume);
            return message.reply(`**تم ضبط مستوى الصوت على:** \`${volume}%\``);
        }
    });

    client.login(token).catch(err => {
        console.error(`[Bot #${botNumber}] فشل تسجيل الدخول: ${err.message}`);
    });
}

BOTS_CONFIG.forEach((botConfig, index) => {
    setTimeout(() => {
        startBot(botConfig, index);
    }, index * 5000);
});