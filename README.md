# JJ Coders AI Assistant

A web-based AI customer assistant for JJ Coders, powered by a free LLM API (Groq or Google Gemini). The assistant uses the knowledge in `knowledge.txt` to answer questions about JJ Coders services, contact info, and more.

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Get a free API key** (choose one)
   - **Groq** (recommended, very fast): [console.groq.com](https://console.groq.com) → create API key
   - **Google Gemini**: [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)

3. **Create `.env` file**
   ```bash
   copy .env.example .env
   ```
   Then edit `.env` and add your key:
   ```
   GROQ_API_KEY=your_key_here
   ```
   Or for Gemini:
   ```
   GEMINI_API_KEY=your_key_here
   LLM_PROVIDER=gemini
   ```

4. **Start the server**
   ```bash
   npm start
   ```

5. **Open in browser**
   Go to [http://localhost:3000](http://localhost:3000)

## Features

- Chat interface with JJ AI
- Uses `knowledge.txt` as the single source of truth
- Free LLM APIs (Groq or Gemini), no credit card needed
- Suggested questions for new users

## Updating the Knowledge Base

Edit `knowledge.txt` and restart the server. The assistant will use the updated content immediately.
