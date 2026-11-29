# Relay Support Desk

Relay is a fullstack customer support assessment prototype. It uses React, a Node SSE endpoint, SQLite-backed policy vectors and session state, and a bounded tool workflow. All accounts, invoices, refunds, and tickets are simulated.

## Run locally

Use Node 22.13 or newer.

```sh
npm ci
npm test
npm run build
npm start
```

Open http://localhost:3000. Copy `.env.example` to `.env` to change configuration. The optional OpenAI planner classifies intent using recent history. Without credentials the app uses local matching, and with credentials a conflicting classification triggers escalation. Set both token rates to show an estimated USD cost. Browser speech usage is outside that calculation.

## Architecture and trade-offs

- **Client.** A POST returns SSE events for tool starts, completions, failures, answer deltas, and metrics. Each request has a client-generated turn ID. Chat and voice share the endpoint and the session cookie. The local answers stream as policy-backed text segments.
- **Voice.** Browser speech recognition produces interim and final transcripts. Web Audio samples the microphone for waveform feedback. Speech synthesis reads the completed answer. New speech cancels playback and any pending turn, and the Interrupt button provides a manual control. Use a supported Chrome or Edge configuration on localhost or HTTPS. Browser support, speech service availability, and echo cancellation affect results. The selected browser may use its own network speech service.
- **Retrieval.** The sample corpus uses one independently actionable policy section per chunk. Each embeds as a sparse binary term vector using curated policy vocabulary. SQLite stores the vectors and tier metadata. The backend filters by tier before exact cosine scoring. This is a compact, dependency-free approach for a tiny corpus. It has limited semantic recall and scans the filtered rows. An indexed vector engine with dense embeddings would scale to a larger corpus.
- **Guardrails.** The store requires cosine similarity of at least 0.24 and a lead of at least 0.08 over the second match. These are demo heuristics. A failed check creates a structured ticket. An explicit refund request also needs one dollar amount, an active contract, a tier-specific cap, and an invoice that was not already refunded. The optional planner cannot authorize an action or invent a policy.
- **State and recovery.** SQLite retains recent turns, tickets, and refund records. A session/account boundary keeps mock profiles independent. A per-session lock serializes active requests, completed turns replay by ID, and a unique invoice constraint handles refund retries. Model timeouts and rate limits fall back to local matching. Billing failures create tickets. Interrupting playback or a request does not undo a refund already committed. The process uses in-memory rate limiting and assumes a single replica.
- **Hosting.** Netlify publishes the Vite build and routes `/api/message` and `/api/health` to a Function on the same origin. It initializes a read-only policy index in SQLite memory and persists operational state in strongly consistent Netlify Blobs. Conditional writes protect refunds from duplicate execution and preserve recent turns across overlapping invocations. Netlify retains the latest 64 completed turns per session and account for replay, using the latest six for context. The alternate Render Blueprint uses local SQLite and can use a persistent disk through `DATABASE_PATH`.

## Deploy from GitHub on Netlify

In Netlify, choose **Add new project → Import an existing project → GitHub**. Authorize access to `Rishab-Kumar09/loopp-support-agent`, select `main`, and deploy. Leave the base directory at the repository root. Netlify reads the build command, publish directory, and Functions configuration from `netlify.toml`.

The default deployment needs no secrets. For the optional planner, set `OPENAI_API_KEY` and the desired model and usage rates in the Functions environment. Check `/api/health` and then send “What is my refund limit?” in the deployed UI to check streaming and policy retrieval.

## Walkthrough outline

1. **0:00–0:50** Open Observability. Ask “What is my refund limit?” as Pro and inspect the policy score and account checks.
2. **0:50–1:35** Send “Issue a $20 refund.” Show verification, policy search, the mock refund, and its trace. Ask an unrelated question to show the escalation ticket.
3. **1:35–2:40** Enable Voice and ask how to reset a password. Show the waveform and interim transcript, then interrupt the spoken answer and ask a follow-up. Use headphones for clearer barge-in.
4. **2:40–3:30** Switch to Starter and simulate a model timeout. Ask about the refund limit and show local fallback. Simulate a billing tool failure with “Issue a $10 refund” and show the handoff.
5. **3:30–4:20** Show `server/store.js` for chunk vectors and tier filtering, then `server/agent.js` for score and action checks.
