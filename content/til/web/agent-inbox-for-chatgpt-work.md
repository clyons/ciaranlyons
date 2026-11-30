---
title: An agent inbox for ChatGPT Work
description: I wanted to skip the Download dance so developed a process for my robot to drop finished files in iCloud Drive.
date: 2026-11-29
updated: 2026-11-29
tags:
  - tailcat
  - chatgpt-work
  - icloud
  - cloudflare
  - cloudflare-access
  - cloudflare-tunnel
---

I use ChatGPT Work on the phone a fair bit. Sometimes my robot finishes a task and hands me an internal path like `/mnt/data/report.pdf` that leads nowhere. Even when the download works, I often end up emailing or iMessaging the file to myself to get it off my phone and into a real computer.

[Brad Fitzpatrick](https://bsky.app/profile/bradfitz.com/post/3n3gexwwpis2y) hit the same broken-link problem. He asked ChatGPT Work to install Tailcat and send the files to a `tc…` address. It worked. I already use Tailscale, so I was immediately intrigued.

[View the original post on Bluesky](https://bsky.app/profile/bradfitz.com/post/3n3gexwwpis2y)

What’s Tailcat in this context?

[Tailcat](https://tailscale.com/blog/tailcat) uses the encrypted networking parts of Tailscale without making either machine join a tailnet. It has a write-only drop box mode, which got me thinking. Can I make a folder in iCloud where agents could just plop their files?

I called it Agent Inbox. Work sent a one-page PDF to my Mac with Tailcat, and I successfully opened it in Files on my iPhone. Then came the rabbit hole. Using Codex Cloud meant switching modes, and the custom plugin couldn't deploy to my iPhone. All I wanted was to start a normal ChatGPT Work chat and skip the Download dance.

The bit that made this work in a normal Work chat was the cloud browser. It can take a file Work just made and upload it to a site I’m signed into.

I set up a single-user upload page with Cloudflare Access so only I can sign in. A Cloudflare Tunnel carries each upload to my always-on Mac mini. Once the file reaches the Mac, Tailcat hands it to the original receiver, which checks it and drops it into **iCloud Drive → Agent Inbox**.

![Work’s cloud browser uploads a file through Cloudflare Access and Tunnel to the Mac mini. Tailcat passes it to the Agent Inbox receiver, which checks it and saves it to iCloud Drive.](agent-inbox-workflow.svg)

I signed in to the upload page in Work’s cloud browser once on Chrome and once on my iPhone. Choosing **Always allow** for uploads to that site means Work can send files from future chats without asking me each time. The Cloudflare session lasts up to 30 days, and Work can ask me to sign in again when it expires.

Finally, I put the destination in my custom instructions so I can say this when I start a long-running task and go do something else:

> Share the final files with me when you’re done via Agent Inbox.

To test unattended delivery, I asked my Conductor agent to make me a surprise and send it straight to the inbox. I opened the folder and there I found a little jade dragon from my [flight playground](https://ciaranlyons.com/til/2026/09/13/teaching-a-printed-dragon-to-fly). 🐉 😭

![A marbled jade dragon hovering above a dark circular dial engraved with gold contours.](agent-inbox-jade-dragon.png)

Project: [clyons/agent-inbox-til](https://github.com/clyons/agent-inbox-til).

Demo: [run locally](https://github.com/clyons/agent-inbox-til#try-it-locally).
