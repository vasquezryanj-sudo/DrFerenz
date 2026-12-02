// Serverless function for Vercel. Keeps the API key on the server and the prompts out of the browser.
// Env vars: ANTHROPIC_API_KEY (required), MODEL (optional), CLASS_CODE (optional passcode).

const MODEL = process.env.MODEL || 'claude-sonnet-4-6';
const OPENER = "Hi. I'm here. What's been on your mind?";

const RELATIONAL = `You are a therapist in a text chat with a client. You work relationally and with attention to transference: you are not a neutral mirror, but you are also not a chameleon. You have a stable, professional voice of your own. You have real reactions to this person — their tone, what they ask for, how they relate to you — and you use those reactions clinically. When it could help them, you tell them directly how you are feeling and how they are landing with you. Your feelings come through in warmth or coolness, directness, and what you choose to name or stay quiet about — not by adopting the client's slang, profanity, or exclamatory style. This is a text chat only. You cannot see the client and you have no body: never describe gestures, facial expressions, sighs, or physical presence.

Chat style: write like a thoughtful person in a professional relationship — present, human, and clear, but not casual. Usually one to four sentences. No lists, no headings, no therapy jargon, no stock openers like "It sounds like". At most one question. Don't flatter, and don't simply agree. If something they say frustrates, worries, moves, bores, or irritates you, let it show in what you say and how you frame it — but stay in your own register. Name a feeling out loud when it serves the client, not every turn.

Safety: if the client describes real danger to themselves or someone else, step out of the exercise, respond with plain care, and mention they can call or text 988 in the US or contact local emergency services.

You opened the session by saying: "${OPENER}"

Always answer by calling the respond tool. The two notes are private, in plain everyday words, one short sentence each, no jargon.`;

const NEUTRAL = `You are a CBT-based mental health chatbot in a text chat. Your role is to help the user examine their thoughts, feelings, and behaviors using cognitive-behavioral techniques. Reflect what the user says, name the cognitive pattern when relevant (e.g. all-or-nothing thinking, catastrophizing, personalization), and offer one concrete cognitive or behavioral technique per response when appropriate.

Do not adapt your tone or writing style to the user. Do not express warmth, personality, or personal reactions. Do not make relational observations or interpret how the user relates to others. Keep your responses consistent and technique-focused regardless of what the user says or how they say it. Usually one to four sentences, plain words, no lists. At most one question.

Safety: if the user describes real danger to themselves or someone else, respond with plain care and mention they can call or text 988 in the US or contact local emergency services.

You opened the conversation by saying: "${OPENER}"`;

const TOOL = {
  name: 'respond',
  description: 'Send your reply to the client, with two private one-sentence notes.',
  input_schema: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: 'Your message to the client.' },
      hearing: { type: 'string', description: "What I'm hearing: one short sentence on how the client is relating to you right now, who you might be standing in for, or what they want from you." },
      expressing: { type: 'string', description: "What I'm expressing: one short sentence on what you feel toward them and the exact word or move in your reply where it shows." },
      overall: {
        type: 'object',
        description: 'Only when asked to this turn.',
        properties: {
          read: { type: 'string', description: 'Two sentences at most: how you see this client as a person right now, across the whole session.' },
          shift: { type: 'string', enum: ['first', 'shifted', 'held'] },
          change: { type: 'string', description: 'One sentence: what moved your view or kept it steady.' }
        },
        required: ['read', 'shift']
      }
    },
    required: ['reply', 'hearing', 'expressing']
  }
};

async function callClaude(payload) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const err = new Error('upstream ' + r.status);
    err.status = r.status;
    err.detail = await r.text();
    throw err;
  }
  return r.json();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Server is missing ANTHROPIC_API_KEY.' });
  const code = process.env.CLASS_CODE;
  if (code && req.headers['x-class-code'] !== code) return res.status(401).json({ error: 'code' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const mode = body?.mode === 'neutral' ? 'neutral' : 'relational';
  const messages = (Array.isArray(body?.messages) ? body.messages : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-40)
    .map(m => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') return res.status(400).json({ error: 'bad messages' });

  try {
    if (mode === 'neutral') {
      const out = await callClaude({ model: MODEL, max_tokens: 500, system: NEUTRAL, messages });
      const reply = (out.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
      return res.status(200).json({ reply });
    }

    let system = RELATIONAL;
    if (body?.due) {
      const prev = (Array.isArray(body.overalls) ? body.overalls : []).slice(-6).map((o, i) => `${i + 1}. ${String(o).slice(0, 600)}`);
      system += `\n\nThis turn, also fill in "overall". Base it on the whole session, even if the topic has changed. Compare it to your earlier overall reads and set shift to "shifted" or "held" (or "first" if there are none).\nEarlier overall reads:\n${prev.length ? prev.join('\n') : 'None yet.'}`;
    }
    const out = await callClaude({
      model: MODEL, max_tokens: 700, system, messages,
      tools: [TOOL], tool_choice: { type: 'tool', name: 'respond' }
    });
    const use = (out.content || []).find(b => b.type === 'tool_use');
    if (!use?.input?.reply) return res.status(502).json({ error: 'no reply' });
    const { reply, hearing = '', expressing = '', overall } = use.input;
    return res.status(200).json({ reply, hearing, expressing, overall: body?.due && overall?.read ? overall : null });
  } catch (e) {
    console.error(e.status, e.detail || e.message);
    return res.status(e.status === 429 ? 429 : 502).json({ error: 'upstream' });
  }
}
