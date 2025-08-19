## Ride Dispatch System

A simplified ride-hailing simulation: FastAPI backend + Next.js frontend. The city is a 100×100 grid; time advances manually via a Tick action.

### Run locally

Requirements
- Python 3.11+
- Node.js 18+

Backend (FastAPI):
```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn backend.main:app --reload
```

Frontend (Next.js):
```bash
npm install
npm run dev
# open http://localhost:3000
```

By default the UI calls the API at `http://127.0.0.1:8000`. You can override with `NEXT_PUBLIC_API_BASE`.

### UI Features

- Add/remove drivers and riders
- Request rides for riders, or create a direct ride with explicit pickup/dropoff
- Driver accept/reject controls (to exercise fallback logic)
- Advance time with Next Tick; simple grid visualization of drivers/riders/stops

### API Overview

- `GET /state` → current snapshot `{ tick, grid_size, drivers, riders, rides }`
- `POST /drivers` `{ id, x, y }` → add a driver
- `DELETE /drivers/{id}` → remove a driver
- `POST /drivers/{id}/respond` `{ accept: boolean }` → driver accepts or rejects their pending assignment
- `POST /riders` `{ id, pickup_x, pickup_y, dropoff_x, dropoff_y }` → add rider
- `DELETE /riders/{id}` → remove rider
- `POST /rides` `{ rider_id }` → request a ride for an existing rider (pickup from rider pickup_x/pickup_y to their dropoff)
- `POST /rides/direct` `{ pickup_x, pickup_y, dropoff_x, dropoff_y }` → request a ride without creating a rider
- `POST /tick` → advance time by one tick (moves drivers, updates rides, retries dispatch)

### Dispatch Logic

Goals: low ETA, fairness, efficiency, with a fallback on rejection.

- Candidates: all available drivers without a pending assignment
- Score: ETA to pickup (Manhattan distance) + fairness penalty
  - `score = distance(driver → pickup) + fairness_weight * driver.completed_rides`
  - Lower score is better; defaults to `fairness_weight = 1.0`
- Ranking: sort by score ascending to create a candidate list
- Assignment flow:
  1. The best driver is offered the ride (becomes their pending ride)
  2. Driver responds via `POST /drivers/{id}/respond`
     - Accept → driver goes `on_trip`, ride stage `to_pickup`
     - Reject → immediately try the next candidate
  3. If no candidates remain, ride becomes `failed`

### Movement & Time

- Grid: 100×100, coordinates clamped to `[0, 99]`
- Speed: 1 unit per tick (Manhattan). On each `/tick`:
  - `to_pickup`: driver moves toward pickup; upon arrival, stage switches to `to_dropoff`
  - `to_dropoff`: driver moves toward dropoff; upon arrival, ride `completed`, driver becomes `available`, `completed_rides += 1`
- After each tick, waiting rides are (re)attempted for dispatch

### Assumptions & Simplifications

- In-memory state only; no database
- No authentication or real-time sockets
- Drivers explicitly accept/reject via the UI to demonstrate fallback behavior
- Simple fairness metric based on completed rides; easy to extend

### Extensibility Ideas

- Make fairness time-decayed or region-aware
- Batched dispatching and capacity constraints
- Driver shifts, surge areas, multi-rider pooling
