# Separate Frontend (Step 1 complete)

Frontend is now served independently while backend API/Socket stays on port 3000.

## Start backend

From `backend/`:

```powershell
node server.js
```

## Start frontend

From `frontend/`:

```powershell
npm run start
```

or:

```powershell
.\run_frontend.ps1
```

## URLs

- Frontend: http://localhost:5500/login.html
- Backend API/Socket: http://localhost:3000

## Configuration

All pages now read API/socket base from `assets/app-config.js`.

- `SMMS_CONFIG.API_BASE`
- `SMMS_CONFIG.SOCKET_URL`

Default behavior:

- If frontend runs on localhost:5500, backend defaults to localhost:3000.
- Otherwise it uses the same origin as the frontend host.
