# Countertransference Session

Two chatbots for a class demo: a relational therapist that works with transference and countertransference and shows its reasoning, and a neutral chatbot that doesn't.

## Files
- `index.html`: the chat page
- `api/chat.js`: server function that calls Claude. It holds both prompts and keeps your API key out of the browser.

## Deploy on Vercel
1. Push this folder to a GitHub repo, then import it in Vercel. No framework and no build step needed.
2. In Project Settings > Environment Variables, add:
   - `ANTHROPIC_API_KEY`: your key (required)
   - `CLASS_CODE`: a short passcode for the class (optional, but recommended since the link is public)
   - `MODEL`: optional, defaults to `claude-sonnet-5-5`
3. Redeploy after adding the variables.

Set a monthly spend limit for the key in the Claude Console before class.

## Editing the bots
Both prompts are at the top of `api/chat.js`: `RELATIONAL` and `NEUTRAL`.
The overall read runs on every third client message in the relational chat.
