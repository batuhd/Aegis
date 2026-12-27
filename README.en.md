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

## What it does

**Lock**

- History, bookmarks, open tabs and settings are encrypted with AES-256-GCM before they are written to disk. Only your password unlocks the key.
- Cookies and other site data sit in one encrypted file while Aegis is locked or closed. To do this, Aegis closes when it locks and comes back with the lock screen, which takes about a second. The cache isn't encrypted. It is deleted at every lock.
- No extension runs while Aegis is locked.
- It locks after five minutes without activity. You can change the time. It stays unlocked while the tab you are looking at is playing video or sound.
- When it locks, it drops the key and your data from memory and clears any text you copied in Aegis from the clipboard.
- After an hour locked, it closes. Your tabs come back the next time you open it.

**Privacy**

- Blocks ads and trackers with the uBlock Origin and EasyList filter lists. You can write your own filters, or turn blocking off for any site.
- Asks before a site can use your camera, microphone, notifications or clipboard. Location requests are always refused. While your camera is on, the address bar says so.
- When you click a link, the new site can't see which site you came from.
- You can set cookie rules for each site, clear cookies and site data on close, or never keep any history.
- If you want, it blocks third-party cookies, keeps WebRTC from revealing your IP address, and tells sites not to sell your data (Global Privacy Control).
- For stricter protection, you can turn off JIT, WebGL and WebGPU.
- Asks first on reported scam sites, on addresses made to look like known names, and on sites without HTTPS. The check runs on your computer. The addresses you visit are not sent to anyone.
- Removes trackers from links (utm, fbclid, igsh), skips redirect addresses such as t.co, and rejects cookie banners for you.
- Forgetting tab: its cookies stay in memory only and are gone when the tab closes.
- The window doesn't show up in screenshots or screen sharing. To take a screenshot yourself, turn this off in Settings > Privacy and security.
- Optional: encrypted DNS, a proxy or Tor for a single site, fingerprint protection, a local network shield, burning a site, and a panic button.

**Tabs**

- Opens up to four pages side by side: drag a tab over the page and drop it on one of the layouts that appear.
- Tabs sit on top, on the side or in a narrow strip, and can be split into spaces. On the side, the frame takes a little of the open space's color. Tabs you haven't looked at for long move to an archive.
- Alt+click a link to preview the page without opening it.
- A half-filled form comes back even if the tab crashes or closes. Password and card fields are never saved.
- Groups and pins tabs, and shows a preview when you hover over one.
- Picks up where you left off. Tabs you aren't using go to sleep and free up memory.
- A new tab opens either your search engine (Google, DuckDuckGo, Brave Search or Bing) or Aegis's own page. The roses above are on Aegis's page, which you can choose in Settings > Tabs. Their colors change with the hour and the season.

**Also included**

- A command box (Ctrl+K) that finds tabs, history, bookmarks, settings and commands in one place. It also takes search shortcuts such as `!yt cats`. Every keyboard shortcut can be changed.
- Page translation between English and Turkish. It runs on your computer. The files download the first time you use it.
- Page tools: hide an element, take a full page screenshot, float a video, copy clean text, and get told when a part you picked on a page changes.
- A site panel: a site's permissions, cookies, sound, JavaScript and blocking behind one button in the address bar.
- A task manager that shows how much memory and CPU each tab uses.
- An encrypted backup of bookmarks, history and settings. It also imports bookmarks from Chrome, Edge and Brave.
- A cookie editor, and a volume booster that takes a tab up to 600%. Turn them on in Settings > Extensions.
- An RSS reader.
- Extensions from the Chrome Web Store.
- An option to delete the files you downloaded in a session when Aegis closes. It warns you first.
- Turkish and English interface.

## Installation

You need Windows and [Node.js](https://nodejs.org) 22.12 or newer.

```
git clone https://github.com/batuhd/Aegis.git
cd Aegis
npm install
npm start
```

The first launch takes a while because Electron is downloaded then.

Aegis starts in Turkish. After you create a password (**Şifre oluştur**), click the logo in the top left corner, choose **Ayarlar**, and pick English under **Aegis dili**.

To build an app folder that runs on its own:

```
npm run build
```

This creates the `release/Aegis` folder. Open `Aegis.exe` inside it. If you move it, move the whole folder.

If PowerShell says it can't run `npm.ps1`, type `npm.cmd` instead of `npm`.

## Good to know

- **Nobody can recover your password.** If you forget it, the only way back in is to erase everything and start over.
- **Not everything is encrypted.** While Aegis is unlocked, site data (cookies, sign-ins, the cache) sits unencrypted in Chromium's own folder. If you shut down Windows with Aegis open, or the computer loses power, it stays there until the next lock. Extension code and a few settings that Aegis needs before it is unlocked, such as the language and the ad blocking level, are never encrypted.
- **It doesn't update itself.** To get security patches, you have to install the new version yourself.
- **It doesn't make you invisible.** The sites you visit see your IP address. It does not replace a VPN or Tor. A proxy set for one site covers only that site's own addresses. Parts the page loads from elsewhere go direct.
- **It has not had an independent security audit.**

## Thanks

Aegis stands on these projects: [Chromium](https://www.chromium.org/), [Electron](https://www.electronjs.org/), [Ghostery Adblocker](https://github.com/ghostery/adblocker), [uBlock Origin](https://github.com/gorhill/uBlock), [EasyList](https://easylist.to/) [electron-browser-shell](https://github.com/samuelmaddock/electron-browser-shell), and Mozilla's [Bergamot](https://browser.mt/) engine (MPL 2.0) for translation. Dangerous site lists: [malware-filter](https://gitlab.com/malware-filter) and [URLhaus](https://urlhaus.abuse.ch/).

The painting on the new tab page: Daniel Seghers (Antwerp, 1590–1661), *Garland of roses and ivy suspended by ribbons, with a cabbage white and a tortoiseshell butterfly*. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Daniel_seghers_a_garland_of_roses_and_ivy_suspended_by_ribbons_with_a073258%29.jpg), public domain.

---

<p align="center">It got its name from the shield of Zeus, and its stubbornness from Sinope.</p>

<p align="center">
  <a href="docs/STORY.md"><img src="docs/story-button.svg" height="46" alt="Read the story of Aegis and Sinope"></a>
</p>
