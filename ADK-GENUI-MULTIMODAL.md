# Google ADK, Antigravity, generative UI, multimodal — verdict

Checked 2026-12-22. First principles + inversion: what breaks Starfall's
laws (Cloudflare Free 10 ms CPU, quota split, calm UI, memory-first,
no fallback, weak phones) if adopted whole?

## Runtimes: rejected, patterns adopted

- **Google ADK (TypeScript)** — code-first agent framework, tools,
  sessions, multi-agent graphs, MCP, A2A. Requires Node 20.19+; a
  Worker is not Node and has 10 ms CPU. Adopting it means a second
  runtime, pooled quota, and a rewrite of a working dispatcher.
  Negative ROI. Its good ideas (typed tools, sessions, evals,
  callbacks/policies) already exist here in lighter form.
- **Antigravity SDK** — Python library embedding the Antigravity
  agent loop as a local process (Go harness binary), built-in file/
  shell/image tools, policies, hooks, multimodal `Content` parts,
  tool-returned media. A local Python process cannot run in a
  per-user Cloudflare home. Negative ROI as a runtime; its
  `Content` part shape and tool-media return are the pattern worth
  taking.
- **CopilotKit / AG-UI** — integration layer + chat surface. Starfall
  already has its calm surface; importing a chat kit adds bundle,
  duplicate state, and design drift. Rejected.

## Adopted: A2UI-pattern generative UI

Google A2UI 1.0 (Nov 2026) is the right shape: the agent sends
declarative data from a fixed catalog, the app renders with its own
components, no executable code crosses the trust boundary.

Starfall's bare-minimum catalog (`api/_genui.ts`, one sanitizer for
server + client): one card — title, one calm body line, up to 6
label/value rows, up to 4 actions. Primary first, one only. The model
can never mint a destructive action, HTML, or a non-https link.
An action tap sends its prompt as the person's own words through the
normal typed/live routing; nothing auto-runs. The model is instructed
to use a card only when a choice/comparison/confirmation is clearer
as a card than as sentences — ordinary answers stay plain text, so
the surface stays quiet.

Trigger to grow: real replies that need forms/sliders/tabs. Then add
catalog entries one at a time, Shade-DS rendered, never raw HTML.

## Adopted: true multimodal input

Before: images rode the typed/Live lanes, but audio and documents
were accepted and then honestly not read; video was rejected.

Now (`api/_media.ts` + `src/attachments.ts`): audio, video, and PDF
attachments ride the typed lane as bounded inline parts to the
person's own Gemini key — allowlisted mime types, max 4 parts,
~4.5 MB per file, ~9 MB total, validated again server-side. Word
docs stay unread (plain note). Live voice still takes image frames
only; media attached during a Live session is labelled as typed-lane
only, never faked as heard. The ChatGPT lane answers text/images;
media there gets a plain limit error, no silent fallback.

## Adopted: multimodal output (2026-12-22, Shifat asked)

Output is voice + text + card + media. One bounded catalog
(`api/_output.ts`, shared server + client): image, video, audio,
file — at most 4 per message, ~2.2 MB total data, https-only links
(no credentials), strict data mime allowlist (no SVG/script),
never autoplay. MCP tool content (image/audio/resource/
resource_link, screenshot JSON) returns INTO chat on typed and
voice lanes; the cloud-browser screenshot renders instead of
being dropped. Generative cards may carry one https media item;
the model can never mint a data URL. Base64 never goes back to
the model — it hears "shown in chat" in words. Thread sync keeps
meta only (bytes stay in session, like attachment previews), so
past chats show what was shown without bloating the vault.
Image *generation* is still not added: quota + surface, trigger
is a real ask text/card/tool media cannot answer.

## Cost / limits

$0. No new dependency, no new runtime, no pooled quota. Media uses
the person's own model quota, same as images already did. Card JSON
adds a few hundred tokens only on replies that use one.
