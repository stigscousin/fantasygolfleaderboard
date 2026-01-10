# 🍺 Miller Lite Shithole Fraternity Tour

Fantasy Golf League Web Application - 2025 Season

## Prerequisites

- **Node.js** 18+ 
- **PostgreSQL** 14+

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Set Up PostgreSQL

Make sure PostgreSQL is running. By default, the app connects with:
- Host: `localhost`
- Port: `5432`
- User: `postgres`
- Password: `postgres`

You can override these with environment variables:
```bash
export PGHOST=localhost
export PGPORT=5432
export PGUSER=postgres
export PGPASSWORD=yourpassword
```

### 3. Initialize Database

This creates the `millerlite` database and runs the schema:

```bash
npm run db:init
```

### 4. Seed Data from Excel

This imports all tournament, player, result, and pick data from the Excel file:

```bash
npm run seed
```

### 5. Start the Server

```bash
npm start
```

Or for development with auto-reload:
```bash
npm run dev
```

Visit **http://localhost:3000** to see the app!

## API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/standings` | Overall leaderboard |
| `GET /api/tournaments` | All tournaments |
| `GET /api/tournaments/:id/results` | PGA results for a tournament |
| `GET /api/tournaments/:id/picks` | Fantasy picks for a tournament |
| `GET /api/players` | All fantasy players |
| `GET /api/players/:id` | Player details with pick history |
| `GET /api/standings/weekly` | Week-by-week cumulative standings |
| `GET /api/health` | Health check |

## Database Schema

- **players** - Fantasy league participants
- **golfers** - PGA Tour professionals
- **tournaments** - 2025 tournament schedule
- **tournament_results** - Actual PGA results per tournament
- **picks** - Player picks with earnings/bonuses
- **bonuses** - Bonus tier configuration

## Tech Stack

- **Backend**: Node.js, Express, pg (PostgreSQL)
- **Frontend**: Vanilla JS, CSS (no framework)
- **Database**: PostgreSQL
- **Data Import**: xlsx library

## Features

- 📊 Live standings leaderboard
- 🏌️ Tournament schedule with purse info
- 👤 Player profiles with pick history
- 💰 Earnings + bonus tracking
- 📱 Responsive design
- 🎨 Miller Lite themed UI

---

*It's Miller Time 🍺*



