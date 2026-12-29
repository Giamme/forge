---
name: forge-theme
description: Make a theme for the Forge dashboard app from a description (colours for dark and light, fonts, type sizes and weights, corners, sizes, density, emphasis), check it with forge, and put it where the app offers it. Use when asked for a Forge dashboard theme, or to restyle the dashboard.
allowed-tools: [Read, Write, "Bash(forge dash theme *)"]
---

# Forge dashboard theme

A theme is one JSON file. The app (Settings, Themes) adds it from its themes folder, and the person can
edit every value afterwards. You write the file, forge checks it, and forge copies it into place.

## Steps

1. Read the schema: `forge dash theme schema`. It lists every value a theme may set: the colour tokens
   (with what each colours, and Forge's dark and light values), the shared tokens (faces, every type
   style's size, weight, line height, tracking, face and case, the workbench's sizes, corners, spacing,
   shadows, and the emphasis choices), each with its kind, default, bounds or options, and the
   contrast pairs. Do not guess a token's name: only the schema's exist.
2. Settle the look with the person if their description leaves it open: light and dark mood, accent
   colour, round or square, compact or roomy, which parts should stand out.
3. Write the file, for example `<name>.forge-theme.json`, shaped like the schema's `file`:
   `forge_dash_theme` (the schema's version), `name`, `about` (one sentence), `dark`, `light`, `shared`.
   - Set both modes. At least the surfaces (desk, module, module-2, panel-head, key, key-hover,
     field), the text (ink-strong, ink, ink-2, muted), the lines (rule, rule-2) and the accent (route,
     route-ink, plate, plate-ink).
   - Lamps keep their meaning in every theme: lamp-green done, lamp-amber running, lamp-red failed.
   - A theme is more than colour: use `shared` for the type scale (titles, labels, details), the
     corners, the sizes (rows, keys, panel heads), the density (`space-1`, 3 to 6 px) and the
     emphasis (primary key, shown tab, panels, lamps).
   - Fonts: ones a computer has (system-ui, Georgia, Menlo…), or a named font with a system fallback.
   - No value may hold `;` `{` `}` `<` `>` or a backslash.
4. Check it: `forge dash theme check <file>`. Fix every problem, and every contrast warning (text must
   read at 4.5:1 on its ground), then check again until it reports a theme the app takes.
5. Add it: `forge dash theme add <file>`. Tell the person to open Settings, Themes, where the file
   shows under "In the themes folder" with an Add key; adding the file again later updates the theme.

`forge dash theme check --json <file>` gives the results as JSON; exit code 5 means problems.
