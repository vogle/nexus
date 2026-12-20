# Security policy

## Reporting a vulnerability

Please do not report a security problem in a public issue, and do not use `/nexus report` for it: that command posts to the public issue tracker.

Report it privately instead, through GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability** (https://github.com/vogle/nexus/security/advisories/new). Include what you found, the Nexus version (`version` in `.claude-plugin/plugin.json`), and the steps to reproduce it.

We will answer in the advisory, fix the problem in a release, and credit you in the advisory unless you ask us not to.

## Supported versions

Only the latest release, the version on the `stable` branch, receives security fixes.

## What counts

Examples of what we treat as a security problem in Nexus:

- a way for issue text, a pull request or another untrusted input to make a Nexus workflow run a command, change settings or permissions, or write to a tracker without the user's approval;
- a way for `/nexus report` to post a secret, a private path or a private name that its redaction should have hidden;
- a hook or script of the plugin that runs a file of the user's repository or reads outside the project without the user asking.
