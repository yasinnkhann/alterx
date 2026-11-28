# Alterx

> **Next-Gen Studio AI Photo & Motion Video Engine**  
> Run unlimited, free, 100% private Photo & Video AI locally on Apple Silicon (MLX GPU), or scale seamlessly in the cloud with Cloudinary.

Live Web App: **[alterx.vercel.app](https://alterx.vercel.app)**  
GitHub: **[github.com/yasinnkhann/alterx](https://github.com/yasinnkhann/alterx)**

---

## Features

- **Photo | Motion Dual-Mode Studio**:
  - **Photo Studio**: Local Apple Silicon MLX (`FLUX.2 Klein 4B`, `Qwen Image 2.1 Turbo`, SeedVR2 2× upscale, FIBO transparent cutout) + Cloud Photoshop layers via Cloudinary.
  - **Motion Studio (Video AI)**:
    - **Shorts Clipper & Captions**: Paste a YouTube / Podcast / X link (`yt-dlp`) or upload any MP4/MOV → `$0` local `mlx-whisper` transcription, Ollama viral highlight finder, 1-click **Batch Export**, 2-Speaker Split-Screen or Face-Tracking 9:16 crop, live caption overlay preview, Hook Banner + Retention Progress Bar + `@Handle` watermark, Studio Voice Polish (`-14 LUFS`), auto-ducked royalty-free background music, and Cloudinary Cloud fallback.
    - **Faceless YouTube Shorts Studio**: Type one topic → Ollama writes a punchy script & scene storyboard → free local `Kokoro-82M` MLX AI voiceover → `FLUX.2 Klein 4B` 9:16 artwork → 2.5D Ken Burns animation → word-synced kinetic captions & auto-ducked music → ready-to-post 1080×1920 MP4 + Auto YouTube Upload Kit (titles, description, tags, pinned comment & 1-click Photo Studio thumbnail frame).
    - **Animate Photo (Photo → Video)**: Send any photo directly from Photo Studio or upload fresh. Instant 2.5D Camera Motion (~3s), Living Portrait (`FasterLivePortrait-MLX` with presets or webcam), and Text → AI Video (`mlx-video` 16GB-tuned `Wan2.1 1.3B` & `LTX-2`).
- **Lazy + Remember Connection**: Zero wasteful background probing; auto-reconnects smoothly for returning local users.
- **Pro Studio Shortcuts**:
  - `Space` (hold): Peek at original unedited photo.
  - `⌘ + Enter` / `Ctrl + Enter`: Trigger generation instantly.
  - `Esc`: Dismiss modals and drawers.
- **Unified Local Library**: Auto-saves rendered PNGs and MP4s (with thumbnails & Range playback) to `~/Pictures/Alterx`.

---

## Quick Start (Web App)

```bash
npm install
npm run dev
```

Visit `http://localhost:5173`.

---

## Local Mac AI Acceleration (Apple Silicon)

To run FLUX.1 Fill directly on your Mac GPU with $0 API fees and full privacy:

```bash
# One-line automated quickstart (installs uv + mflux, launches daemon)
npm run local-ai
```

Or run in the background on startup:

```bash
bash local-server/install-autostart.sh
```

To stop:

```bash
bash local-server/uninstall-autostart.sh
```

---

## Tech Stack

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS, Lucide Icons
- **Local AI Engine**: Python 3.12+, MLX (`mflux`), FLUX.1 Fill Dev / Schnell
- **Cloud Infrastructure**: Cloudinary AI Transforms, Vercel Edge Hosting
