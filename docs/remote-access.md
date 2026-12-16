# Access from outside your home network

By default the stock is reachable only in your home network, on port 3080, without a login.
If you want the Android app to work on the road, switch on the second port. It answers only requests that
carry the app key, so it can sit behind a public HTTPS address.

## 1. Switch on the public port

In `docker-compose.yml`, for the `app` service:

```yaml
    environment:
      - PUBLIC_PORT=3082
      - PUBLIC_URL=https://spoolcore.example.org/      # the address the phone will use, with trailing slash
    ports:
      - "3080:3080"
      - "127.0.0.1:3082:3082"                      # only this machine may reach it; the proxy sits in front
```

`docker compose up -d` applies it. The server creates the app key on first start and keeps it in its data
folder (`app-key`).

## 2. Put HTTPS in front of port 3082

Any reverse proxy or tunnel works, as long as it speaks HTTPS to the outside and forwards to `127.0.0.1:3082`.
Two setups that need no open port on your router:

**Tailscale Funnel**, own hostname:

```bash
sudo tailscale funnel --bg 3082
# PUBLIC_URL=https://<machine>.<tailnet>.ts.net/
```

**Tailscale Funnel**, as a path next to something else on the same hostname:

```bash
sudo tailscale funnel --bg --https=443 --set-path=/spoolcore http://127.0.0.1:3082
# PUBLIC_URL=https://<machine>.<tailnet>.ts.net/spoolcore/
```

The app works under a sub-path: the server takes the path from `PUBLIC_URL`.

**Caddy** on a machine with a public address:

```
spoolcore.example.org {
    reverse_proxy 127.0.0.1:3082
}
```

## 3. Pair the phone

Open the Android app once while the phone is in your home network. It fetches the key and the public address
from the server by itself. From then on it uses the home address at home and the public address elsewhere.

## What this does and does not protect

- Without the key every request to the public port gets `401`, including the start page.
- The key is a 256-bit random value. It is handed out only on the home port, never on the public one.
- Everyone in your home network can use the stock and fetch the key. If that is not what you want,
  do not put the home port on a shared network.
- New key: stop the app, rename `app-key` in the data folder, start it again. Phones pick up the new key the
  next time they are opened at home.
