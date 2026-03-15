require("dotenv").config();
import express from 'express';
import Groq from 'groq-sdk';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { config } from 'dotenv';

config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// --- RAG: chunk and index knowledge ---
const CONTACT_CHUNK = `CONTACT INFORMATION
Website: https://jjcoders.web.app
Divisions: Build - https://jjcoders.web.app/build.html | Automate - https://jjcoders.web.app/automate.html | JJ Labs - https://jjcoders.web.app/labs.html
Email: jjcoders@outlook.com
WhatsApp: +91 9446071043 or +91 9562967075 (chat only, preferred over email).`;

const STOP_WORDS = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must', 'can', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'or', 'and', 'but', 'if', 'then', 'than', 'so', 'that', 'this', 'it', 'its']);

function tokenize(text) {
  return [...new Set(
    (text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !STOP_WORDS.has(w))
  )];
}

function chunkKnowledge(raw) {
  const chunks = [];
  const sections = raw.split(/\n##\s+/);
  for (let i = 0; i < sections.length; i++) {
    let section = sections[i].trim();
    if (!section) continue;
    if (!section.startsWith('#')) section = '## ' + section;
    if (section.includes('60. FAQ') || section.includes('FAQ —')) {
      const faqBlock = section;
      const parts = faqBlock.split(/(?=\n\d+\.\s+Q:)/);
      let acc = '';
      for (const p of parts) {
        if (acc.length + p.length > 2400) {
          if (acc.trim()) chunks.push({ text: acc.trim(), words: tokenize(acc) });
          acc = p.trim();
        } else {
          acc += (acc ? '\n' : '') + p.trim();
        }
      }
      if (acc.trim()) chunks.push({ text: acc.trim(), words: tokenize(acc) });
    } else {
      if (section.length > 2800) {
        const parts = section.match(/[\s\S]{1,2800}(?=\s|$)/g) || [section];
        parts.forEach(p => chunks.push({ text: p.trim(), words: tokenize(p) }));
      } else {
        chunks.push({ text: section, words: tokenize(section) });
      }
    }
  }
  return chunks;
}

function retrieveChunks(chunks, query, topK = 6, maxTotalChars = 12000) {
  const qWords = tokenize(query);
  const scored = chunks.map(c => ({
    ...c,
    score: qWords.filter(w => c.words.includes(w)).length +
           (qWords.length ? qWords.filter(w => c.text.toLowerCase().includes(w)).length * 0.5 : 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  const selected = [];
  let total = 0;
  for (const c of scored) {
    if (selected.length >= topK || total + c.text.length > maxTotalChars) break;
    selected.push(c.text);
    total += c.text.length;
  }
  return selected;
}

let knowledgeChunks = [];
try {
  const raw = readFileSync(join(__dirname, 'knowledge.txt'), 'utf-8');
  knowledgeChunks = chunkKnowledge(raw);
} catch (err) {
  console.warn('Could not load knowledge.txt:', err.message);
}

function buildSystemPrompt(retrievedChunks) {
  const knowledgeBlock = [CONTACT_CHUNK, ...retrievedChunks].join('\n\n---\n\n');
  return `You are JJ AI — the virtual assistant for JJ Coders. Use ONLY the following company information to answer. Be warm, approachable, and technically confident. Keep replies concise. If the answer is not in the text below, say so and guide the user to: https://jjcoders.web.app or WhatsApp +91 9446071043 (chat only).

COMPANY KNOWLEDGE:
---
${knowledgeBlock}
---`;
}

async function chatWithGroq(messages, systemPrompt) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY not set. Get a free key at https://console.groq.com');
  }
  const groq = new Groq({ apiKey });
  const response = await groq.chat.completions.create({
    model: 'llama-3.1-8b-instant',
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages,
    ],
    temperature: 0.5,
    max_tokens: 1024,
  });
  return response.choices[0]?.message?.content || 'Sorry, I could not generate a response.';
}

app.post('/api/chat', async (req, res) => {
  try {
    const { messages, stream: wantStream } = req.body;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array is required' });
    }

    const lastUser = messages.filter(m => m.role === 'user').pop();
    const query = (lastUser && lastUser.content) || '';
    const searchQuery = query.trim() || 'JJ Coders overview contact services';
    const retrieved = retrieveChunks(knowledgeChunks, searchQuery, 6, 10000);
    const systemPrompt = buildSystemPrompt(retrieved);

    if (wantStream) {
      return streamChat(res, messages, systemPrompt);
    }

    const reply = await chatWithGroq(messages, systemPrompt);
    res.json({ reply });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({
      error: err.message || 'Failed to get AI response',
    });
  }
});

async function streamChat(res, messages, systemPrompt) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GROQ_API_KEY not set' });
  }
  const groq = new Groq({ apiKey });
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const stream = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages,
      ],
      temperature: 0.5,
      max_tokens: 1024,
      stream: true,
    });

    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        res.write(`data: ${JSON.stringify({ content: delta })}\n\n`);
        res.flush?.();
      }
    }
    res.write('data: [DONE]\n\n');
  } catch (err) {
    console.error('Stream error:', err);
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
  }
  res.end();
}

app.get('/', (req, res) => {
  res.sendFile(join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`JJ Coders Assistant running at http://localhost:${PORT}`);
  if (!process.env.GROQ_API_KEY) {
    console.warn('\n⚠️  Set GROQ_API_KEY in .env (free key at https://console.groq.com)');
  } else {
    console.log('RAG: using Groq with retrieved knowledge chunks');
  }
});
