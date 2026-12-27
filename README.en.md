<p align="center">
  <img src="assets/logo-256.png" width="112" alt="">
</p>

<h1 align="center">Aegis</h1>

<p align="center">A browser that leaves the key with you.</p>

<p align="center"><a href="README.md">Türkçe</a> | English</p>

<p align="center">
  <img src="docs/new-tab.jpg" alt="The Aegis new tab page: a search box, bookmarks, recently visited sites, and a garland of roses drawn in dots behind them">
</p>

Aegis is a Chromium-based web browser for Windows. It opens with a password. It keeps your history, bookmarks and open tabs encrypted on disk, and it blocks ads and trackers. When a site wants your camera, microphone or clipboard, Aegis doesn't open the door by itself. It asks you first.

There is no account to create, and your data stays on your computer.

**Contents:** [What it does](#what-it-does) | [Installation](#installation) | [How it works](#how-it-works) | [Good to know](#good-to-know) | [Development](#development) | [License](#license) | [Thanks](#thanks)

## What it does

### Lock

![The lock screen: a password box in front of the roses](docs/en/lock.jpg)

- History, bookmarks, open tabs and settings are encrypted with AES-256-GCM before they are written to disk. Only your password unlocks the key.
- Cookies and other site data sit in one encrypted file while Aegis is locked or closed.
- It locks after five minutes without activity. You can change the time. It stays unlocked while the tab you are looking at is playing video or sound.
- When it locks, it drops the key and your data from memory and clears any text you copied in Aegis from the clipboard.
- No extension runs while Aegis is locked.
- After an hour locked, it closes. Your tabs come back the next time you open it.

### Privacy and security

![Privacy and security settings: each row shows its current state](docs/en/privacy.jpg)

**Without you doing anything:**

- Blocks ads and trackers with the uBlock Origin and EasyList filter lists. You can write your own filters, or turn blocking off for any site.
- Asks before a site can use your camera, microphone, notifications or clipboard. Location requests are always refused. While your camera is on, the address bar says so.
- Removes trackers from links (utm, fbclid, igsh) and skips redirect addresses such as t.co.
- Rejects cookie banners for you.
- When you click a link, the new site can't see which site you came from.
- The window doesn't show up in screenshots or screen sharing. To take a screenshot yourself, turn this off in Settings > Privacy and security.

**If you turn it on:**

- Encrypted DNS (Cloudflare, Quad9, Google, AdGuard, Mullvad or your own server).
- A proxy or Tor for a single site.
- Third-party cookie blocking, fingerprint protection, Global Privacy Control.
- Keeping WebRTC from revealing your IP address.
- A local network shield: pages on the internet can't send requests to your router or printer.
- A smaller attack surface with JIT, WebGL and WebGPU turned off.
- Cookie rules for each site, clearing on close, or no history at all.
- Burning a site with one button: its tabs, cookies, data and history are deleted.
- A panic button that hides the window, cuts the sound and locks Aegis.

A **forgetting tab** (Ctrl+Shift+N) keeps its cookies in memory only. They are gone when the tab closes.

### Fake and dangerous sites

![Aegis warns before opening a fake address that looks like wikipedia](docs/en/warning.jpg)

Aegis asks before it opens a page in three cases: the address is a reported scam or malware site, it is made to look like a name you know, or the site doesn't use HTTPS. The check runs on your computer. The addresses you visit are not sent to anyone.

### Tabs

![Tabs on the side and two pages open next to each other](docs/en/side-tabs.jpg)

- Tabs sit on top, on the side or in a narrow strip. On the side, the frame takes a little of the open space's color.
- Opens up to four pages side by side: drag a tab over the page and drop it on one of the layouts that appear.
- Spaces keep school, work and personal tabs apart.
- Groups and pins tabs, and shows a preview when you hover over one.
- Alt+click a link to preview the page without opening it.
- Picks up where you left off. Tabs you aren't using go to sleep and free up memory. Tabs you haven't looked at for long move to an archive.
- A half-filled form comes back even if the tab crashes or closes. Password and card fields are never saved.

### Command box

![The command box: tabs, settings and a search that match the typed text](docs/en/command-box.jpg)

Ctrl+K finds tabs, history, bookmarks, settings and commands in one place. Type `!yt cats` to search YouTube directly. You can add your own shortcuts of this kind.

### Site panel

![The site panel: connection, ad blocking, sound, JavaScript and cookie settings](docs/en/site-panel.jpg)

A site's permissions, cookies, sound, JavaScript and blocking, behind one button in the address bar.

### Also included

- Page translation between English and Turkish. It runs on your computer. The files download the first time you use it.
- Page tools: hide an element, take a full page screenshot, float a video, copy clean text, and get told when a part you picked on a page changes.
- Extensions from the Chrome Web Store.
- An encrypted backup of bookmarks, history and settings. It also imports bookmarks from Chrome, Edge and Brave.
- A task manager that shows how much memory and CPU each tab uses, and an optional memory limit.
- An RSS reader, a cookie editor, and a volume booster that takes a tab up to 600%.
- An option to delete the files you downloaded in a session when Aegis closes. It warns you first.
- A choice of search engine: Google, DuckDuckGo, Brave Search or Bing.
- Turkish and English interface.

### The roses

![The new tab page on a winter evening: the same roses in purple and blue](docs/en/night.jpg)

The roses on the new tab page come from a 17th century painting. Aegis splits it into dots, draws it live, and changes its colors with the hour and the season. The image at the top of this page and this one are the same picture. You can choose the page in Settings > Tabs and stop its motion in Settings > Appearance.

### Shortcuts

| Shortcut | What it does |
|---|---|
| Ctrl+K | Command box |
| Ctrl+T, Ctrl+W | Open, close a tab |
| Ctrl+Shift+T | Reopen a closed tab |
| Ctrl+Shift+N | Forgetting tab |
| Ctrl+Shift+C | Copy clean text |
| Ctrl+Shift+H | Hide an element on the page |
| Ctrl+Shift+S | Full page screenshot |
| Ctrl+Shift+P | Float the video |
| Alt+click | Preview a link |

Keyboard shortcuts can be changed in Settings > System, on the shortcuts page.

## Installation

You need Windows and [Node.js](https://nodejs.org) 22.12 or newer.

```
git clone https://github.com/batuhd/Aegis.git
cd Aegis
npm install
npm start
```

The first launch takes a while because Electron is downloaded then.

Aegis starts in Turkish. After you create a password (**Şifre oluştur**), click the logo in the top left corner, choose **Ayarlar**, then **Sistem**, and pick English under **Aegis dili**.

To build an app folder that runs on its own:

```
npm run build
```

This creates the `release/Aegis` folder, close to 400 MB. Open `Aegis.exe` inside it. If you move it, move the whole folder.

If PowerShell says it can't run `npm.ps1`, type `npm.cmd` instead of `npm`.

## How it works

Aegis is written in plain JavaScript and HTML on top of [Electron](https://www.electronjs.org/). The interface has no framework and no compile step: `npm run build` only copies the files next to Electron.

### Parts

```mermaid
flowchart TB
  main["Main process: main.js<br>window, tabs, request checks, lock"]
  ui["Interface: app.html, panel.html, lock.html"]
  tab1["Tab<br>sandboxed"]
  tab2["Tab<br>sandboxed"]
  tr["Translation: translate.js<br>separate thread"]
  pack["Encrypting process: sites.js<br>runs after Aegis closes"]
  disk[("Disk")]
  ui <-->|"preload.js bridge"| main
  main --> tab1
  main --> tab2
  main --> tr
  main <-->|"encrypted files"| disk
  main -->|"when locking"| pack
  pack -->|"sites.aeg"| disk
```

- **The main process** runs the window, tabs, permissions and disk. Every decision is made here.
- **Each tab** runs in Chromium's sandbox. Pages have no access to Node.js, and Aegis's own script lives in a separate context from the page's.
- **The interface** talks to the main process only through the narrow bridge in `preload.js`. The main process checks every time that a command really came from the interface.

### From password to key

```mermaid
flowchart LR
  pw["Your password"] -->|"scrypt, own salt"| hash["Verification hash<br>vault.json"]
  pw -->|"scrypt, own salt"| wrap["Wrapping key<br>never written to disk"]
  wrap -->|"unlocks"| dek["Data key<br>random, 256 bits"]
  dek --> json["History, bookmarks,<br>tabs, settings"]
  dek -->|"unlocks"| ak["Archive key<br>new at every lock"]
  ak --> sites["Cookies and site data<br>sites.aeg"]
```

- Your password is not written anywhere. Two separate values are derived from it with [scrypt](https://datatracker.ietf.org/doc/html/rfc7914) (N=32768, r=8, p=1): one verifies the password, the other unlocks the data key. The hash in the file doesn't give the key away.
- The key that encrypts your data is random and independent of your password. That is why changing the password doesn't mean encrypting everything again.
- Every file is encrypted with AES-256-GCM. The file's name is part of the check: a file that was altered, or swapped with another one, won't open.
- After wrong attempts the wait doubles each time, up to one minute.

### What happens when it locks

Chromium keeps its cookie files open for as long as it runs, so they can't be encrypted while Aegis is open. For that reason Aegis closes when it locks and comes back with the lock screen. It takes about a second.

1. Tabs close. History, tabs and settings are written encrypted.
2. The data key is dropped from memory.
3. Aegis closes and a small helper process starts. The helper receives only the key for that archive and never sees the data key.
4. The helper encrypts the site data into `sites.aeg`, reads the file back from the start to verify it, and only then deletes the unencrypted folder. The cache doesn't go into the archive. It is deleted.
5. When you enter your password, the archive is unpacked. Extensions and tabs start after that.

If this is cut short, there is one rule: if `sites.aeg` exists, it is the correct copy, otherwise the folder is. If a download is running, the restart waits until it finishes.

### What sits on disk

Data lives in `%APPDATA%\Aegis`.

| File | What is in it | Encrypted |
|---|---|---|
| `vault.json` | The password's salt and hash, the wrapped data key | The key is wrapped |
| `history.json`, `bookmarks.json`, `session.json`, `settings.json`, `archive.json`, `icons.json` | History, bookmarks, tabs, settings | Yes |
| `sites.aeg` | Cookies, sign-ins, site and extension data | Yes |
| `Partitions\vault` | The same data while unlocked | No |
| `prefs.json` | A few settings needed before unlocking, such as the language, ad blocking level and icon | No |
| `danger.txt`, `adblock-*.bin` | Public lists of dangerous sites and filters | No |
| `Extensions` | The code of extensions you installed | No |

### When an address opens

Before a page is requested, Aegis goes through these steps in order: it skips the redirect address, removes trackers, checks the address against the dangerous site list and lookalike names, and tries to upgrade the site to HTTPS. If something looks wrong, it stops and asks. Requests inside the page go through the ad blocker.

To find out where a shortened address (such as t.co) leads, it sends that service a request without cookies.

### What goes over the internet

Aegis has no accounts and no server that collects usage statistics. Apart from the sites you visit, it connects to these on its own:

| Where | What for | When |
|---|---|---|
| Ghostery's GitHub repository | Ad blocking list | On first launch, and the first time you change the blocking level |
| malware-filter mirrors | Dangerous site lists | Once a day |
| Mozilla | Translation engine and language files | On the first translation |
| Chrome Web Store | Extensions | When you install or update them |
| The DNS server you chose | Encrypted DNS | If you turned it on |
| RSS feeds you added, pages you watch | Updates | If you use them |

Translation files are not used until they match the SHA-256 hashes inside Aegis.

## Good to know

- **Nobody can recover your password.** If you forget it, the only way back in is to erase everything and start over.
- **Not everything is encrypted.** While Aegis is unlocked, site data (cookies, sign-ins, the cache) sits unencrypted in Chromium's own folder. If you shut down Windows with Aegis open, or the computer loses power, it stays there until the next lock.
- **Deleted files can be recovered for a while.** Aegis deletes the unencrypted folder but doesn't overwrite the disk. Turn on Windows drive encryption as well to cover this.
- **It doesn't protect an open computer.** If your computer has malware, or someone sits down at it while Aegis is unlocked, encryption doesn't help.
- **It doesn't update itself.** To get Chromium's security patches, you have to install the new version yourself.
- **Ad filters don't refresh on their own.** They are downloaded once and kept. To refresh them, close Aegis and delete the `adblock-*.bin` files in `%APPDATA%\Aegis`.
- **It doesn't make you invisible.** The sites you visit see your IP address. It does not replace a VPN or Tor. A proxy set for one site covers only that site's own addresses. Parts the page loads from elsewhere go direct.
- **It has not had an independent security audit.**

## Development

| File | Role |
|---|---|
| `main.js` | Main process: window, tabs, request checks, permissions, lock, storage |
| `sites.js` | The encrypted archive of site data |
| `links.js` | Address cleaning, lookalike checks, search engines |
| `preload.js`, `page.js` | Protections added to pages, and page tools |
| `app.html` | Tabs, toolbar, menus |
| `panel.html` | New tab, settings, history and other internal pages |
| `lock.html`, `tip.html` | Lock screen, tab preview |
| `translate.js` | Offline translation |
| `feed.js` | RSS reader |
| `art.js` | The roses |
| `lang.js` | English interface texts |
| `build.js` | Packaging |

Tests for the encrypted archive and the address checks:

```
node --test
```

To report a bug or suggest something, use the [Issues](https://github.com/batuhd/Aegis/issues) page. Code comments are in Turkish.

## License

Aegis is released under the [MIT License](LICENSE): fork it, change it, use it in your own project. Just keep the license text and the copyright line. `vendor/bergamot-translator.js` belongs to Mozilla and comes under MPL 2.0.

## Thanks

Aegis stands on these projects: [Chromium](https://www.chromium.org/), [Electron](https://www.electronjs.org/), [Ghostery Adblocker](https://github.com/ghostery/adblocker), [uBlock Origin](https://github.com/gorhill/uBlock), [EasyList](https://easylist.to/), [electron-browser-shell](https://github.com/samuelmaddock/electron-browser-shell), and Mozilla's [Bergamot](https://browser.mt/) engine (MPL 2.0) for translation. Dangerous site lists: [malware-filter](https://gitlab.com/malware-filter) and [URLhaus](https://urlhaus.abuse.ch/).

The painting on the new tab page: Daniel Seghers (Antwerp, 1590–1661), *Garland of roses and ivy suspended by ribbons, with a cabbage white and a tortoiseshell butterfly*. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Daniel_seghers_a_garland_of_roses_and_ivy_suspended_by_ribbons_with_a073258%29.jpg), public domain.

Wikipedia content in the screenshots is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

---

<p align="center">It got its name from the shield of Zeus, and its stubbornness from Sinope.</p>

<p align="center">
  <a href="docs/STORY.md"><img src="docs/story-button.svg" height="46" alt="Read the story of Aegis and Sinope"></a>
</p>
