# Privacy Policy

**Last updated: 27 December 2026**

Yoink is an Android downloader that saves media from links you give it to your
own phone. Yoink is made by Karume Labs (https://karume.one). This policy
explains what the app does with information. It is short because the app does
very little with it.

## The short version

- There is no Yoink account, no sign-up and no Yoink server that stores your data.
- Your queue, download history, preferences and files stay on your device.
- The app does not contain analytics, advertising or tracking software.
- The app contacts the sites you download from, an optional resolver you
  configure, the update server and the small credits list.

## What is stored on your device

The app keeps the following in its own private storage on your phone:

- Download history and the queue of pending or failed jobs.
- The downloaded files themselves, saved to the Yoink album in your gallery.
- Your settings: download defaults, notifications, retry policy, resolver URL
  and API key, and the optional Instagram session cookie.
- Local app preferences such as whether quiet credits cards may appear.

None of this is copied to a Yoink server. Removing the app removes this data,
except for files you saved to your gallery or shared with another app.

## What leaves your device

**The links you download.** When you paste or share a link, Yoink contacts the
site that hosts it to read the page and fetch the media. Supported links
(YouTube, Instagram, TikTok, Facebook, X, Pinterest, Twitch clips, and direct
media links) are extracted on the phone, and the requests go directly to the
site. The site sees the usual network information, such as your IP address, as
any web request does.

**The optional resolver.** If you configure a Cobalt-compatible resolver, Yoink
sends the link to that address when it needs server-side extraction or higher
qualities. If you add an API key, it is sent to that resolver. The resolver URL
and key stay on the phone.

**An optional Instagram cookie.** If you add an Instagram `sessionid` cookie, it
is stored locally and sent only to Instagram when you download an Instagram
link. You can clear it in Settings at any time.

**The update check.** At app start and from About, Yoink asks
`yoink.karume.one/updates/android.json` (or the address set by
`EXPO_PUBLIC_UPDATE_MANIFEST_URL`) whether a newer build exists. If you choose to
download an update, the APK is fetched from the address in that update file.

**The credits list.** About includes a small list of the developer's other
projects. It is fetched from a public GitHub file at most twice a day and its
icons may be loaded from an allowed host. No usage is reported back.

**Nothing else.** There is no analytics service, no crash reporting service, no
advertising identifier and no account system in the app.

## Your choices

- You can clear the app's data at any time in Android settings, or by removing
  the app.
- You can delete history entries inside the app, and delete saved files from your
  gallery.
- You can change the resolver URL and clear the resolver API key and Instagram
  cookie in Settings.
- You can turn off quiet credits cards in About > Karume Labs.
- You can use the app without a network connection to read history and change
  settings; downloading a new link needs the internet.

## Children

The app is not directed at children. It has no age gate and no account, and it
does not collect personal information from anyone.

## Security

The app stores its data inside its own private app storage, which other apps
cannot read on a normal Android device. No system is perfectly secure: a device
that is rooted, shared or lost may expose its files.

## Changes

If this policy changes, the new version is published at this address with a new
date. Because the app has no account, there is no other way to notify you.

## Contact

Questions about this policy: karume.dev+yoink@gmail.com
