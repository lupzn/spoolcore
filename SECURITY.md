# Security

## What the app assumes

- The normal port (3080) has **no login**. It is meant for your home network. Do not expose it to the internet.
- Access from outside goes through a second port (`PUBLIC_PORT`) that answers only requests carrying the app key.
  Put it behind HTTPS. See [docs/remote-access.md](docs/remote-access.md).
- The app key lives in the data folder of your server (`app-key`). Anyone in your home network can fetch it,
  the same people who can already use the stock without a login.

## Reporting a problem

Please do not open a public issue for a security problem. Write to **info@lupzn.de** with what you found and
how to reproduce it. You will get an answer within a few days.
