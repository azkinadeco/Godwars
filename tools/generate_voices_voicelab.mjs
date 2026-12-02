/**
 * GOD WARS: ASGARD ROYALE — Voice Asset Generator via Voice Lab
 * Priority:
 *   1. ElevenLabs Multilingual v2 (if ELEVENLABS_API_KEY is configured and has quota)
 *   2. Voice Lab Neural Turbo v2.5 (Microsoft Edge Neural TTS — 100% Free, Zero Watermark, Native English UK/US/AU)
 * Explicitly excludes: Gemini TTS and FreeTTS API.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const VOICE_LAB_DIR = '/Users/apple/Documents/CODING/Voice Lab';
const { MsEdgeTTS, OUTPUT_FORMAT } = require(path.join(VOICE_LAB_DIR, 'node_modules/msedge-tts'));

const OUT_ROOT = path.resolve('assets/audio');

// Check if ElevenLabs key exists in Voice Lab settings or env
function getElevenLabsKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  try {
    const db = JSON.parse(fs.readFileSync(path.join(VOICE_LAB_DIR, 'data/db.json'), 'utf8'));
    if (db?.settings?.elevenLabsApiKey) return String(db.settings.elevenLabsApiKey).trim();
  } catch {}
  return '';
}

let elevenLabsKey = getElevenLabsKey();
let elevenQuotaExhausted = !elevenLabsKey;

// Distinct native English voice casting (UK / US / AU) tailored to each character + HUD Announcer
const CAST = {
  announcer: {
    edgeVoice: 'en-GB-SoniaNeural',
    elevenVoiceId: 'Xb7hH8MSUJpSbSDYk0k2', // Alice (Confident British)
    rate: '+4%',
    pitch: '-4Hz',
  },
  loki: {
    edgeVoice: 'en-GB-ThomasNeural',
    elevenVoiceId: 'TX3LPaxmHKxFdv7VOQHJ', // Liam
    rate: '+6%',
    pitch: '+3Hz',
  },
  thor: {
    edgeVoice: 'en-GB-RyanNeural',
    elevenVoiceId: 'N2lVS1w4EtoT3dr4eOWO', // Callum
    rate: '+2%',
    pitch: '-10Hz',
  },
  hades: {
    edgeVoice: 'en-US-ChristopherNeural',
    elevenVoiceId: 'nPczCjzI2devNBz1zQrb', // Brian
    rate: '-8%',
    pitch: '-18Hz',
  },
  zeus: {
    edgeVoice: 'en-US-RogerNeural',
    elevenVoiceId: 'JBFqnCBsd6RMkjVDRZzb', // George
    rate: '-2%',
    pitch: '-8Hz',
  },
  hela: {
    edgeVoice: 'en-AU-NatashaNeural',
    elevenVoiceId: 'XB0fDUnXU5powFXDhCwa', // Charlotte
    rate: '-2%',
    pitch: '-10Hz',
  },
  valkyrie: {
    edgeVoice: 'en-US-AriaNeural',
    elevenVoiceId: 'cgSgspJ2msm6clMCkdW9', // Jessica
    rate: '+8%',
    pitch: '+2Hz',
  },
};

const ANNOUNCER_LINES = {
  firing_range: 'Welcome to the Asgard Firing Range. Test your weapons and abilities.',
  champion_squad: 'This is your Champion Squad. Prepare for Bifrost launch.',
  quick_drop: 'Entering Asgard Royale. Weapons hot.',
  first_blood: 'First blood.',
  double_kill: 'Double kill!',
  triple_kill: 'Triple kill!',
  godlike_rampage: 'Godlike rampage!',
  kill_leader: 'Attention. You are the new Kill Leader.',
  care_package: 'Care package incoming.',
  respawn: 'Dropship inbound. Squadmate respawned.',
  survey_beacon: 'Survey beacon activated. All hostiles scanned.',
  ring_1: 'Ring round one closing.',
  ring_2: 'Ring round two closing.',
  ring_3: 'Ring round three closing.',
  ring_4: 'Final ring closing. Fight for survival.',
  champion: 'You are the Champion of Asgard.',
  squad_eliminated: 'Squad eliminated. Better luck next drop.',
  squad_wiped: 'Enemy squad wiped.',
};

const HERO_LINES = {
  loki: {
    lobby_select: 'Trust your eyes? In Asgard, that is your first mistake.',
    lobby_ready: 'Oh, this is going to be delightfully chaotic. Let us begin.',
    lobby_idle: 'Keep staring, darling. You might just miss the dagger behind you.',
    tactical: 'Now you see me... now you do not!',
    ultimate: 'Welcome to the Mirror Realm! Try guessing which one is real!',
    kill: 'Too slow. You never stood a chance.',
    holospray: 'You were shooting my decoy the whole time!',
    heal: 'Patching up. Do try to cover me.',
    ping_enemy: 'Hostile spotted right there. Shall we play?',
    ping_go: 'Moving over here. Try to keep up.',
    ping_defend: 'Holding this perimeter. Let them come to us.',
    ping_loot: 'Oh, lovely! Fine loot right here.',
    victory: 'Naturally, the God of Mischief claims the crown.',
    jump: 'Hup!',
    land: 'Tch!',
    effort: 'Hah!',
    hurt: 'Agh!',
    hurtBig: 'Argh! Watch the cloak!',
    knock: 'I am down! A little help here!',
    death: 'Impossible... fooled at last...',
  },
  thor: {
    lobby_select: 'Bring me the storm! Mjolnir hungers for battle!',
    lobby_ready: 'For Asgard! Let the thunder roll!',
    lobby_idle: 'Point me toward the fiercest warrior on this island.',
    tactical: 'Feel the wrath of Mjolnir!',
    ultimate: 'By the Bifrost! Thunder from the heavens!',
    kill: 'Another foe falls to the storm!',
    holospray: 'Bring me another challenger!',
    heal: 'Recharging my armor. I will be back in the fray!',
    ping_enemy: 'Enemy sighted! Let us crush them!',
    ping_go: 'Charging forward! Follow my lead!',
    ping_defend: 'Stand your ground! We hold this line!',
    ping_loot: 'Worthy gear over here, friends!',
    victory: 'Victory! The thunder of Asgard reigns supreme!',
    jump: 'Hah!',
    land: 'Hrgh!',
    effort: 'Strike!',
    hurt: 'Ugh!',
    hurtBig: 'Argh! Is that all you have?!',
    knock: 'I am down! Do not let them finish me!',
    death: 'Valhalla... awaits...',
  },
  hades: {
    lobby_select: 'Valhalla or Tartarus, all souls eventually bow to me.',
    lobby_ready: 'The Underworld rises. Let the harvest begin.',
    lobby_idle: 'Your pulse is loud. Do not worry, I will quiet it soon.',
    tactical: 'Drink from the Stygian dark!',
    ultimate: 'Enter the Domain of Tartarus! Your souls are mine!',
    kill: 'Another soul for my kingdom.',
    holospray: 'The Underworld claims all champions.',
    heal: 'Restoring my vessel. Death can wait.',
    ping_enemy: 'Marked a mortal soul right there.',
    ping_go: 'Advancing to this position.',
    ping_defend: 'Guard this ground. None shall pass.',
    ping_loot: 'Spoils of war lie here.',
    victory: 'As foretold. All challengers belong to Tartarus.',
    jump: 'Hmph.',
    land: 'Ghh.',
    effort: 'Fall!',
    hurt: 'Tch!',
    hurtBig: 'Argh! You dare strike me?!',
    knock: 'Downed... pull me back from the abyss!',
    death: 'Back... to the shadows...',
  },
  zeus: {
    lobby_select: 'The skies of Asgard now answer to the King of Olympus.',
    lobby_ready: 'Let the heavens roar! Olympus descends!',
    lobby_idle: 'Stand tall. You march beside the Sovereign of the Sky.',
    tactical: 'Aegis Wall deployed! Strike through my thunder!',
    ultimate: 'Behold the Wrath of Olympus! Kneel!',
    kill: 'Struck down by divine decree.',
    holospray: 'Witness the true thunder of the skies!',
    heal: 'Recharging shields. Hold the line.',
    ping_enemy: 'Target spotted! Bring down the lightning!',
    ping_go: 'We march to this location!',
    ping_defend: 'Fortify this sector! Do not yield!',
    ping_loot: 'Divine armaments right here!',
    victory: 'Olympus stands victorious! Bow to your King!',
    jump: 'Hup!',
    land: 'Ugh!',
    effort: 'Begone!',
    hurt: 'Gah!',
    hurtBig: 'Argh! Insolent strike!',
    knock: 'I am down! Rally to your King!',
    death: 'The storm... fades...',
  },
  hela: {
    lobby_select: 'Kneel before the rightful Queen of Asgard.',
    lobby_ready: 'Sharpen your blades. Today, Asgard burns.',
    lobby_idle: 'So many pretenders. Not a single one worthy of my throne.',
    tactical: 'Taste my obsidian blades!',
    ultimate: 'Empress of Helheim! None of you will survive!',
    kill: 'Pathetic. Next.',
    holospray: 'Asgard falls before my blades.',
    heal: 'Mending my armor. Stay out of my way.',
    ping_enemy: 'Prey spotted right there. Kill them.',
    ping_go: 'Moving in. Do not fall behind.',
    ping_defend: 'Hold this ground. Let them bleed for it.',
    ping_loot: 'Useful gear over here.',
    victory: 'At last. The throne of Asgard is mine.',
    jump: 'Hah!',
    land: 'Tch.',
    effort: 'Die!',
    hurt: 'Ngh!',
    hurtBig: 'Argh! You will pay for that!',
    knock: 'I am down! Get over here now!',
    death: 'No... not like this...',
  },
  valkyrie: {
    lobby_select: 'The skies belong to the Valkyries. Nowhere to run, nowhere to hide.',
    lobby_ready: 'Wings hot, thrusters green. Ready for drop!',
    lobby_idle: 'Keep your eyes on the horizon. Air superiority wins wars.',
    tactical: 'Celestial swarm away! Light them up!',
    ultimate: 'Skyward Ascension! Full burn, going vertical!',
    kill: 'Splash one! Target neutralized.',
    holospray: 'Fox three away. Clear skies ahead!',
    heal: 'Shields low, recharging now.',
    ping_enemy: 'Bogey spotted! Locking onto target!',
    ping_go: 'Rotating to this waypoint. Oscar Mike!',
    ping_defend: 'Securing the perimeter. Watching the skies.',
    ping_loot: 'Got fresh gear right here, dibs if you need it!',
    victory: 'Mission accomplished! The skies are ours!',
    jump: 'Hup!',
    land: 'Oof!',
    effort: 'Yah!',
    hurt: 'Ah!',
    hurtBig: 'Agh! Taking heavy fire!',
    knock: 'Mayday! I am down! Need a revive!',
    death: 'Going down... Mayday...',
  },
};

function escapeXml(raw) {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .trim();
}

async function synthElevenLabs(text, voiceId) {
  if (!elevenLabsKey || elevenQuotaExhausted) return null;
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': elevenLabsKey,
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.55,
          similarity_boost: 0.8,
          style: 0.35,
          use_speaker_boost: true,
        },
      }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 402 || res.status === 429) {
        elevenQuotaExhausted = true;
      }
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 256 ? { buf, engine: 'ElevenLabs' } : null;
  } catch {
    return null;
  }
}

async function synthEdgeNeural(text, cast, extraRate = null) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 12000, synthesisTimeoutMs: 25000 });
    try {
      await tts.setMetadata(cast.edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(escapeXml(text), {
        rate: extraRate || cast.rate,
        pitch: cast.pitch,
        volume: '+10%',
      });
      const chunks = [];
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 25000);
        audioStream.on('data', (c) => chunks.push(c));
        audioStream.on('end', () => { clearTimeout(timer); resolve(); });
        audioStream.on('error', (err) => { clearTimeout(timer); reject(err); });
      });
      const buf = Buffer.concat(chunks);
      if (buf.length < 256) throw new Error('empty buffer');
      return { buf, engine: 'VoiceLab-EdgeNeural' };
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    } finally {
      try { tts.close(); } catch {}
    }
  }
  throw lastErr;
}

async function generateOne(job) {
  fs.mkdirSync(path.dirname(job.outPath), { recursive: true });
  if (fs.existsSync(job.outPath) && fs.statSync(job.outPath).size > 500) {
    return { skipped: true, job };
  }
  let res = await synthElevenLabs(job.text, job.cast.elevenVoiceId);
  if (!res) {
    res = await synthEdgeNeural(job.text, job.cast, job.extraRate);
  }
  fs.writeFileSync(job.outPath, res.buf);
  return { skipped: false, engine: res.engine, bytes: res.buf.length, job };
}

async function main() {
  const jobs = [];
  for (const [key, text] of Object.entries(ANNOUNCER_LINES)) {
    jobs.push({
      id: `announcer/${key}`,
      text,
      cast: CAST.announcer,
      outPath: path.join(OUT_ROOT, 'announcer', `${key}.mp3`),
    });
  }
  const fastKeys = new Set(['jump', 'land', 'effort', 'hurt']);
  for (const [heroId, lines] of Object.entries(HERO_LINES)) {
    const cast = CAST[heroId];
    for (const [key, text] of Object.entries(lines)) {
      jobs.push({
        id: `heroes/${heroId}/${key}`,
        text,
        cast,
        extraRate: fastKeys.has(key) ? '+18%' : null,
        outPath: path.join(OUT_ROOT, 'heroes', heroId, `${key}.mp3`),
      });
    }
  }

  console.log(`Generating ${jobs.length} English voice clips via Voice Lab (ElevenLabs priority -> Edge Neural)...`);
  const CONCURRENCY = 6;
  let idx = 0;
  let ok = 0;
  let failed = [];

  async function worker() {
    while (idx < jobs.length) {
      const job = jobs[idx++];
      try {
        const r = await generateOne(job);
        ok++;
        if (ok % 15 === 0 || ok === jobs.length) {
          console.log(`[${ok}/${jobs.length}] ${job.id} (${r.skipped ? 'cached' : `${r.engine}, ${r.bytes}B`})`);
        }
      } catch (e) {
        console.error(`FAILED ${job.id}:`, e?.message || e);
        failed.push(job.id);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`Done! Success: ${ok}/${jobs.length}, Failed: ${failed.length}`);
  if (failed.length > 0) {
    console.error('Failed items:', failed.join(', '));
    process.exit(1);
  }
}

main();
