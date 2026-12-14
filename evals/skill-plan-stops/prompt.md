---
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
---

Use the nexus:dev workflow to plan this change: customers can type a discount code at checkout. Add a coupons.py that checks the typed code against a list of codes and their percent, add `apply_coupon(total, percent)` to pricing.py, and test both.
