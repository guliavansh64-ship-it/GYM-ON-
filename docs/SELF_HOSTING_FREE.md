# Run GymOn for free on hardware you already own

This guide is for a **free self-hosted instance**, not a free cloud server: GymOn runs in Docker on a spare computer, NAS or home server. You keep the machine and its data; the project charges nothing. Electricity, an internet connection, storage and a domain can still cost money. Free hosting plans change, so check any provider's current limits before relying on one.

For the full explanation of users, backups, updates and configuration, see [SELF_HOSTING.md](SELF_HOSTING.md). This guide focuses on getting a working instance without renting a VM.

## Choose how people will reach it

- **Only your household / private devices:** use [Tailscale Serve](SELF_HOSTING.md#option-d--tailscale-serve-no-domain-nothing-on-the-internet). It provides HTTPS inside your tailnet without a public domain or open router ports. Everyone who needs GymOn must install Tailscale.
- **Reachable from the public internet:** keep the server at home and use a tunnel such as Cloudflare Tunnel. It avoids a paid VM and inbound port forwarding, but the host must stay on, you need control of DNS for the hostname, and provider terms and free-plan limits can change. Do not put Cloudflare Access or another login gate in front of `/api/`; the app signs in to GymOn itself.

The public project website, `https://gymon.toolsnetwork.online`, is not a personal GymOn server. For your own instance, choose a hostname that resolves to your tunnel and use that same hostname for passkeys.

## 1. Start GymOn locally

Install Docker Engine and the Compose plugin on a machine you already have, then:

```bash
git clone https://github.com/DuarteSantos8/openGym GymOn
cd GymOn
cp .env.example .env
docker compose pull
docker compose up -d
```

If this will be a shared instance and you want its first profile to be an admin, set `FIRST_USER_ADMIN=1` in `.env` **before** creating that profile. Then open `http://localhost:8080` on the Docker machine and create the first profile. For an instance that only one computer uses, this is enough; `./data` holds profiles, passkeys and workout data. Back up `./data` before changing machines or reinstalling Docker.

## 2. Give it a stable HTTPS hostname

For a public instance, create a named tunnel with your tunnel provider and route a hostname you control (for example, `gym.example.com`) to `http://localhost:8080` on the Docker host. Use a persistent tunnel service so it starts again after a reboot. Keep the GymOn web port bound to loopback if the tunnel runs on the same machine:

```dotenv
WEB_PORT=127.0.0.1:8080
RP_ID=gym.example.com
ORIGIN=https://gym.example.com
```

Set `RP_ID` to the hostname only, and `ORIGIN` to the full HTTPS origin without a trailing slash. If your tunnel runs in another container, route it to the GymOn `web` service on the shared Docker network instead of `localhost`.

Then apply the settings:

```bash
docker compose up -d
```

Open `https://gym.example.com`, create the owner profile, and test sign-in from a second device. **Choose the hostname before creating passkeys**: WebAuthn binds passkeys to `RP_ID`, and changing it later means everyone must register new passkeys. Do not use `gymon.toolsnetwork.online` unless you control that DNS name and have intentionally pointed it at this instance; it is the project's public website.

If friends or family will create accounts, add `INVITE_ONLY=1` after the first profile exists, then run `docker compose up -d` again. This stops strangers from registering if the URL is shared. The optional settings and their effects are documented in [`.env.example`](../.env.example).

## 3. Keep your data safe

- Back up the `./data` directory regularly, including `uploads/` if you use photos or videos. A backup on the same disk is not protection against disk failure.
- Keep `./coach-auth` private if you enable the AI Coach with a local runtime.
- Update the images with `docker compose pull && docker compose up -d`.
- The server must stay powered and connected for remote sync. The phone app still works offline and sends changes when the server is back.
- Do not expose the Docker API, `./data`, or an unauthenticated database. Keep GymOn behind HTTPS and use its own passkey/password sign-in.

## What is and is not free

GymOn's code is free software under the [AGPL-3.0](../LICENSE). The [source code](https://github.com/DuarteSantos8/openGym) is public. Running the containers on hardware you already own does not require a GymOn subscription or paid hosting. The server, electricity, internet plan, backups and a custom domain are separate costs. Cloud provider free tiers and tunnel terms can change; this repository cannot promise that a third-party account or hostname will remain free. The exercise images and animations have a separate licence; see [`catalogue/media/NOTICE.md`](../catalogue/media/NOTICE.md). If you modify GymOn and offer it as a network service, the AGPL's source-access terms apply; the main [README](../README.md#license) summarizes them.

If you do not have a spare machine, the no-cost options are to use the standalone phone app or the [browser demo](https://gymon.toolsnetwork.online/demo/). The demo uses example data and does **not** become your personal, synced server.