# Lint rules

The rules `scripts/design-check.mts lint` checks, with the fix each one points to. The same ids and tiers are in `scripts/design-rules.mts`; `tests/design-check.test.mts` compares the two, so a rule is added or removed in both places.

## Tiers

| Tier | Meaning | Blocks? |
| --- | --- | --- |
| `floor` | Almost never a false alarm; the screen is wrong or unreadable. | Always. No exception is possible. |
| `reflex` | The value a model falls into when nobody decided. It can be a real choice, so the project may overrule it on the record. | Yes, unless the project's `DESIGN.md` lists an exception for the rule id with a reason (below). |
| `finish` | Polish for the review. | Never. |

Exit codes of `lint`: 0 when nothing blocks, 1 when a `floor` finding or an unexcused `reflex` finding is left, 2 for bad input.

## Exceptions

An exception is one line under `## Exceptions` in `DESIGN.md`: `- <rule id>: <the reason>`. The reason is at least 8 characters and says why this project needs the thing the rule flags. `lint --design DESIGN.md` reads the list, and `design-check doc` rejects an unknown rule id, an exception with no reason and an exception for a `floor` or `finish` rule. A reason is read in the review: "the client wants it" is not one; "the shop's own slogan" is.

## The rules

| Rule | Tier | Flags | Fix |
| --- | --- | --- | --- |
| `gradient-text` | floor | Text filled with a gradient: `background-clip: text` next to a gradient, or `bg-clip-text` with `bg-gradient-*` / `bg-linear-*`. | Set the text in one token color; put emphasis in weight or size. |
| `lorem-ipsum` | floor | Lorem ipsum filler: "lorem ipsum", "dolor sit amet", "consectetur adipiscing". | Write the real copy, or the closest honest draft of it, and mark the draft in the brief. |
| `low-contrast-text` | floor | A `color` and a `background-color` (or a solid `background`) in one CSS rule whose WCAG contrast is below 4.5:1. | Darken the text or lighten the surface until the pair reaches 4.5:1; `design-check doc` computes the ratio. |
| `default-indigo-primary` | reflex | The framework default indigo or violet: Tailwind `indigo-`, `violet-` or `purple-` 400 to 700 in a color class, or the default hex or oklch values of those shades. | Use the primary color of `DESIGN.md` through its token. |
| `placeholder-names` | reflex | Placeholder people, companies and numbers: John Doe, Jane Smith, Acme Inc, foo bar, 555 phone numbers, 홍길동, 山田太郎. | Use the real name or leave the slot out of the design. |
| `raw-color` | reflex | A color value written in place: a hex, `rgb()`, `hsl()` or `oklch()` in a CSS declaration that is not a custom property, a Tailwind arbitrary color such as `bg-[#123456]`, or a color in a style object. Token files (`tokens.css`, `theme.css`, `colors.css`, `variables.css`) are not scanned for it. | Declare the color once as a token (a custom property or a theme entry) and use the token. |
| `identical-card-row` | reflex | Three or more sibling elements in a row with the same tag and the same class string of at least three classes, one of them `rounded`, `shadow`, `border` or `card`. | Give the row a hierarchy: one wide item, different sizes, or a list instead of cards. |
| `eyebrow-labels` | reflex | A small uppercase, wide-tracked label directly above at least three headings, and above at least half of them. | Drop the labels, or keep one where a section needs a category. |
| `uniform-entrance-animation` | reflex | The same entrance animation (`animate-fade-in-up`, `data-aos="fade-up"`, `initial={{ opacity: 0 ...` and the like) on four or more elements of a file. | Animate the one place the brief names as the bold move. |
| `glassmorphism` | reflex | `backdrop-blur` over a translucent fill (`bg-white/10`), or `backdrop-filter: blur()` over a background with alpha below 0.6. | Use an opaque surface and a border. |
| `check-circle-marker` | reflex | Three or more `<li>` that start with a check-in-a-circle icon (`CheckCircle`, `CircleCheck`, `BadgeCheck` and similar). | Use a plain list marker, or a number where the order matters. |
| `steps-not-sequence` | reflex | Three or more step labels (`01`, `02`, `Step 3`) that do not count 1, 2, 3 in order. | Fix the numbering, or remove the numbers where the order does not matter. |
| `font-count` | reflex | More than two typefaces across the scanned files: the first family of each `font-family`, Google Fonts URLs, `next/font/google` imports and Tailwind `font-['...']` classes. System and generic families do not count. | Keep the two typefaces of `DESIGN.md`. |
| `stock-copy-en` | reflex | Stock marketing phrases in English copy ("unleash the power", "seamless experience", "game-changer", "take it to the next level", "all-in-one platform", "cutting-edge", "elevate your"). | Say what the product does, with a number or a noun the reader can check. |
| `stock-copy-ko` | reflex | Stock marketing phrases in Korean copy ("혁신적인 솔루션", "차원이 다른", "한 단계 도약", "새로운 경험을 선사", "무한한 가능성", "원스톱 솔루션"). | Say what the product does, in the words the user would use. |
| `stock-copy-ja` | reflex | Stock marketing phrases in Japanese copy ("革新的なソリューション", "次のレベルへ", "シームレスな体験", "無限の可能性", "ワンストップ", "最先端の技術"). | Say what the product does, in the words the user would use. |
| `emoji-icons` | finish | An emoji used as an icon (a rocket, sparkles, a lightning bolt, a fire, a light bulb, a target) in text. | Use a real icon from the project's set, or none. |
| `center-everything` | finish | Six or more elements of a file with centered text. | Align body text to the start; center a title or two on purpose. |
| `pure-black` | finish | Pure black (`#000`, `black`, `text-black`) as a text color. | Use the ink token, a near-black with the palette's tint. |

## What the rules cannot see

`lint` reads class strings, markup text and CSS declarations. It does not run the page, so it misses styles built at run time, cards rendered by a `.map()` from one template, colors that arrive through `var()` (it cannot compute their contrast), and Tailwind color classes (it does not know their values, so `low-contrast-text` reads CSS declarations only). The review stage covers those with screenshots, the accessibility check and the reviewer's rubric (`references/rubric.md`).
