# Appearance and themes

Customize T3 Code's theme, light/dark appearance, math rendering, motion, and custom CSS. Appearance settings are saved per device or browser.

## Switch themes and appearance

- **Web and desktop**: Open **User settings → Appearance** to choose a theme and light, dark, or system mode. Select the light or dark preview on a theme card to pair different themes with each mode.
  - Open theme picker from anywhere: `Cmd+Option+A` (macOS) or `Ctrl+Alt+A` (Windows/Linux), or **Change theme** in the command palette.
  - Cycle System / Light / Dark: `Cmd+Option+Shift+A` (macOS) or `Ctrl+Alt+Shift+A` (Windows/Linux), or **Change appearance** in the command palette.
- **Mobile**: Open **User settings → Appearance**. Mobile uses its own themes and text/code/terminal preferences and does not follow environment themes.
  - On Android 12+, **Material You** pulls colors from your wallpaper (configurable separately for light and dark), and **Material You Layout** controls Material You shapes and spacing independently of the theme.

To replace the desktop interface with your own build or try live edits, see [Custom frontends on desktop](./custom-frontends.md).

## Composer context

Git-backed projects show branch and worktree controls below the composer before the first message. Turn on **User settings → Appearance → Composer context** (web and desktop) to keep those controls visible after the thread starts.

## Math

Turn on **User settings → Appearance → Render math** (per device) to render LaTeX in agent replies and Markdown previews on web, desktop, and mobile.

- Supports `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and fenced `math` blocks outside of code.
- Currency like `$5 and $10` stays plain text; use `\$` to escape other literal dollar signs.
- Copying a formula or exporting a table preserves the raw TeX. The composer and sent prompts do not typeset math.

## Motion

Sidebars, the right panel, and the terminal drawer open immediately by default. Adjust **User settings → Appearance → Panel animations** (0–400 ms) to enable transitions, unless OS reduced motion is enabled.

## Custom themes

On web and desktop, choose **Create theme** in **User settings → Appearance** to edit a palette, import a T3 Code or VS Code theme, or export your theme as JSON. An imported VS Code theme also colors code with its syntax colors.

### Custom CSS

Open **Custom CSS** in the theme editor for styling beyond palette colors. Custom CSS is saved with the theme and included in exports.

- Use `.dark` or `:root:not(.dark)` to target one appearance.
- Target `data-slot` and other `data-` attributes (such as `[data-chat-header]` or `[data-slot="button"]`) rather than class names, which change between releases.
- External resource loading (`@import`, `image-set()`, and non-`data:`/`#id` `url()`) is blocked for security. Use a [background image](#background-image) for full-size images.
- **Recovery**: If custom CSS hides something you need, run `t3 theme set t3-chat` on the server or press `Cmd+Option+A` / `Ctrl+Alt+A` to switch themes.

## Ask an agent for a theme

Ask the agent in a thread to give T3 Code a new look, for example "make T3 Code look like a
late-night terminal". It does not change anything itself: it proposes a theme, which appears as a
card in the thread with its name, appearance (light or dark), colors, and whether it carries custom
CSS.

- **Preview** shows the theme in your window until you stop the preview.
- **Apply to my appearance** adds the theme to your custom themes and selects it.
- **Undo** puts back the theme, light or dark mode, and light/dark mix you had before. If you have
  picked another theme since, the card offers Apply again instead.

Applying acts only on your appearance in the browser or desktop app where you click. Everyone else
who can see the thread sees the same card and is not restyled unless they apply it themselves. Your
other devices keep their own theme. A guest link shows the card without buttons, and the mobile app
shows a line saying a theme was proposed.

What an agent can and cannot do:

- It can propose a name, light or dark, a background color and an accent color. T3 Code derives
  every other color from those two and checks that text stays readable.
- It can add custom CSS, up to 50,000 characters: animations, borders, shapes, spacing, hiding or
  moving parts of the page.
- It cannot add individual colors, cannot change the server's default theme, and cannot change
  anyone's appearance. A proposal that would be hard to read (a dark theme on a mid-grey or light
  background, or an accent that disappears on the background) is refused.

To go back at any time, use **Undo** on the card, choose another theme in **User settings → Appearance**,
or press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to open the theme picker.

### Custom CSS in a proposal

A card whose proposal carries CSS says **Includes custom CSS: it can change how anything on the
page looks, including buttons**, with its size. Read it before you click: CSS can hide, move or
relabel anything, an Approve or Deny button included. Apply only CSS you asked for, from an agent
you trust. Preview and Apply work as for colors; **Undo** removes the CSS completely.

The CSS cannot load or send anything. T3 Code refuses a proposal whose CSS uses `url()` (except an
inline `data:image` in PNG, JPEG, GIF, WebP or AVIF, or a `#id` reference), `@import`,
`@font-face`, `image-set()`, `image()`, `src`, `attr()`, `expression()`, `behavior`,
`-moz-binding`, any backslash escape, or at-rules other than `@media`, `@supports`, `@container`,
`@layer` and `@keyframes`. The server checks it when the agent proposes, and your browser checks it
again with today's rules before Preview or Apply, also for an old card.

Only a proposal made by this T3 Code server's own theme tool keeps its CSS. A card that comes from
another tool, even one with the same name, shows its colors only.

The CSS is kept only in the browser or desktop app where you applied it, with that custom theme. It
is not exported with the theme, not sent to the server, and not seen by anyone else. Choosing another
theme turns it off; choosing that theme again turns it back on. Signing out removes all custom
theme CSS from that browser.

If the CSS makes T3 Code unusable, two ways out work without seeing the page:

- Press **Cmd+Option+Shift+0** on macOS or **Ctrl+Alt+Shift+0** on Windows/Linux. It removes all
  custom theme CSS from this browser and, if a theme with CSS was showing, goes back to the theme
  you had before you first applied one. It works wherever the focus is, and cannot be rebound.
- Open T3 Code with `?safe-theme=1` at the end of its address, for example
  `https://your-server/?safe-theme=1`. It loads with no custom theme CSS and offers **Remove custom
  theme CSS**. Until you reload without it, custom CSS stays off.

## Environment themes

Environment themes come from the server serving your web app or the desktop app's local environment (or local [background service](./background-service.md) when the built-in local environment is off). Additional connections do not apply them.

Select a published theme in **User settings → Appearance** to track server updates, or **Duplicate** it for an independent editable copy.

Manage the server default from the CLI:

```bash
t3 theme set nightfall   # Set default and switch connected/reconnecting clients once
t3 theme clear           # Remove the default without changing current client themes
t3 theme show            # List the default and all published themes
```

### Publish a theme

Save an exported theme JSON into `~/.t3/userdata/themes/` on the server (or `themes/` under your custom state directory). The filename sets the theme ID (e.g. `nightfall.json` → `t3 theme set nightfall`). Avoid reserved IDs (`system`, `light`, `dark`, or built-in theme IDs).

You can also use a minimal palette format—T3 Code generates the remaining tokens:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Include an optional `css` string for [custom CSS](#custom-css). Write updates atomically (temp file + rename) so clients never read a partial file.

### Background image

Place a JPEG, PNG, or WebP file (up to 16 MB) next to a published theme file with the same base name (e.g. `nightfall.jpg` beside `nightfall.json`). Reference it in the theme's CSS:

```css
[data-workspace-area="conversation"] {
  background: var(--theme-background-image) center / cover no-repeat;
}
```

Delete the image file to remove it.
