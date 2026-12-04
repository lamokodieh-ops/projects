# Phones and other browsers

Prism is written against the WebExtension APIs that Chromium, Firefox and Safari share, and it checks for every API a
browser may lack before using it. It is **developed and tested in Chromium on desktop only**. The Firefox and Safari
packages below are written by `tools/targets.mjs` and their manifests are unit-tested, but nobody has run them on a
device yet. Treat them as a starting point, and please report what you find.

## What works where

| Browser | Runs extensions | Prism |
| --- | --- | --- |
| Chrome, Edge, Brave, Arc, Opera on desktop | yes | Supported. Load unpacked, or the package from `tools/build.mjs`. |
| Chrome on Android phones | no | Not possible. Chrome for Android does not run extensions. |
| Firefox on desktop | yes | Experimental package. |
| Firefox on Android | yes, from addons.mozilla.org | Experimental package. |
| Chromium-based Android browsers that install from the Chrome Web Store (Edge Canary, Yandex and others) | varies | Untested. Prism would have to be listed on the Chrome Web Store first. |
| Safari on Mac, iPhone and iPad | yes, inside an app from the App Store | Experimental folder for Apple's packager. Needs a Mac with Xcode. |

## The phone layout

The interface does not depend on the browser, so it is tested in Chromium at phone sizes:

- On a touch screen up to 520 px wide the card is a sheet along the bottom edge. It starts as a small tab at the
  lower right so the form is not covered; tap it to open.
- The keyboard shortcut is not shown on touch screens.
- The popup fills the screen in a phone browser instead of a 400 px window.
- Settings and the tracker lay out in one column from 360 px.

## Firefox (desktop and Android)

```
node tools/targets.mjs                 # → dist/prism-<version>-firefox/
npx web-ext lint  --source-dir dist/prism-<version>-firefox
npx web-ext run   --source-dir dist/prism-<version>-firefox                      # desktop
npx web-ext run   --source-dir dist/prism-<version>-firefox -t firefox-android \
                  --adb-device <device id> --firefox-apk org.mozilla.fenix       # a phone over USB (adb, USB debugging on)
```

`web-ext lint` passes on the package with no errors. Its warnings are `innerHTML` assignments (reviewers on
addons.mozilla.org will ask about them) and the tab-group calls, which the code only makes when the API exists.

What changes in the manifest: the background is a module script (`background.scripts`) instead of a service worker,
`options_ui` replaces `options_page`, `tabGroups` is left out, and `browser_specific_settings` carries the add-on id
and minimum versions. To publish, submit the folder to addons.mozilla.org; you will be asked to declare what data the
add-on transmits (Prism sends profile text to the AI model the user connects, and nothing otherwise).

## Safari (Mac, iPhone, iPad)

```
node tools/targets.mjs                                              # → dist/prism-<version>-safari/
xcrun safari-web-extension-packager dist/prism-<version>-safari     # on a Mac with Xcode; add --ios-only for iPhone and iPad
```

The packager writes an Xcode project that wraps the extension in an app. Run it from Xcode on your own device to
try it. Giving it to other people means an Apple Developer account and the App Store or TestFlight.

## What a phone browser lacks

| Feature | Firefox for Android | Safari on iPhone and iPad |
| --- | --- | --- |
| Tab groups for Autopilot's tabs | no: tabs open ungrouped | no: tabs open ungrouped |
| Keyboard shortcut (Alt+Shift+F) | no | no |
| Notifications (deadlines, new jobs) | yes | no: the tracker still shows them |
| Opening a separate window | no: tabs open in the current window | no |
| The Claude Code helper (native messaging) | no | no |
| An API key, claude.ai or a model on your network | yes | yes |

Storage on Safari is limited to 5 MB unless the `unlimitedStorage` permission is granted; Prism asks for it because
two resumes and their text can exceed that.
