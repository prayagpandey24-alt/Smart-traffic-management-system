
# 🚦 Smart Traffic Management System – AI Powered

An intelligent traffic monitoring and management system designed to improve traffic flow using Artificial Intelligence, Computer Vision, and smart traffic signal simulation.

## 📌 Project Overview

The Smart Traffic Management System is an AI-powered application that monitors vehicle movement, detects traffic density, and simulates intelligent traffic signal control.

The project aims to demonstrate how AI and modern technologies can help manage traffic congestion and improve road traffic monitoring.

## ✨ Key Features

- 🚗 AI-Based Vehicle Detection
- 📊 Automatic Vehicle Counting
- 🚦 Intelligent Traffic Signal Simulation
- 📈 Traffic Density Analysis
- 🚑 Emergency Vehicle Priority
- 🗺️ Interactive Traffic Monitoring Map
- 📉 Traffic Analytics Dashboard
- 📁 Traffic Reports and CSV Export
- 🔐 Admin Login and Authentication
- 💾 Database Management

## 🧠 AI Vehicle Detection

The system uses Python, OpenCV, and a suitable YOLO object detection model to identify vehicles from uploaded traffic videos.

Supported vehicle categories:
- Cars
- Motorcycles
- Buses
- Trucks

The system calculates vehicle counts and estimates traffic density.

## 🚦 Smart Traffic Signal Management

The application includes a four-way traffic signal simulation:

- North
- South
- East
- West

Signal timing adjusts according to traffic density.

It also includes emergency vehicle priority simulation with safe signal transitions.

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| React.js | Frontend |
| JavaScript | Application Logic |
| Python | Backend and AI |
| Flask | REST API |
| OpenCV | Vehicle Detection |
| YOLO | Object Detection |
| SQLite | Database |
| Chart.js | Analytics |
| Leaflet.js | Interactive Maps |

## 📂 Project Structure

```text
Smart-Traffic-Management-System/
│
├── frontend/
├── backend/
├── ai_detection/
├── database/
├── uploads/
├── reports/
├── README.md
├── requirements.txt
├── .gitignore
└── .env.example
```

## ⚙️ Installation and Setup

### Prerequisites

Install the following:

- Python 3.10+
- Node.js and npm
- Git
- VS Code (recommended)

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR-USERNAME/Smart-Traffic-Management-System.git
```

### 2. Open Project Folder

```bash
cd Smart-Traffic-Management-System
```

### 3. Setup Backend

```bash
cd backend
python -m venv venv
```

Activate virtual environment on Windows:

```powershell
venv\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Start backend:

```bash
python app.py
```

### 4. Setup Frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed in your terminal.

*Note: Follow the actual project configuration and AI model setup instructions.*

## 📊 Main Modules

1. Admin Dashboard
2. AI Vehicle Detection
3. Traffic Density Monitoring
4. Smart Traffic Signal Control
5. Emergency Vehicle Management
6. Traffic Monitoring Map
7. Analytics and Reports

## 🔮 Future Improvements

- Real-time CCTV integration.
- Advanced AI traffic prediction.
- Number plate recognition.
- Mobile application.
- Cloud-based traffic monitoring.
- Integration with authorized smart city infrastructure.

## ⚠️ Project Limitations

This project is designed for educational purposes and traffic signal simulation.

It does not directly control real-world traffic signals.

Actual vehicle detection requires a configured AI model and compatible computer resources. Live traffic information requires an appropriate external data source.

## 👨‍💻 Developer

**Project Name:** Smart Traffic Management System

**Category:** Artificial Intelligence / Full Stack Development

**Purpose:** Computer Science College Project

---

⭐ If you find this project interesting, consider giving the repository a star!

**Smart Traffic Management System – Making Traffic Monitoring Smarter.**

