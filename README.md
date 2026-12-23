# omarchy-russian-orders

An Omarchy bar widget that tracks active **Ozon**, **Wildberries**, **Avito** and **Yandex Market** orders. It lists orders in a popup, highlights pickup-ready ones, updates the bar icon and sends desktop notifications when something changes.

<p>
  <img src="docs/screenshots/popup.png" width="420" alt="Orders popup">
  <img src="docs/screenshots/settings.png" width="420" alt="Widget settings page">
</p>

> The screenshots use demo data.

## Features

- Active Ozon, Wildberries, Avito and Yandex Market orders in one list.
- Product name, price, status, pickup point or address and storage deadline.
- Click an order to open its page on the marketplace website.
- Notifications for new orders, status changes, approaching storage deadlines and expired sign-in.
- Pickup-ready orders are sorted to the top by urgency, with a remaining-time countdown on each card.
- Pickup-ready orders are highlighted and turn the bar icon urgent.
- Marketplace selection and refresh interval right inside the widget.
- Russian and English interface.
- Sign-in happens manually in a dedicated Chrome profile; the plugin never reads passwords.

## Requirements

- Omarchy with Quickshell bar widgets.
- Node.js 22 or newer (the helper uses built-in `fetch` and `WebSocket`).
- Google Chrome or Chromium installed (`google-chrome-stable` is preferred).
- The helper keeps its own persistent browser profile in `~/.local/state/omarchy/orders/chrome-profile/`; you do not need to log in with your everyday browser profile.

## Installation

### From GitHub

Install it with the standard Omarchy command:

```sh
omarchy plugin add https://github.com/syn7xx/omarchy-russian-orders.git --enable
```

`omarchy plugin add` clones the repo, validates `manifest.json` and installs it into `~/.config/omarchy/plugins/omarchy-russian-orders`. `--enable` enables it and asks where to put it on the bar (right by default). To enable it later:

```sh
omarchy plugin enable omarchy-russian-orders
```

The repository root must contain `manifest.json`, the QML files, `orders.js`, `lib/`, `markets/` and `i18n/`. `install.sh` is not run by `omarchy plugin add`.

If an older manual copy exists in `~/.config/omarchy/plugins/omarchy-russian-orders`, remove it first so the id is free:

```sh
omarchy plugin remove omarchy-russian-orders --yes
```

### From source (development)

```sh
cd ~/Projects/omarchy-russian-orders
./install.sh
omarchy plugin validate ~/.config/omarchy/plugins/omarchy-russian-orders
```

`install.sh` copies the files into `~/.config/omarchy/plugins/omarchy-russian-orders` and restarts the shell, since Quickshell caches compiled QML by plugin URL.

## Signing in

1. Click the orders icon in the bar.
2. Press **Sign in**.
3. Sign in to the selected marketplaces in the Chrome window that opens.
4. Close the browser window — the widget refreshes orders immediately.

Only pages for enabled marketplaces that are not signed in are opened. If every selected marketplace is already signed in, the **Sign in** button is hidden. If a session expires, the popup shows a sign-in warning and a notification is sent.

- **Ozon** may show an anti-bot page when a VPN or proxy is active. Turn off the VPN (or route `ozon.ru` directly) and refresh.
- **Wildberries** may answer with an anti-bot error when its token is stale. The plugin reloads the site once to refresh the token and retries; if that fails, try again later.
- **Avito** may show a security check (captcha / IP restriction). Open **Sign in**, pass the check and sign in in the browser window, then refresh.
- **Yandex Market** may ask for a captcha or return an AppHost error. Open **Sign in**, sign in and pass the check if needed, then close the browser window — orders will refresh.

## Settings

The gear icon in the top-right corner of the popup opens a settings page inside the widget:

- **Marketplaces** — Ozon, Wildberries, Avito and Yandex Market checkboxes. Disabled marketplaces are not polled and their old orders and warnings are hidden. The last enabled marketplace cannot be unchecked.
- **Auto refresh** — click the interval to cycle through 15 minutes, 30 minutes, 1 hour, 2 hours, 6 hours or off. The default is 30 minutes.

Changes are saved immediately. Automatic polling checks the last poll timestamp, so restarting the shell or the system never triggers an early poll. Manual **Refresh**, right-clicking the bar icon and closing the sign-in window refresh immediately.

## Notifications

After a poll, notifications are sent when:

- a new active order appears;
- an order status changes (pickup-ready uses critical urgency);
- a marketplace needs sign-in.

Clicking a notification opens the order page.

## Privacy

- Uses a dedicated persistent Chrome profile in `~/.local/state/omarchy/orders/chrome-profile/`.
- Passwords are never read; cookies and tokens stay in the profile on disk.
- The state directory is `700`, the state file is `600`.
- Pickup codes are never read or displayed.
- Links opened by the widget and notifications are limited to Ozon, Wildberries, Avito and Yandex Market domains.

## Risks

The plugin does not read passwords or bypass captchas and only reads your own orders, but it still automates access to your personal account. Marketplaces may prohibit bots and automatic requests in their terms of service.

Possible consequences:

- anti-bot checks (captcha, QRATOR on Avito, `ozon_antibot` / `avito_antibot` / `yandex_antibot` errors);
- temporary IP restrictions or sign-in prompts;
- less likely, temporary account restrictions or a ban for automation, especially with frequent requests or VPN/proxy use.

Risk is lower if you keep a reasonable refresh interval (30–60+ minutes or manual refresh), avoid VPN/proxy for these sites, do not spam **Refresh**, and pass any security check in the sign-in window instead of retrying repeatedly.

## Development

```sh
node --test test/
node orders.js state
```

Technical details — architecture, Chrome DevTools Protocol, parsers, state format and limitations — live in [TECHNICAL.md](TECHNICAL.md) (in Russian).

Russian README: [README-ru.md](README-ru.md).

## License

MIT
