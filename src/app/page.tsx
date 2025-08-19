"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Driver = {
  id: string;
  x: number;
  y: number;
  status: "available" | "on_trip" | "offline";
  completed_rides: number;
  pending_ride_id?: string | null;
  current_ride_id?: string | null;
};

type Rider = {
  id: string;
  pickup_x: number;
  pickup_y: number;
  dropoff_x: number;
  dropoff_y: number;
};

type Ride = {
  id: string;
  rider_id: string;
  pickup_x: number;
  pickup_y: number;
  dropoff_x: number;
  dropoff_y: number;
  status: "waiting" | "assigned" | "rejected" | "completed" | "failed";
  assigned_driver_id?: string | null;
  stage?: "to_pickup" | "to_dropoff" | null;
};

type State = {
  tick: number;
  grid_size: number;
  drivers: Driver[];
  riders: Rider[];
  rides: Ride[];
};

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://127.0.0.1:8000";

export default function Home() {
  const [state, setState] = useState<State | null>(null);
  const [driverForm, setDriverForm] = useState({ id: "d1", x: 0, y: 0 });
  const [riderForm, setRiderForm] = useState({ id: "r1", px: 0, py: 0, dx: 5, dy: 5 });
  const [directRideForm, setDirectRideForm] = useState({ px: 0, py: 0, dx: 5, dy: 5 });

  const fetchState = useCallback(async () => {
    const res = await fetch(`${API_BASE}/state`);
    const data = (await res.json()) as State;
    setState(data);
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  const handleAddDriver = async () => {
    await fetch(`${API_BASE}/drivers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: driverForm.id, x: Number(driverForm.x), y: Number(driverForm.y) }),
    });
    await fetchState();
  };

  const handleRemoveDriver = async (id: string) => {
    await fetch(`${API_BASE}/drivers/${id}`, { method: "DELETE" });
    await fetchState();
  };

  const handleAddRider = async () => {
    await fetch(`${API_BASE}/riders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: riderForm.id, pickup_x: Number(riderForm.px), pickup_y: Number(riderForm.py), dropoff_x: Number(riderForm.dx), dropoff_y: Number(riderForm.dy) }),
    });
    await fetchState();
  };

  const handleRemoveRider = async (id: string) => {
    await fetch(`${API_BASE}/riders/${id}`, { method: "DELETE" });
    await fetchState();
  };

  const handleRequestRide = async (riderId: string) => {
    await fetch(`${API_BASE}/rides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rider_id: riderId }),
    });
    await fetchState();
  };

  const handleRequestRideDirect = async () => {
    await fetch(`${API_BASE}/rides/direct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pickup_x: Number(directRideForm.px), pickup_y: Number(directRideForm.py), dropoff_x: Number(directRideForm.dx), dropoff_y: Number(directRideForm.dy) }),
    });
    await fetchState();
  };

  const handleRespond = async (driverId: string, accept: boolean) => {
    await fetch(`${API_BASE}/drivers/${driverId}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    });
    await fetchState();
  };

  const handleTick = async () => {
    await fetch(`${API_BASE}/tick`, { method: "POST" });
    await fetchState();
  };

  const gridSize = state?.grid_size ?? 100;
  const cellSize = 4; // px per grid cell for simple visualization
  const canvasSize = gridSize * cellSize;

  const driversById = useMemo(() => new Map(state?.drivers.map(d => [d.id, d]) ?? []), [state]);

  return (
    <div className="min-h-screen p-4 space-y-6">
      <h1 className="text-xl font-bold">Ride Dispatch System</h1>

      <div className="flex gap-6 flex-wrap">
        <div className="space-y-2 p-3 border rounded">
          <h2 className="font-semibold">Drivers</h2>
          <div className="flex gap-2 items-center">
            <label htmlFor="driver-id" className="text-sm">ID</label>
            <input id="driver-id" className="border px-2 py-1 w-20" placeholder="id" value={driverForm.id} onChange={e => setDriverForm(v => ({ ...v, id: e.target.value }))} />
            <label htmlFor="driver-x" className="text-sm">x</label>
            <input id="driver-x" className="border px-2 py-1 w-16" placeholder="x" type="number" value={driverForm.x} onChange={e => setDriverForm(v => ({ ...v, x: Number(e.target.value) }))} />
            <label htmlFor="driver-y" className="text-sm">y</label>
            <input id="driver-y" className="border px-2 py-1 w-16" placeholder="y" type="number" value={driverForm.y} onChange={e => setDriverForm(v => ({ ...v, y: Number(e.target.value) }))} />
            <button className="px-2 py-1 border rounded" onClick={handleAddDriver}>Add</button>
          </div>
          <div className="space-y-1">
            {state?.drivers.map(d => (
              <div key={d.id} className="flex items-center gap-2 text-sm">
                <span>{d.id}</span>
                <span>({d.x},{d.y})</span>
                <span>{d.status}</span>
                {d.pending_ride_id && (
                  <>
                    <button className="px-1 border rounded" onClick={() => handleRespond(d.id, true)}>Accept</button>
                    <button className="px-1 border rounded" onClick={() => handleRespond(d.id, false)}>Reject</button>
                  </>
                )}
                <button className="ml-auto px-1 border rounded" onClick={() => handleRemoveDriver(d.id)}>Remove</button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2 p-3 border rounded">
          <h2 className="font-semibold">Riders</h2>
          <div className="flex gap-2 items-center">
            <label htmlFor="rider-id" className="text-sm">ID</label>
            <input id="rider-id" className="border px-2 py-1 w-20" placeholder="id" value={riderForm.id} onChange={e => setRiderForm(v => ({ ...v, id: e.target.value }))} />
            <label htmlFor="rider-px" className="text-sm">px</label>
            <input id="rider-px" className="border px-2 py-1 w-16" placeholder="px" type="number" value={riderForm.px} onChange={e => setRiderForm(v => ({ ...v, px: Number(e.target.value) }))} />
            <label htmlFor="rider-py" className="text-sm">py</label>
            <input id="rider-py" className="border px-2 py-1 w-16" placeholder="py" type="number" value={riderForm.py} onChange={e => setRiderForm(v => ({ ...v, py: Number(e.target.value) }))} />
            <label htmlFor="rider-dx" className="text-sm">dx</label>
            <input id="rider-dx" className="border px-2 py-1 w-16" placeholder="dx" type="number" value={riderForm.dx} onChange={e => setRiderForm(v => ({ ...v, dx: Number(e.target.value) }))} />
            <label htmlFor="rider-dy" className="text-sm">dy</label>
            <input id="rider-dy" className="border px-2 py-1 w-16" placeholder="dy" type="number" value={riderForm.dy} onChange={e => setRiderForm(v => ({ ...v, dy: Number(e.target.value) }))} />
            <button className="px-2 py-1 border rounded" onClick={handleAddRider}>Add</button>
          </div>
          <div className="space-y-1">
            {state?.riders.map(r => (
              <div key={r.id} className="flex items-center gap-2 text-sm">
                <span>{r.id}</span>
                <span>P({r.pickup_x},{r.pickup_y})→D({r.dropoff_x},{r.dropoff_y})</span>
                <button className="px-1 border rounded" onClick={() => handleRequestRide(r.id)}>Request Ride</button>
                <button className="px-1 border rounded" onClick={() => handleRemoveRider(r.id)}>Remove</button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2 p-3 border rounded">
          <h2 className="font-semibold">Direct Ride</h2>
          <div className="flex gap-2 items-center">
            <label htmlFor="direct-px" className="text-sm">px</label>
            <input id="direct-px" className="border px-2 py-1 w-16" placeholder="px" type="number" value={directRideForm.px} onChange={e => setDirectRideForm(v => ({ ...v, px: Number(e.target.value) }))} />
            <label htmlFor="direct-py" className="text-sm">py</label>
            <input id="direct-py" className="border px-2 py-1 w-16" placeholder="py" type="number" value={directRideForm.py} onChange={e => setDirectRideForm(v => ({ ...v, py: Number(e.target.value) }))} />
            <label htmlFor="direct-dx" className="text-sm">dx</label>
            <input id="direct-dx" className="border px-2 py-1 w-16" placeholder="dx" type="number" value={directRideForm.dx} onChange={e => setDirectRideForm(v => ({ ...v, dx: Number(e.target.value) }))} />
            <label htmlFor="direct-dy" className="text-sm">dy</label>
            <input id="direct-dy" className="border px-2 py-1 w-16" placeholder="dy" type="number" value={directRideForm.dy} onChange={e => setDirectRideForm(v => ({ ...v, dy: Number(e.target.value) }))} />
            <button className="px-2 py-1 border rounded" onClick={handleRequestRideDirect}>Request</button>
          </div>
        </div>

        <div className="space-y-2 p-3 border rounded min-w-48">
          <h2 className="font-semibold">Controls</h2>
          <div className="flex gap-2 items-center">
            <button className="px-2 py-1 border rounded" onClick={handleTick}>Next Tick</button>
            <button className="px-2 py-1 border rounded" onClick={fetchState}>Refresh</button>
            <span>Tick: {state?.tick ?? 0}</span>
          </div>
        </div>
      </div>

      <div className="p-3 border rounded">
        <h2 className="font-semibold mb-2">Grid</h2>
        <div
          className="relative bg-white border"
          style={{
            width: canvasSize,
            height: canvasSize,
            backgroundSize: `${cellSize}px ${cellSize}px`,
            backgroundImage:
              `linear-gradient(to right, #e5e7eb 1px, transparent 1px), linear-gradient(to bottom, #e5e7eb 1px, transparent 1px)`,
          }}
        >
          {/* Simple dots for drivers and riders */}
          {state?.drivers.map((d) => (
            <div key={`d-${d.id}`} title={`driver ${d.id}`} className="absolute rounded-full" style={{ left: d.x * cellSize, top: d.y * cellSize, width: cellSize, height: cellSize, background: d.status === "on_trip" ? "#2563eb" : "#16a34a" }} />
          ))}
          {state?.riders.map((r) => (
            <div key={`r-${r.id}`} title={`rider ${r.id}`} className="absolute rounded-full" style={{ left: r.pickup_x * cellSize, top: r.pickup_y * cellSize, width: cellSize, height: cellSize, background: "#ef4444" }} />
          ))}
          {state?.rides.map((ride) => {
            const color = ride.status === "completed" ? "#22c55e" : ride.status === "failed" ? "#ef4444" : "#a3a3a3";
            const driver = ride.assigned_driver_id ? driversById.get(ride.assigned_driver_id) : undefined;
            return (
              <div key={`ride-${ride.id}`}>
                {/* Draw pickup and dropoff as small squares */}
                <div className="absolute" style={{ left: ride.pickup_x * cellSize, top: ride.pickup_y * cellSize, width: cellSize, height: cellSize, background: "#f59e0b" }} />
                <div className="absolute" style={{ left: ride.dropoff_x * cellSize, top: ride.dropoff_y * cellSize, width: cellSize, height: cellSize, background: "#0ea5e9" }} />
                {driver && (
                  <div className="absolute" style={{ left: driver.x * cellSize, top: driver.y * cellSize, width: cellSize, height: cellSize, background: color, opacity: 0.7 }} />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="p-3 border rounded">
        <h2 className="font-semibold mb-2">Rides</h2>
        <div className="space-y-1 text-sm">
          {state?.rides.map((ride) => (
            <div key={ride.id} className="flex gap-2 items-center">
              <span className="font-mono">{ride.id.slice(0, 8)}</span>
              <span>{ride.status}</span>
              <span>P({ride.pickup_x},{ride.pickup_y})→D({ride.dropoff_x},{ride.dropoff_y})</span>
              {ride.assigned_driver_id && <span>driver: {ride.assigned_driver_id}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
