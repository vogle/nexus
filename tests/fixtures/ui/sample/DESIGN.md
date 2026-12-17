---
name: Harbor Books
approved: 2026-12-16, by user
colors:
  paper: "#F7F4EC"
  ink: "#1A1D1F"
  primary: "#0F4C5C"
  accent: "#C8472B"
  muted: "#5E6670"
  on-primary: "#FFFFFF"
typography:
  display:
    fontFamily: Fraunces
    fontSize: 3.5rem
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  body:
    fontFamily: Source Sans 3
    fontSize: 1.0625rem
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: Source Sans 3
    fontSize: 0.875rem
    fontWeight: 600
rounded:
  sm: 2px
  md: 6px
spacing:
  sm: 8px
  md: 16px
  lg: 32px
motion:
  base:
    duration: 180ms
    timingFunction: ease-out
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
    padding: 12px
  card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
---

# Harbor Books

## Overview

A used-book shop that sells to people who read on the ferry. The page should feel like a shelf label: plain paper, dark ink, one deep teal for actions and one rust red used only for sale tags.

## Colors

- **Paper** (#F7F4EC): page background.
- **Ink** (#1A1D1F): body text and headings.
- **Primary** (#0F4C5C): buttons and links; text on it is `on-primary`.
- **Accent** (#C8472B): sale tags only.
- **Muted** (#5E6670): captions and metadata.

## Typography

Fraunces for the display line, Source Sans 3 for everything else. Two typefaces, three styles, weights 400, 600 and 600.

## Layout

An eight-point spacing scale. Text columns stay under 68 characters. The shelf grid is irregular on purpose: one wide book beside two narrow ones.

## Shapes

Small radii (2px on controls, 6px on cards); no pill shapes.

## Motion

One duration (180ms, ease-out) for hover and focus changes. Nothing animates on scroll.

## Components

- **Buttons**: `button-primary` only; one per screen.
- **Cards**: a book card is paper on paper, separated by a 1px border in muted.

## Do's and Don'ts

- Do set the price in the display face, next to the title.
- Don't: put a gradient on text or buttons — why: the shop's look is flat paper and ink, and gradients read as a template.
- Don't: use a second accent color — why: rust red means "on sale", and one more color would dilute that.

## Exceptions

- stock-copy-en: the tagline "Welcome to the future of reading" is the owner's own slogan and stays.
