# BetiMusic: Personal Google Drive Music Player

A personal coastal-themed music player built with Next.js, streaming MP3 and audio files directly from a Google Drive folder behind a simple PIN gate.

## Features

- **PIN Gate:** Simple 4-to-8 digit PIN protection using an HTTP-only signed session cookie.
- **Google Drive Sync:** Reads audio files directly from your Google Drive folder and streams with HTTP Range support for smooth seeking.
- **Tactile Vinyl Playlist Shelf:** Create, edit, and delete custom playlists with 5 coastal jacket themes, plus favorites and JSON backup/restore.
- **Draggable Dynamic Island:** Compact pill with Prev, Play/Pause, Next; drag to the left or right screen edge to auto-hide into a vertical edge handle; expand for seekbar, volume, sleep timer, shuffle, repeat, and Up Next queue.
- **Dark & Light Themes:** High-contrast nocturnal coastal dark mode by default with a working light mode toggle.
- **Responsive Mobile Layout:** Dedicated mobile bottom navigation bar and touch-friendly controls.

## Setup (Local & Vercel)

### 1. Prepare Your Google Drive Folder
1. Create a folder in Google Drive and upload your MP3/M4A files.
2. Right-click the folder -> **Share** -> **General access** -> set to **Anyone with the link (Viewer)**.
3. Copy the Folder ID from the URL:
   `https://drive.google.com/drive/folders/<THIS_IS_YOUR_FOLDER_ID>`

### 2. Get a Free Google Drive API Key
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. Open **APIs & Services** -> **Library**, search for **Google Drive API**, and click **Enable**.
3. Open **APIs & Services** -> **Credentials** -> **Create Credentials** -> **API Key**.
4. (Recommended) Click **Edit API key** -> **API restrictions** -> restrict it to **Google Drive API**.

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your values:

```env
GOOGLE_DRIVE_API_KEY=your_api_key
GOOGLE_DRIVE_FOLDER_ID=your_folder_id
PLAYER_PIN=1234
PIN_SESSION_SECRET=replace_with_a_long_random_string
```

### 4. Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

### 5. Deploy Free on Vercel
1. Push this folder to a GitHub repository.
2. Import the repository in [Vercel](https://vercel.com/).
3. Add the same 4 environment variables (`GOOGLE_DRIVE_API_KEY`, `GOOGLE_DRIVE_FOLDER_ID`, `PLAYER_PIN`, `PIN_SESSION_SECRET`) in **Project Settings -> Environment Variables**.
4. Click **Deploy**.
