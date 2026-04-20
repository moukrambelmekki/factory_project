# Factory Project (SMMS)

Smart Monitoring & Maintenance System (SMMS) is a full-stack factory monitoring application.
It provides live machine telemetry, maintenance ticket management, role-based access, and manager/maintenance operational dashboards.

This repository now uses one single project README (this file) as requested.

## 1. What This Project Does

The system is built to support day-to-day operations in a small or medium manufacturing environment:

1. Monitor machine status and PLC metrics in real time.
2. Let operators report faults quickly.
3. Let maintenance teams accept, process, and resolve tickets.
4. Give managers a global live view of factory health.
5. Stream live updates through Socket.IO.

## 2. High-Level Architecture

The project has two main parts:

1. Backend (Node.js + Express + Socket.IO + MongoDB)
2. Frontend (static HTML/CSS/JS pages)

Current hosting mode supports both:

1. Monolithic mode: backend serves frontend static files.
2. Split mode: frontend runs on its own static server, backend remains API/socket server.

## 3. Repository Structure

```text
backend/
	server.js
	package.json
	package-lock.json
	.env
	.gitignore
	db/
		init.sql
	plc-modbus-sim/
		plc-simulator/
		data-collector/
		db/
		requirements.txt
		run_local.ps1
		stop_local.ps1

frontend/
	login.html
	dashboard.html
	manager.html
	Broyeur.html
	Atomiseur.html
	Presse.html
	Séchoir.html
	Imprimante.html
	Four.html
	Marpack.html
	assets/
		smms-logo.svg
		app-config.js
	package.json
	package-lock.json
	run_frontend.ps1
```

## 4. Roles and Access

### Manager

1. Views global factory state.
2. Manages users and machines.
3. Tracks alerts and maintenance progression.

### Maintenance

1. Sees all maintenance tickets.
2. Changes ticket state (`Pending` -> `In-Progress` -> `Resolved`).
3. Monitors machine and alert context.

### Operator

1. Logs into assigned machine page.
2. Submits machine fault reports.
3. Views live machine metrics.

## 5. Backend Details

Main backend file: `backend/server.js`

### Core technologies

1. Express for REST APIs.
2. Socket.IO for real-time events.
3. MongoDB native driver for persistence.
4. bcrypt for password hashing/verification.

### Main MongoDB collections

1. `users`
2. `machines`
3. `maintenance_tickets`
4. `plc_readings`
5. `plc_alerts`
6. `counters`

### Important API endpoints

Authentication:

1. `POST /api/login`
2. `POST /api/register`

Users and machines:

1. `GET /api/users`
2. `GET /machines`
3. `POST /api/machines`

Maintenance:

1. `POST /send_fault`
2. `GET /tickets`
3. `PUT /ticket/:id`

PLC:

1. `GET /api/plc/latest`
2. `GET /api/plc/machine/:machineId`
3. `GET /api/plc/alerts`

### Socket events

1. `factory_live_data`
2. `plc_alert`
3. `notify_maintenance`
4. `ticket_updated`

## 6. Frontend Details

Frontend is plain static pages with role-specific flows:

1. `login.html` handles authentication and role redirects.
2. `dashboard.html` is maintenance-focused.
3. `manager.html` is manager-focused.
4. Machine pages are operator-focused per assigned machine.

### Centralized frontend runtime config

File: `frontend/assets/app-config.js`

It defines:

1. `SMMS_CONFIG.API_BASE`
2. `SMMS_CONFIG.SOCKET_URL`
3. `smmsApiUrl(path)` helper

Default behavior:

1. If frontend runs on `localhost:5500`, backend defaults to `localhost:3000`.
2. Otherwise, same-origin is used.

## 7. Running Locally

### Prerequisites

1. Node.js 18+ recommended.
2. MongoDB running locally (or accessible remotely).

### Backend

```powershell
cd backend
npm install
node server.js
```

Backend default URL:

1. `http://localhost:3000`

### Frontend (split mode)

```powershell
cd frontend
npm install
npm run start
```

Frontend URL:

1. `http://localhost:5500/login.html`

Alternative:

```powershell
./run_frontend.ps1
```

## 8. Deployment Guidance

You do not have to use GitHub to host, but GitHub makes CI/CD easier.

Suggested production topology:

1. Frontend static host (Netlify/Cloudflare Pages/Nginx): `app.yourdomain.com`
2. Backend Node host (VPS/Render/Railway/Fly): `api.yourdomain.com`
3. MongoDB Atlas for database

Before production:

1. Set strict CORS allow-list.
2. Use HTTPS for frontend and backend.
3. Set production env vars (`MONGODB_URI`, DB name, server port).
4. Validate Socket.IO origin behavior.

## 9. Operational Notes and Troubleshooting

If live metrics are missing:

1. Verify backend responds: `GET /api/plc/latest`.
2. Verify browser reaches socket endpoint.
3. Confirm machine names match assigned machine names.
4. Check backend process is the updated one (not stale process on same port).

If frontend starts failing after port changes:

1. Check `frontend/assets/app-config.js`.
2. Confirm `API_BASE` and `SOCKET_URL` are correct for your environment.

## 10. Security Reminder

This project is functional for internal/testing usage.
For production hardening, prioritize:

1. Strong secret management.
2. Tight role-based API authorization.
3. Strict CORS and origin checks.
4. TLS everywhere.
5. Audit logging.

## 11. License

No explicit license file is currently included.
If you plan public distribution, add a proper `LICENSE` file.
