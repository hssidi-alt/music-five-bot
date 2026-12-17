require('dotenv').config();
const { Client, GatewayIntentBits, ActivityType, EmbedBuilder } = require('discord.js');
const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    NoSubscriberBehavior
} = require('@discordjs/voice');
const play = require('play-dl');

const BOTS_CONFIG = [
    { token: process.env.TOKEN_1, voiceChannelId: process.env.VOICE_CHANNEL_1 || '1583046836908724245' },
    { token: process.env.TOKEN_2, voiceChannelId: process.env.VOICE_CHANNEL_2 || '1583046911701815348' },
    { token: process.env.TOKEN_3, voiceChannelId: process.env.VOICE_CHANNEL_3 || '1583046987580706986' },
    { token: process.env.TOKEN_4, voiceChannelId: process.env.VOICE_CHANNEL_4 || '1583047058909175930' },
    { token: process.env.TOKEN_5, voiceChannelId: process.env.VOICE_CHANNEL_5 || '1583047170695893002' }
].filter(bot => Boolean(bot.token));

const ALLOWED_GUILD = process.env.GUILD_ID || '1573313947413774496';

function createBotState() {
    return {
        connection: null,
        player: null,
        queue: [],
        current: null,
        loopTrack: false,
        paused: false,
        volume: 100,
        textChannelId: null,
        reconnecting: false,
        isPlayingTransition: false
    };
}

async function advanceQueue(state, guild) {
    if (state.isPlayingTransition) return;
    state.isPlayingTransition = true;

    try {
        if (state.loopTrack && state.current) {
            await playTrack(state, state.current, true);
            return;
        }

        if (state.queue.length > 0) {
            const nextTrack = state.queue.shift();
            await playTrack(state, nextTrack, false);
            return;
        }

        state.current = null;
        state.paused = false;
        if (state.textChannelId && guild) {
            const txt = guild.channels.cache.get(state.textChannelId);
            if (txt && txt.isTextBased()) {
                txt.send('**انتهت قائمة التشغيل.**').catch(() => {});
            }
        }
    } catch (_) {
        state.current = null;
    } finally {
        state.isPlayingTransition = false;
    }
}

async function ensureVoiceConnection(client, state, voiceChannelId, botNumber) {
    if (!voiceChannelId || !ALLOWED_GUILD) return null;

    const guild = client.guilds.cache.get(ALLOWED_GUILD);
    if (!guild) return null;

    const channel = guild.channels.cache.get(voiceChannelId);
    if (!channel || !channel.isVoiceBased()) {
        console.error(`[Bot #${botNumber}] الروم الصوتي غير موجود او ليس صوتيا: ${voiceChannelId}`);
        return null;
    }

    if (!state.player) {
        state.player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Pause
            }
        });

        state.player.on(AudioPlayerStatus.Idle, () => {
            advanceQueue(state, guild).catch(() => {});
        });

        state.player.on('error', (err) => {
            console.error(`[Bot #${botNumber}] خطا في مشغل الصوت: ${err.message}`);
            advanceQueue(state, guild).catch(() => {});
        });
    }

    if (!state.connection || state.connection.state.status === VoiceConnectionStatus.Destroyed) {
        state.connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: true
        });

        state.connection.subscribe(state.player);

        state.connection.on(VoiceConnectionStatus.Disconnected, async () => {
            if (state.reconnecting) return;
            state.reconnecting = true;
            try {
                await Promise.race([
                    entersState(state.connection, VoiceConnectionStatus.Signalling, 5000),
                    entersState(state.connection, VoiceConnectionStatus.Connecting, 5000)
                ]);
            } catch (_) {
                try {
                    state.connection.destroy();
                } catch (_) {}
                state.connection = null;
                setTimeout(() => {
                    state.reconnecting = false;
                    ensureVoiceConnection(client, state, voiceChannelId, botNumber).catch(() => {});
                }, 2500);
                return;
            }
            state.reconnecting = false;
        });
    } else if (state.connection.joinConfig.channelId !== channel.id) {
        state.connection.destroy();
        state.connection = null;
        return ensureVoiceConnection(client, state, voiceChannelId, botNumber);
    } else {
        state.connection.subscribe(state.player);
    }

    try {
        await entersState(state.connection, VoiceConnectionStatus.Ready, 10000);
    } catch (_) {}

    return state.connection;
}

async function resolveTracks(query, requester) {
    const trimmed = query.trim();
    const urlType = await play.validate(trimmed);

    if (urlType === 'yt_video') {
        const info = await play.video_basic_info(trimmed);
        return [{
            title: info.video_details.title || trimmed,
            url: info.video_details.url || trimmed,
            requester
        }];
    }

    if (urlType === 'yt_playlist') {
        const playlist = await play.playlist_info(trimmed, { incomplete: true });
        const videos = await playlist.all_videos();
        return videos.slice(0, 25).map(v => ({
            title: v.title || 'مقطع صوتي',
            url: v.url,
            requester
        }));
    }

    if (urlType === 'so_track') {
        const sc = await play.soundcloud(trimmed);
        return [{
            title: sc.name || trimmed,
            url: sc.url || trimmed,
            requester
        }];
    }

    const results = await play.search(trimmed, { limit: 1 });
    if (!results || !results.length) return [];

    return [{
        title: results[0].title || trimmed,
        url: results[0].url,
        requester
    }];
}

async function playTrack(state, track, isRepeat = false) {
    if (!state.player || !track) return;

    const stream = await play.stream(track.url);
    const resource = createAudioResource(stream.stream, {
        inputType: stream.type,
        inlineVolume: true
    });

    if (resource.volume) {
        resource.volume.setVolume(Math.max(0.01, Math.min(1.5, state.volume / 100)));
    }

    state.current = track;
    state.paused = false;
    state.player.play(resource);

    if (!isRepeat && state.textChannelId && state.clientRef) {
        const guild = state.clientRef.guilds.cache.get(ALLOWED_GUILD);
        const channel = guild?.channels.cache.get(state.textChannelId);
        if (channel && channel.isTextBased()) {
            const embed = new EmbedBuilder()
                .setColor('#2b2d31')
                .setDescription(`**بدأ التشغيل:** [${track.title}](${track.url})\n**بواسطة:** ${track.requester}`);
            channel.send({ embeds: [embed] }).catch(() => {});
        }
    }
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

    const state = createBotState();
    state.clientRef = client;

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
            await ensureVoiceConnection(client, state, voiceChannelId, botNumber);
        } catch (_) {}
    });

    client.on('guildCreate', (guild) => {
        if (ALLOWED_GUILD && guild.id !== ALLOWED_GUILD) {
            guild.leave().catch(() => {});
        }
    });

    client.on('voiceStateUpdate', (oldState, newState) => {
        if (!voiceChannelId || newState.member?.id !== client.user?.id) return;
        if (newState.channelId !== voiceChannelId) {
            setTimeout(() => {
                ensureVoiceConnection(client, state, voiceChannelId, botNumber).catch(() => {});
            }, 2500);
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
                    '**ش <اسم الاغنية او الرابط>** : تشغيل اغنية من يوتيوب او ساوند كلاود',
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

        if (command === 'ش') {
            const query = args.join(' ');
            if (!query) {
                return message.reply('**اكتب اسم الاغنية او حط الرابط بعد الامر.**\nمثال: `ش شيلة`');
            }

            const statusMsg = await message.reply('**جاري البحث...**').catch(() => null);

            try {
                state.textChannelId = message.channel.id;
                await ensureVoiceConnection(client, state, voiceChannelId, botNumber);

                const tracks = await resolveTracks(query, message.author);
                if (!tracks.length) {
                    const notFoundText = '**ما لقيت اي نتيجة لطلبك.**';
                    return statusMsg ? statusMsg.edit(notFoundText) : message.reply(notFoundText);
                }

                const isBusy = Boolean(state.current) || state.player?.state?.status === AudioPlayerStatus.Playing || state.player?.state?.status === AudioPlayerStatus.Paused;

                if (tracks.length > 1) {
                    state.queue.push(...tracks);
                    const plText = `**تمت اضافة قائمة التشغيل:** (${tracks.length} مقطع)`;
                    if (statusMsg) await statusMsg.edit(plText).catch(() => {});
                    if (!isBusy) {
                        const firstTrack = state.queue.shift();
                        await playTrack(state, firstTrack, false);
                    }
                } else {
                    const track = tracks[0];
                    if (isBusy) {
                        state.queue.push(track);
                        const addText = `**تمت الاضافة للطابور:** \`${track.title}\``;
                        if (statusMsg) await statusMsg.edit(addText).catch(() => {});
                    } else {
                        if (statusMsg) await statusMsg.delete().catch(() => {});
                        await playTrack(state, track, false);
                    }
                }
            } catch (err) {
                console.error(`[Bot #${botNumber}] خطا اثناء التشغيل: ${err.message || err}`);
                const failText = '**حدث خطا اثناء محاولة التشغيل، جرب مرة ثانية.**';
                if (statusMsg) statusMsg.edit(failText).catch(() => {});
                else message.reply(failText).catch(() => {});
            }
        }

        if (command === 'ت') {
            if (!state.current) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            state.loopTrack = !state.loopTrack;
            return message.reply(state.loopTrack ? '**تم تفعيل تكرار الاغنية الحالية.**' : '**تم ايقاف التكرار.**');
        }

        if (command === 'و') {
            if (!state.current || !state.player) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            if (state.player.state.status === AudioPlayerStatus.Paused || state.paused) {
                state.player.unpause();
                state.paused = false;
                return message.reply('**تم استكمال الاغنية.**');
            } else {
                state.player.pause();
                state.paused = true;
                return message.reply('**تم ايقاف الاغنية مؤقتا.**');
            }
        }

        if (command === 'ص') {
            if (!state.current) {
                return message.reply('**لا توجد اغنية شغالة حاليا.**');
            }

            const volume = parseInt(args[0], 10);
            if (isNaN(volume) || volume < 1 || volume > 150) {
                return message.reply(`**مستوى الصوت الحالي:** \`${state.volume}%\`\nلتغييره اكتب رقم من 1 الى 150 مثل: \`ص 80\``);
            }

            state.volume = volume;
            if (state.player?.state?.resource?.volume) {
                state.player.state.resource.volume.setVolume(Math.max(0.01, Math.min(1.5, volume / 100)));
            }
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
    }, index * 2500);
});