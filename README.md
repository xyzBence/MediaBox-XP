# MediaBox XP

Download a YouTube video as MP4 or MP3, trim it, and preview the result on a Windows XP–inspired desktop that runs in your browser.

MediaBox XP runs a small Python server on your computer. Downloads and edits stay in the local `data/` folder. You need an internet connection to fetch videos, but you can edit saved files offline.

<img width="2556" height="1241" alt="Screenshot 2026-12-17 170536" src="https://github.com/user-attachments/assets/f73bd674-ad75-4a5f-bec2-2fc59f40f4c4" />


## Quick start

You'll need Python 3.10 or newer, pip, and a modern browser. Download or clone this repository, then open a terminal in the folder containing `main.py`.

### Linux

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -U "yt-dlp[default]" deno imageio-ffmpeg
.venv/bin/python main.py
```

### Windows PowerShell

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -U "yt-dlp[default]" deno imageio-ffmpeg
.\.venv\Scripts\python.exe main.py
```

After setup, run just the last command to start MediaBox XP. Your browser should open automatically. If it doesn't, open the `http://127.0.0.1` address printed in the terminal, including the port number.

Closing a desktop window leaves the app running. Wait for downloads and exports to finish, then press **Ctrl+C** in the terminal to stop the server.

## Download a video or song

Paste a YouTube video or Shorts link into **Address** and click **Fetch video**. Check the thumbnail, title, channel, and duration, then choose a format.

| Format | What you get |
| --- | --- |
| **MP4 Video** | The highest available resolution is selected by default. Compare resolution, frame rate, and estimated size before downloading. |
| **MP3 Audio** | MediaBox XP selects the best available audio stream and encodes it as a 320 kbps MP3. The source determines the actual sound quality. |

<img width="1592" height="1195" alt="Screenshot 2026-12-17 170611" src="https://github.com/user-attachments/assets/f433a6d6-dcf4-4692-8c99-c58163106f9c" />

Click **Download MP4** or **Download MP3**. The progress bar tracks the download and processing stages. Sizes marked with `~` are estimates that include audio.

## Manage downloads

Open **Downloads** from the desktop or Start menu. You can keep it beside the downloader, drag either window by its title bar, or double-click the title bar to maximize or restore it.

<img width="2313" height="1162" alt="Screenshot 2026-12-17 170815" src="https://github.com/user-attachments/assets/0ce25598-431f-4ce4-8482-2661b378334c" />

Each file has two actions. **Download** saves a separate copy through your browser. **Edit** opens the built-in Media Editor.

> [!WARNING]
> **Clear downloads** permanently deletes all MP3 and MP4 files directly inside `data/` after confirmation. This includes edited copies and files you placed there yourself. Save anything you want to keep outside that folder first.

## Trim audio and video

Play the file and click **Set start here** and **Set end here** to mark a section. You can also drag the sliders or enter times in seconds. The blue parts of the timeline show what you'll keep.

<img width="1910" height="1105" alt="Screenshot 2026-12-17 170838" src="https://github.com/user-attachments/assets/22f728f1-8706-41f4-8585-ad4c1614619e" />

| Mode | Example with a 60-second recording and a selection from 10 to 25 seconds |
| --- | --- |
| **Keep selection** | Save just the selected 15 seconds. |
| **Remove selection** | Join the first 10 seconds to the last 35 seconds, creating a 45-second recording. |

Click **Preview** to watch or listen to the result. Use **Reset** to start over. When you're ready, choose a name under **Save as** and click **Save**.

The edited copy appears in **Downloads** alongside the original. For example, `Interview.mp4` becomes `Interview (Edited).mp4`. If the name is taken, MediaBox XP adds a number.

## Troubleshooting

- **Preview or Save is disabled.** Check that the start comes before the end and that each section you keep is at least 0.05 seconds long.
- **A video won't play in the editor.** Browser playback depends on the codecs in the file. Try another browser.
- **A download stops working.** Run the install command again to update the dependencies, restart MediaBox XP, and fetch the link again.
- **Saving a large video takes time.** FFmpeg re-encodes edited video as H.264 with AAC audio. Export time depends on resolution, duration, and your hardware.

## How it works

The Python server listens only on `127.0.0.1`. The desktop uses HTML, CSS, and vanilla JavaScript. [yt-dlp](https://github.com/yt-dlp/yt-dlp) fetches media with JavaScript support from [Deno](https://deno.com/). [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg) supplies FFmpeg for combining streams, encoding audio, and exporting edits.

Use MediaBox XP only for content you own or have permission to download and edit.
