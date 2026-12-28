# Playing with friends over the internet

Your computer runs the server; your friends only need a browser and a link. The table is there as long as your computer and the
server are on. Games are saved after every action, so you can stop and go on another day.

## 1. Start the server

    npm install      # only the first time
    npm start

Open http://127.0.0.1:3000 to see that it works. `npm start` is the version to use with others: it is faster to load than `npm run dev`
and does not show them the source files.

## 2. Give it an address

The server only listens to your own computer. A tunnel gives it a safe `https://` address without changing your router. Use one of these.

**Tailscale Funnel** keeps the same address every time. Install [Tailscale](https://tailscale.com/download) and sign in; your friends need
neither. Then, in a second terminal:

    tailscale funnel 3000

The first time it shows a page where you switch Funnel on. After that it prints your address, such as `https://my-pc.tail1234.ts.net`.
Ctrl+C closes the tunnel again.

**Cloudflare quick tunnel** needs no account, but the address is a new one each time. Install
[cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/), then:

    cloudflared tunnel --url http://127.0.0.1:3000

## 3. Invite

Tell the server its address, so that "Invite" copies a link that works for your friends:

    PUBLIC_URL=https://my-pc.tail1234.ts.net npm start

Open a table, preferably with a password, press Invite, and send the link and the password. Sit at the table yourself through
http://127.0.0.1:3000: only there you are the host of the server, who can install games and delete tables.

## Only at home

For people in the same network no tunnel is needed: `HOST=0.0.0.0 npm start`, and give them your computer's address in that network, such as
http://192.168.1.20:3000. Your firewall may have to let port 3000 through.

## Good to know

- **Who can get in.** Anyone with the address can open the start page, look at cards and open tables. A table can only be found by its link. A password
  keeps out those who got the link from someone else; guessing is slowed down.
- **Use an HTTP tunnel** like the two above. A plain TCP tunnel or `ssh -R` hides where visitors come from, so a visitor could pass as the
  host of the server. Forwarding a port in your router works with `HOST=0.0.0.0`, but without encryption: others on the way can read what is sent, passwords too.
- **Pictures** go through your upload. The first game with a new deck may take a moment; after that they stay in your friends' browsers.
  Card pictures belong to their owners, so keep the server among friends.
- **Voice** goes straight from browser to browser, so it takes nothing from your server or tunnel. Players who press Voice, and everyone who watches with a name, can therefore find out each
  other's internet addresses, and a server of Cloudflare is asked to help them connect (`VOICE_SERVERS` changes that). Browsers only allow the microphone on
  `https://` addresses and on the computer that runs the server, so not on `http://192.168.…`. Some mobile and company networks
  let no direct connection through; the log then says so. That needs a TURN server, which passes the sound on:
  `VOICE_SERVERS="stun:stun.cloudflare.com:3478 turn:name:password@turn.example.net:3478"`.
- **Limits.** 40 people per table, 20 saved games per table, 1.5 MB for a portrait or playmat and 500 MB for all of them.
- **Backups** are made every day in `data/backups`; the newest ten are kept. They hold tables, saved games, portraits and playmats, and take almost no space,
  but they are on the same disk: copy the folder elsewhere if that matters to you. Cards and card pictures can be downloaded again. The Server page
  brings back deleted tables. To go back completely, stop the server and put `rooms` and `uploads` from a backup into `data`.
- **Old tables** go after 180 days without a visit, and a last backup still has them. `TABLE_DAYS=0` keeps them for ever.
