import fs from 'node:fs';

const argv = process.argv.slice(2);
const stateFile = process.env.MOCK_AGY_STATE_FILE;

function readState() {
  if (!stateFile || !fs.existsSync(stateFile)) {
    return { seq: 0, runs: [], cleanedIds: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return { seq: 0, runs: [], cleanedIds: [] };
  }
}

function writeState(state) {
  if (!stateFile) return;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
}

if (argv[0] === 'login' && argv[1] === '--status') {
  if (process.env.MOCK_AGY_AUTH === '0') {
    process.stderr.write('Not signed in.\n');
    process.exit(1);
  }
  process.stdout.write('Signed in as test@example.com\n');
  process.exit(0);
}

if (argv[0] === 'conversations' && argv[1] === 'clean') {
  const ids = argv.slice(2).filter((a) => !a.startsWith('-'));
  const state = readState();
  state.cleanedIds = [...(state.cleanedIds || []), ...ids];
  writeState(state);
  process.stdout.write(`Cleaned ${ids.length} conversation(s).\n`);
  process.exit(0);
}

function getFlagValues(flag) {
  const vals = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && i + 1 < argv.length) {
      vals.push(argv[i + 1]);
    }
  }
  return vals;
}

const conversationIdArg = getFlagValues('--conversation')[0] || null;
const schemaPath = getFlagValues('--json-schema')[0] || null;
const addDirs = getFlagValues('--add-dir');
const schemaExists = Boolean(schemaPath && fs.existsSync(schemaPath));

let stdinData = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  stdinData += chunk;
});

process.stdin.on('end', () => {
  const lines = stdinData
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let prompt = '';
  for (const line of lines) {
    try {
      const msg = JSON.parse(line);
      if (msg.event === 'user') {
        prompt =
          typeof msg.message?.content === 'string'
            ? msg.message.content
            : String(msg.message?.content?.[0]?.text ?? '');
      }
    } catch {
      // ignore
    }
  }

  const state = readState();
  state.seq = (state.seq || 0) + 1;

  if (
    process.env.MOCK_AGY_FAIL_UNKNOWN_CONV === '1' &&
    conversationIdArg &&
    (state.cleanedIds || []).includes(conversationIdArg)
  ) {
    const errResult = {
      event: 'result',
      result: {
        conversation_id: conversationIdArg,
        status: 'ERROR',
        response: '',
        error: `Conversation ${conversationIdArg} not found`,
        duration_seconds: 0.1,
        num_turns: 0,
        usage: {
          input_tokens: 0,
          output_tokens: 0,
          thinking_tokens: 0,
          cache_read_tokens: 0,
          total_tokens: 0,
        },
      },
    };
    process.stdout.write(JSON.stringify(errResult) + '\n');
    process.exit(1);
    return;
  }

  const convId = conversationIdArg || `conv-${state.seq}`;
  state.runs = state.runs || [];
  state.runs.push({
    argv,
    cwd: process.cwd(),
    promptLength: prompt.length,
    conversationIdArg,
    conversationIdUsed: convId,
    addDirs,
    schemaExists,
  });
  writeState(state);

  let structuredOutput;
  if (process.env.MOCK_AGY_ECHO === '1') {
    structuredOutput = {
      ok: true,
      len: prompt.length,
      preview: prompt.slice(0, 40),
    };
  } else if (prompt.includes('Listen carefully to this Persian narration audio')) {
    structuredOutput = {
      durationSeconds: 2.0,
      segments: [
        { id: 1, start: 0.0, end: 0.7, text: 'چرا ذهن ما در خرید گول می‌خورد؟' },
        { id: 2, start: 0.7, end: 1.4, text: 'عدد اول مثل لنگر عمل می‌کند.' },
        { id: 3, start: 1.4, end: 2.0, text: 'این نکته را بفرست برای دوستت.' },
      ],
    };
  } else if (
    process.env.MOCK_AGY_REPAIR_ONCE === '1' &&
    !prompt.includes('Your previous JSON output failed validation') &&
    !prompt.includes('USER REVISION FEEDBACK')
  ) {
    // Deliberately return invalid visualMix (2 clips, 0 still instead of 1 clip, 1 still)
    structuredOutput = {
      script: {
        title: 'پیش‌نویس نیازمند اصلاح',
        hook: 'چرا ذهن ما در خرید گول می‌خورد؟',
        segments: [
          { id: 's01', text: 'چرا ذهن ما در خرید گول می‌خورد؟' },
          { id: 's02', text: 'عدد اول مثل لنگر عمل می‌کند.' },
          { id: 's03', text: 'این نکته را بفرست برای دوستت.' },
        ],
        scenes: [
          {
            id: 'sc01',
            segmentIds: ['s01'],
            kind: 'clip',
            shotKey: 'shot-01',
            decoupage: {
              setting: 'کافه',
              camera: 'کلوزآپ',
              action: 'نگاه به قیمت',
              visualPrompt: 'Clay figure in cafe, no text',
            },
          },
          {
            id: 'sc02',
            segmentIds: ['s02'],
            kind: 'clip',
            shotKey: 'shot-02',
            decoupage: {
              setting: 'میز چوبی',
              camera: 'ثابت',
              action: 'لنگر فلزی',
              visualPrompt: 'Clay desk with anchor, no text',
            },
          },
          {
            id: 'sc03',
            segmentIds: ['s03'],
            kind: 'kinetic-text',
            onScreenText: 'اثر لنگر',
          },
        ],
        cta: 'بفرست برای دوستت',
        caption: 'توضیح کوتاه',
        hashtags: ['#باگ_ذهن'],
      },
      coverSuggestion: {
        template: 'paper-torn',
        headline: 'چرا قیمت اول\nمهم است؟',
        highlightWords: ['قیمت'],
        rawImagePrompt: 'Clay figure looking at price tag, clean top 42%, no text',
      },
    };
  } else {
    const isRevise = prompt.includes('USER REVISION FEEDBACK');
    structuredOutput = {
      script: {
        title: isRevise ? 'اثر لنگر (اصلاح‌شده با AGY)' : 'اثر لنگر در قیمت‌گذاری (AGY)',
        hook: 'چرا قیمت خط‌خورده گولت می‌زند؟',
        segments: [
          { id: 's01', text: 'چرا قیمت خط‌خورده گولت می‌زند؟', emphasis: ['قیمت'] },
          { id: 's02', text: 'مغز به عدد اول تکیه می‌کند.' },
          { id: 's03', text: 'این تله را بشناس و بفرست برای دوستت.' },
        ],
        scenes: [
          {
            id: 'sc01',
            segmentIds: ['s01'],
            kind: 'clip',
            shotKey: 'shot-01',
            decoupage: {
              setting: 'کافه مینیاتوری گرم',
              camera: 'کلوزآپ آهسته',
              action: 'شخصیت به تابلوی قیمت نگاه می‌کند',
              visualPrompt: 'Clay character looking at cafe counter, warm studio light, no text',
            },
          },
          {
            id: 'sc02',
            segmentIds: ['s02'],
            kind: 'still',
            shotKey: 'shot-02',
            motion: 'kenburns-in',
            decoupage: {
              setting: 'میز چوبی',
              camera: 'نمای بالا',
              action: 'دو لیوان قهوه در اندازه‌های متفاوت',
              visualPrompt: 'Two clay coffee cups on wooden table, no text',
            },
          },
          {
            id: 'sc03',
            segmentIds: ['s03'],
            kind: 'kinetic-text',
            onScreenText: 'اثر لنگر',
            decoupage: {
              setting: 'پس‌زمینه کاغذی',
              camera: 'ثابت',
              action: 'نمایش تیتر اثر لنگر',
            },
          },
        ],
        cta: 'بفرست برای دوستت',
        caption: 'توضیح اثر لنگر در خرید روزمره',
        hashtags: ['#باگ_ذهن', '#روانشناسی'],
      },
      coverSuggestion: {
        template: 'paper-torn',
        headline: 'چرا تخفیف‌ها\nگولت می‌زنند؟',
        highlightWords: ['تخفیف‌ها'],
        badgeText: 'باگ ذهن #۲',
        episodeLabel: 'قسمت ۲',
        rawImagePrompt: 'Clay character holding oversized price tag, clean upper 42%, no text',
      },
    };
  }

  const responseStr = JSON.stringify(structuredOutput);
  process.stdout.write(
    JSON.stringify({
      event: 'init',
      conversation_id: convId,
      init: { cwd: process.cwd(), tools: ['read_file'], permission_mode: 'auto' },
    }) + '\n'
  );
  process.stdout.write(
    JSON.stringify({
      event: 'step_update',
      step_update: {
        conversation_id: convId,
        step_index: 1,
        state: 'DONE',
        step_type: 'agent_response',
        text_delta: responseStr,
      },
    }) + '\n'
  );
  process.stdout.write(
    JSON.stringify({
      event: 'result',
      result: {
        conversation_id: convId,
        status: 'SUCCESS',
        response: responseStr,
        structured_output: structuredOutput,
        duration_seconds: 1.25,
        num_turns: conversationIdArg ? 2 : 1,
        usage: {
          input_tokens: 1200,
          output_tokens: 450,
          thinking_tokens: 150,
          cache_read_tokens: 0,
          total_tokens: 1800,
        },
      },
    }) + '\n'
  );
});
