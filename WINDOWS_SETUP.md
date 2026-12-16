# MetroPulse AI — Windows Installation & Local YOLO Setup Guide

This guide explains how to install, configure, and run the complete Smart Traffic Management System locally on Windows 10/11 for college demonstration and portfolio showcase.

## 1. Prerequisites

1. **Node.js (v20 LTS or v22 LTS)**: Download from https://nodejs.org/
2. **Python (3.10 – 3.12)**: Download from https://www.python.org/downloads/windows/ (check **"Add Python to PATH"** during installation).
3. **FFmpeg**: Install via Winget (`winget install Gyan.FFmpeg`) or add `ffmpeg.exe` / `ffprobe.exe` to your Windows `PATH`.

## 2. Install Application Dependencies

Open **PowerShell** or **Command Prompt** in the project folder:

```powershell
npm install
```

## 3. Install Python OpenCV + YOLOv8 (For Local Offline AI Detection)

Create a Python virtual environment and install the computer vision dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install -r ai_detector\requirements.txt
```

On the first video run, Ultralytics will automatically download the pretrained `yolov8n.pt` COCO weights (~6 MB).

## 4. Configure Environment Variables

Copy `.env.example` to `.env`:

```powershell
copy .env.example .env
```

- Set `GEMINI_API_KEY` if you also want to use the Server AI Frame Vision engine.
- Optionally set `ADMIN_DEFAULT_USERNAME` and `ADMIN_DEFAULT_PASSWORD`, or leave them blank to create your administrator account interactively on first launch.

## 5. Run the Software

```powershell
npm run dev
```

Open your browser to **http://localhost:3000**.

- The SQLite database is automatically initialized at `data/traffic_control.db`.
- Uploaded videos and annotated detection frames are saved under `uploads/`.
