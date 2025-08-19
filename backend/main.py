from __future__ import annotations

import uuid
from typing import Dict, List, Optional, Tuple

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


# -----------------------------
# Models
# -----------------------------


GRID_SIZE = 100


class DriverStatus(str):
    AVAILABLE = "available"
    ON_TRIP = "on_trip"
    OFFLINE = "offline"


class RideStatus(str):
    WAITING = "waiting"
    ASSIGNED = "assigned"
    REJECTED = "rejected"
    COMPLETED = "completed"
    FAILED = "failed"


class Driver(BaseModel):
    id: str
    x: int
    y: int
    status: str = DriverStatus.AVAILABLE
    # Number of completed rides (used for fairness)
    completed_rides: int = 0
    # A driver can have one pending ride assignment awaiting accept/reject
    pending_ride_id: Optional[str] = None
    # Current ride when accepted and moving
    current_ride_id: Optional[str] = None


class Rider(BaseModel):
    id: str
    pickup_x: int
    pickup_y: int
    dropoff_x: int
    dropoff_y: int


class Ride(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    rider_id: str
    pickup_x: int
    pickup_y: int
    dropoff_x: int
    dropoff_y: int
    status: str = RideStatus.WAITING
    assigned_driver_id: Optional[str] = None
    # Dispatch candidate order and progress
    candidate_driver_ids: List[str] = Field(default_factory=list)
    candidate_index: int = 0
    # Trip stage: "to_pickup" or "to_dropoff" once accepted
    stage: Optional[str] = None


class AddDriverRequest(BaseModel):
    id: str
    x: int
    y: int


class AddRiderRequest(BaseModel):
    id: str
    pickup_x: int
    pickup_y: int
    dropoff_x: int
    dropoff_y: int


class RequestRideBody(BaseModel):
    rider_id: str


class DirectRideBody(BaseModel):
    pickup_x: int
    pickup_y: int
    dropoff_x: int
    dropoff_y: int


class DriverRespondBody(BaseModel):
    accept: bool


class SystemState(BaseModel):
    tick: int
    grid_size: int
    drivers: List[Driver]
    riders: List[Rider]
    rides: List[Ride]


# -----------------------------
# In-memory state
# -----------------------------


drivers: Dict[str, Driver] = {}
riders: Dict[str, Rider] = {}
rides: Dict[str, Ride] = {}
waiting_ride_ids: List[str] = []
current_tick: int = 0


# -----------------------------
# Utility functions
# -----------------------------


def clamp_to_grid(x: int, y: int) -> Tuple[int, int]:
    return max(0, min(GRID_SIZE - 1, x)), max(0, min(GRID_SIZE - 1, y))


def manhattan_distance(ax: int, ay: int, bx: int, by: int) -> int:
    return abs(ax - bx) + abs(ay - by)


def compute_driver_score(driver: Driver, pickup_x: int, pickup_y: int, fairness_weight: float = 1.0) -> float:
    eta = manhattan_distance(driver.x, driver.y, pickup_x, pickup_y)
    fairness_penalty = fairness_weight * driver.completed_rides
    return eta + fairness_penalty


def eligible_available_drivers() -> List[Driver]:
    # Exclude drivers with pending rides to avoid double-assign
    return [
        d
        for d in drivers.values()
        if d.status == DriverStatus.AVAILABLE and d.pending_ride_id is None
    ]


def order_driver_candidates(pickup_x: int, pickup_y: int) -> List[str]:
    candidates = eligible_available_drivers()
    candidates.sort(key=lambda d: compute_driver_score(d, pickup_x, pickup_y))
    return [d.id for d in candidates]


def attempt_dispatch(ride: Ride) -> None:
    # If already has candidates, try next; otherwise compute candidates
    if not ride.candidate_driver_ids:
        ride.candidate_driver_ids = order_driver_candidates(ride.pickup_x, ride.pickup_y)
        ride.candidate_index = 0

    while ride.candidate_index < len(ride.candidate_driver_ids):
        driver_id = ride.candidate_driver_ids[ride.candidate_index]
        ride.candidate_index += 1
        driver = drivers.get(driver_id)
        if driver is None:
            continue
        if driver.status != DriverStatus.AVAILABLE or driver.pending_ride_id is not None:
            continue
        # Assign pending to driver
        driver.pending_ride_id = ride.id
        ride.assigned_driver_id = driver.id
        ride.status = RideStatus.ASSIGNED
        return

    # No candidates left
    ride.status = RideStatus.FAILED


def finalize_accept(driver: Driver, ride: Ride) -> None:
    driver.status = DriverStatus.ON_TRIP
    driver.current_ride_id = ride.id
    driver.pending_ride_id = None
    ride.stage = "to_pickup"


def handle_reject(driver: Driver, ride: Ride) -> None:
    driver.pending_ride_id = None
    ride.assigned_driver_id = None
    ride.status = RideStatus.WAITING
    # Try next candidate immediately
    attempt_dispatch(ride)
    if ride.status == RideStatus.FAILED:
        # Keep it out of waiting queue
        if ride.id in waiting_ride_ids:
            waiting_ride_ids.remove(ride.id)


def advance_driver_towards(driver: Driver, target_x: int, target_y: int) -> None:
    # Move one unit towards target per tick using Manhattan path
    if driver.x != target_x:
        driver.x += 1 if target_x > driver.x else -1
    elif driver.y != target_y:
        driver.y += 1 if target_y > driver.y else -1


def on_tick_move() -> None:
    global current_tick
    current_tick += 1

    # Move drivers on trip and update rides
    for driver in drivers.values():
        if driver.status != DriverStatus.ON_TRIP or not driver.current_ride_id:
            continue
        ride = rides.get(driver.current_ride_id)
        if not ride:
            # Safety: clear invalid state
            driver.status = DriverStatus.AVAILABLE
            driver.current_ride_id = None
            continue

        if ride.stage == "to_pickup":
            advance_driver_towards(driver, ride.pickup_x, ride.pickup_y)
            if driver.x == ride.pickup_x and driver.y == ride.pickup_y:
                ride.stage = "to_dropoff"
        elif ride.stage == "to_dropoff":
            advance_driver_towards(driver, ride.dropoff_x, ride.dropoff_y)
            if driver.x == ride.dropoff_x and driver.y == ride.dropoff_y:
                # Complete the ride
                ride.status = RideStatus.COMPLETED
                driver.status = DriverStatus.AVAILABLE
                driver.current_ride_id = None
                driver.completed_rides += 1

    # After movements, try to dispatch waiting rides
    to_remove: List[str] = []
    for ride_id in waiting_ride_ids:
        ride = rides.get(ride_id)
        if not ride:
            to_remove.append(ride_id)
            continue
        if ride.status != RideStatus.WAITING:
            to_remove.append(ride_id)
            continue
        attempt_dispatch(ride)
        if ride.status != RideStatus.WAITING:
            to_remove.append(ride_id)

    for ride_id in to_remove:
        if ride_id in waiting_ride_ids:
            waiting_ride_ids.remove(ride_id)


# -----------------------------
# FastAPI app
# -----------------------------


app = FastAPI(title="Ride Dispatch System")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/state", response_model=SystemState)
def get_state() -> SystemState:
    return SystemState(
        tick=current_tick,
        grid_size=GRID_SIZE,
        drivers=list(drivers.values()),
        riders=list(riders.values()),
        rides=list(rides.values()),
    )


@app.post("/drivers")
def add_driver(body: AddDriverRequest) -> Driver:
    if body.id in drivers:
        raise HTTPException(status_code=400, detail="Driver ID already exists")
    x, y = clamp_to_grid(body.x, body.y)
    driver = Driver(id=body.id, x=x, y=y)
    drivers[driver.id] = driver
    return driver


@app.delete("/drivers/{driver_id}")
def remove_driver(driver_id: str) -> dict:
    driver = drivers.pop(driver_id, None)
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    return {"ok": True}


@app.post("/riders")
def add_rider(body: AddRiderRequest) -> Rider:
    if body.id in riders:
        raise HTTPException(status_code=400, detail="Rider ID already exists")
    px, py = clamp_to_grid(body.pickup_x, body.pickup_y)
    dx, dy = clamp_to_grid(body.dropoff_x, body.dropoff_y)
    rider = Rider(id=body.id, pickup_x=px, pickup_y=py, dropoff_x=dx, dropoff_y=dy)
    riders[rider.id] = rider
    return rider


@app.delete("/riders/{rider_id}")
def remove_rider(rider_id: str) -> dict:
    rider = riders.pop(rider_id, None)
    if not rider:
        raise HTTPException(status_code=404, detail="Rider not found")
    return {"ok": True}


@app.post("/rides")
def request_ride(body: RequestRideBody) -> Ride:
    rider = riders.get(body.rider_id)
    if not rider:
        raise HTTPException(status_code=404, detail="Rider not found")
    ride = Ride(
        rider_id=rider.id,
        pickup_x=rider.pickup_x,
        pickup_y=rider.pickup_y,
        dropoff_x=rider.dropoff_x,
        dropoff_y=rider.dropoff_y,
    )
    rides[ride.id] = ride

    attempt_dispatch(ride)
    if ride.status == RideStatus.WAITING:
        waiting_ride_ids.append(ride.id)
    return ride


@app.post("/rides/direct")
def request_ride_direct(body: DirectRideBody) -> Ride:
    px, py = clamp_to_grid(body.pickup_x, body.pickup_y)
    dx, dy = clamp_to_grid(body.dropoff_x, body.dropoff_y)
    ride = Ride(
        rider_id="(direct)",
        pickup_x=px,
        pickup_y=py,
        dropoff_x=dx,
        dropoff_y=dy,
    )
    rides[ride.id] = ride

    attempt_dispatch(ride)
    if ride.status == RideStatus.WAITING:
        waiting_ride_ids.append(ride.id)
    return ride


@app.post("/drivers/{driver_id}/respond")
def driver_respond(driver_id: str, body: DriverRespondBody) -> dict:
    driver = drivers.get(driver_id)
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    if not driver.pending_ride_id:
        raise HTTPException(status_code=400, detail="No pending ride for driver")
    ride = rides.get(driver.pending_ride_id)
    if not ride:
        driver.pending_ride_id = None
        raise HTTPException(status_code=404, detail="Ride not found")

    if body.accept:
        finalize_accept(driver, ride)
        return {"accepted": True, "ride_id": ride.id}
    else:
        handle_reject(driver, ride)
        return {"accepted": False, "ride_id": ride.id}


@app.post("/tick")
def tick() -> SystemState:
    on_tick_move()
    # After movement, try dispatching any newly waiting rides
    for ride in list(rides.values()):
        if ride.status == RideStatus.WAITING and ride.id not in waiting_ride_ids:
            waiting_ride_ids.append(ride.id)

    return get_state()


