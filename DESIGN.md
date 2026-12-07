# ShoaibNLP design system

Neutral, content-first UI for a personal AI chat, in light and dark. The dark tokens are derived from a Grok-style extraction the owner supplied (2026-12-02); the light tokens mirror them. Brand, name and logo stay ShoaibNLP's own.

All tokens live in `client/src/index.css`: light values on `:root`, dark values under `prefers-color-scheme: dark` (unless the user picked Light) and `[data-theme="dark"]`. The sidebar's System / Light / Dark switch sets `data-theme`, and an inline script in `index.html` applies it before first paint. Components must use tokens, never raw values.

### Icons and logos
- **Interface icons:** Lucide (`lucide-react`), 1.75 stroke, 16 or 18px, exported only from `components/Icons.jsx`.
- **Provider logos:** LobeHub static SVGs (`@lobehub/icons-static-svg`, MIT), inlined. Mono logos use `currentColor` so they follow the theme; Gemini, Mistral and DeepSeek use their colour versions. Always shown next to the provider's name, never alone.
- **App logo:** ShoaibNLP's own mark: a bold command slash (the `/` that invokes skills) with a four-point spark (intelligence), white on a #111 rounded tile (rx 112 on 512). In the app (`AppLogo`) the tile follows the text colour, so it inverts in dark mode; `public/favicon.svg` does the same through `prefers-color-scheme`. Source files and PNGs (16 to 2048 px, icon and lockup) are in `logos/export/`.

## Foundations

### Type
- Family: `--font-stack` = Geist, system-ui, -apple-system, Segoe UI, sans-serif. Geist stands in for X-VF, which is proprietary and must not be shipped.
- Base: `--font-size-lg` 15px, `--font-weight-base` 425, `--line-height-base` 24px.
- Scale: `--font-size-xs` 12, `sm` 13, `md` 14, `lg` 15, `xl` 16, `2xl` 28 (px).
- Strong weight: `--font-weight-strong` 560, for titles, labels and buttons.

### Color
Light values: text primary #1b1b1b, secondary at 68% (5.7:1 or better), tertiary #111 (send fill) with inverse #fcfcfc, surfaces #fff and #f4f4f2, rings at black 10%, focus #0a6fe0, danger #c62828, success #12723a. Dark values:

| Token | Value | Use |
|---|---|---|
| `--color-text-primary` | rgb(230 229 227) | Body text, titles |
| `--color-text-secondary` | primary at 64.7% | Labels, meta, placeholders (6.5:1 or better) |
| `--color-text-tertiary` | #fcfcfc | Send button fill, caret, working dot |
| `--color-text-inverse` | #1b1b1b | Text and icons on tertiary |
| `--color-surface-base` | #000000 | Page, sidebar |
| `--color-surface-strong` | #191919 | Composer, user bubble, active chat, drawer |
| `--color-surface-hover` / `-active` | white 6% / 10% | Hover and press fills |
| `--color-border-default` | #383838 | Scrollbars |
| `--color-border-muted` | white 12% | Sidebar divider |
| `--color-focus-ring` | rgb(16 132 254 / .8) | Focus ring (5.7:1 on base) |
| `--color-danger` (+ `-border`, `-surface`) | #f87171 | Errors, delete confirm, offline |
| `--color-success` | #4ade80 | Ready, copied |

### Space, radius, shadow, motion
- Space: `--space-1` 4, `2` 12, `3` 13, `4` 14, `5` 16, `6` 24, `7` 33.67, `8` 40 (px). Use 1, 2, 5, 6, 8 by default.
- Radius: `xs` 4, `sm` 8, `md` 10, `lg` 12, `xl` 16, `pill` 999.
- Shadow: `--shadow-1` lifts the composer and the drawer. `--shadow-2` is a 1px white 15% ring and stands in for borders on pills, bubbles and suggestions. `--shadow-3` is reserved for popovers.
- Motion: `--motion-duration-instant` 120ms (press), `--motion-duration-fast` 150ms (hover, fades). Documented exceptions: the drawer at `--motion-duration-sheet` 280ms, and the reply entrance at 240ms.

## Components

Every interactive component must have default, hover (gated to fine pointers), focus-visible (`--focus-ring`), active (scale 0.94 to 0.98 plus the active fill), and disabled states. Where a component can load or fail, those states are listed too.

- **Sidebar**: base surface with a muted divider. New chat is a pill with a ring. Chat rows are a 14px secondary label; the active row has the strong surface and primary text. Delete is a trash icon (always visible on touch) that turns into a red "Delete" confirm, which ignores clicks in its first 400ms. Empty state: "Your chats will be kept here, on this device." Long titles truncate with an ellipsis.
- **Drawer (≤820px)**: strong surface with `--shadow-1` and a 60% black scrim. Escape and the scrim close it. Focus moves to Close on open and back to the menu button on close, and the page behind it is inert.
- **Model picker** (top bar): a ring pill with the provider logo, model name, status dot and chevron. Ready is a green dot with a label for screen readers only. Working (breathing dot), Offline (red), Set up a provider and Connecting show their label. It opens a panel: providers on the left (logo, name, a key icon if not set up, a red alert icon if the list failed), then search, refresh and the model list on the right (name plus id, with a check on the current one). It renders at most 150 rows; search narrows the rest. Escape and an outside click close it, focus goes to search on open and back to the trigger on close. Under 820px the panel spans the screen, the providers become a horizontal strip, and rows are at least 44px. Unconfigured providers show "Add KEY to server/.env, then restart the server" and disable their rows.
- **Theme switch** (sidebar footer): a three-option radio group (System, Light, Dark) with Lucide icons, 28px (40px on phones).
- **Setup state**: with no provider ready, the empty state says so and shows a ring note with the `.env` instructions. Suggestions and the composer are disabled, and the placeholder reads "Choose a model to start".
- **User bubble**: strong surface with a ring, 16px radius with a 4px tail corner. Text wraps and keeps line breaks.
- **Reply**: plain text at the base size, at most 70ch wide. The meta line shows the provider logo and model name, the time in seconds, and Copy (Copy, Copied, or "Couldn't copy" when the clipboard is refused).
- **Working state**: before the first token, a strong-surface block shows the provider logo and "Waiting for <model>". Its 1px secondary outline draws around it as real seconds pass, with the exact seconds beside it, and it is announced as status.
- **Streaming reply**: text appears as it arrives, with a blinking block caret at the end (static with reduced motion). Text and tool steps keep their order. The list follows the stream unless you have scrolled up more than 200px.
- **Tool steps**: a strong-surface card with a ring, between text segments. Its summary reads "Working…" or "Used N tools · M failed", with a chevron. Each step has a Lucide icon per tool, a plain-language label ("Searching Wikipedia for …"), and a spinner, a green check or a red X. A "Result" or "Why it failed" disclosure shows a monospace preview, up to 600 characters. Steps are open while streaming and collapsed once saved. A screen-reader live region announces each step label.
- **Notices**: small secondary lines with an info icon, for example "Stopped.", a model that can't use tools, or a reply cut off at the length limit.
- **Composer actions**: a Tools toggle pill (wrench icon, pressed when on, remembered) whose tooltip lists the available tools, and Send, which becomes a filled Stop square while a reply streams. The hint line shows "Tools on/off".
- **Error**: a danger border on a danger tint, the message, and a "Try again" ring button on the last failure only.
- **Suggestions**: ring rows at least 44px tall, in secondary text that becomes primary on hover with an arrow sliding in.
- **Composer**: strong surface with ring and `--shadow-1`, and the focus ring when focused. The textarea grows up to 12rem. Enter sends, Shift+Enter adds a new line, and IME composition is respected. Send is a tertiary circle with an inverse icon at 25% opacity when disabled (empty box or waiting).

## Accessibility (testable)
- Body and secondary text must be at least 4.5:1 on their surface. Current minimum: 6.5:1.
- Every focusable element must show `--focus-ring` on `:focus-visible`.
- Touch targets must be at least 44px at ≤820px.
- Status must not rely on color alone: the label is present for screen readers and visible when offline.
- `prefers-reduced-motion` turns entrances into fades and removes press scaling and the breathing dot.

## Don't
- Raw hex or px values in components (add a token instead).
- Low-contrast text, or hidden focus.
- Ambiguous labels: buttons name their action ("Send message", "Try again", "Delete “title”").
- Grok's name, logo, or the X-VF font as ShoaibNLP's own branding. The xAI logo appears only to identify that provider in the picker.
- Provider logos without the provider's name next to them.

## QA checklist
- [ ] Build passes; `node client/src/sessions.check.js`, `npm run check` and `npm test` (server running) pass.
- [ ] Empty, setup, waiting, reply, error and offline states render, in light and in dark.
- [ ] Picker: open, search, switch provider, pick, Escape; a 400-model list stays responsive.
- [ ] Keyboard only: send, open chats, delete with confirm, close the drawer with Escape.
- [ ] 390px width: drawer, 44px targets, composer above the home indicator.

## Additions: settings, skills, plugins (2026-12-02)

- **Settings dialog** (sidebar → Settings, or "Open Settings" from the setup note and picker): a native `<dialog>` that traps focus and closes on Escape, full-screen under 820px. Tabs (Providers, Tools, Skills, Plugins) sit in a left rail, or a horizontal strip on phones.
  - **Rows:** ring cards with an icon or logo, a name, a status line (green when connected, with a masked key `••••1234`) and actions. A key form opens inline with a password field, a "Get a key" link and Connect, which shows a spinner while it checks. Errors appear in danger text under the form.
  - **Switch:** a pill track 36×22 (44×26 on phones) that turns green when on; the thumb slides 150ms ease-out.
  - **Buttons:** `.btn` is a ring pill, `.btn-primary` is a tertiary fill with inverse text, and `.btn-ghost` is icon-only. All are 34px tall (44px on phones).
- **Starter suggestions:** each has a 28px icon tile (Lucide, one per prompt) followed by the text. Four are drawn from a pool of 12; prompts that need tools appear only while Tools is on, and "More ideas" (shuffle icon) deals a new set.
- **Slash menu:** typing `/` at the start of the composer opens a ring card above it listing matching skills (book icon, `/name`, description). Click or Tab completes it.
- **Provider logos:** Together, Fireworks, Cerebras and Perplexity use their colour logos; custom endpoints use the Lucide server icon.

## Additions: Create studio (2026-12-02)

- **Mode switch:** sidebar, above New chat. A two-segment pill (Chat with a speech-bubble icon, Create with a wand); the selected segment has the active fill.
- **Create tabs:** Image, Video, Audio and 3D as a pill group, with Lucide icons (image, clapperboard, audio lines, box). The selected tab uses the tertiary fill with inverse text, the strongest selection in the app, because it switches the whole studio.
- **Form:** a strong-surface card with a ring. It has Provider and Model selects (a datalist input for fal and Replicate, which accept any model id), the prompt, then options (shape, count, seconds, voice, length, input image) and a full-width primary Generate button. Without a key, a setup note offers "Add key", which opens the right Settings tab.
- **Gallery cards:** a media area (image, video player, audio player or 3D viewer) above a meta row with a type icon tile, the prompt, the provider logo, the model and seconds taken, and download/delete. Running cards show a spinner, the provider's status ("In queue (#3)", "Generating 40%") and a thin progress bar when a percentage is known. Failed cards show the error in danger text with Try again.
- **Picker:** the Create form reuses the chat's provider-and-model picker (logos, key flags, "Open Settings"); its panel opens to the left edge. fal and Replicate add a "Use …" row for any typed model id.
- **Keys:** media-only providers sit in Settings → Providers under "Image, video, audio and 3D", same row pattern, listing which types each covers.

## Additions: chat attachments (2026-12-03)

- **Composer:** a paperclip icon button at the left of the input row. Attachments sit above the text as 64 px image thumbnails or file chips (file icon + name), each with a small remove button. Dragging files over the composer shows the focus ring and hover fill. Errors show in danger text under the composer.
- **Sent messages:** attachments sit above the user's bubble, right-aligned. Images show up to 240 px; images that weren't saved show an image-off chip with "(not saved)".
