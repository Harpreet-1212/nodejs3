// server.js
const express = require("express");
const app = express();
const PORT = 3000;

app.use(express.json());

// Lock TTL in milliseconds (1 minute)
const LOCK_TTL_MS = 60 * 1000;

// In-memory seat store
// Each seat: { id, state: 'available'|'locked'|'booked', lockOwner?, lockExpiresAt?, lockTimer?, bookedBy? }
let seats = [];
const NUM_SEATS = 10;
for (let i = 1; i <= NUM_SEATS; i++) {
  seats.push({ id: i, state: "available" });
}

// Utility: find seat by id
function findSeat(id) {
  return seats.find(s => s.id === id);
}

// Utility: release a lock (used by timeout and manual cancel)
function releaseLock(seat) {
  if (!seat) return;
  if (seat.lockTimer) {
    clearTimeout(seat.lockTimer);
    seat.lockTimer = undefined;
  }
  seat.lockOwner = undefined;
  seat.lockExpiresAt = undefined;
  // Only revert to available if it hasn't been booked meanwhile
  if (seat.state === "locked") seat.state = "available";
  console.log(`Lock released for seat ${seat.id}`);
}

// GET all seats
app.get("/seats", (req, res) => {
  // Return a shallow copy so internal timers/refs aren't directly exposed
  const result = seats.map(s => ({
    id: s.id,
    state: s.state,
    lockOwner: s.lockOwner,
    lockExpiresAt: s.lockExpiresAt,
    bookedBy: s.bookedBy
  }));
  res.json(result);
});

// GET specific seat
app.get("/seats/:id", (req, res) => {
  const id = parseInt(req.params.id);
  const seat = findSeat(id);
  if (!seat) return res.status(404).json({ message: `Seat ${id} not found` });
  res.json({
    id: seat.id,
    state: seat.state,
    lockOwner: seat.lockOwner,
    lockExpiresAt: seat.lockExpiresAt,
    bookedBy: seat.bookedBy
  });
});

// POST lock a seat temporarily
// Body: { userId }
app.post("/seats/:id/lock", (req, res) => {
  const id = parseInt(req.params.id);
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ message: "userId is required in body" });

  const seat = findSeat(id);
  if (!seat) return res.status(404).json({ message: `Seat ${id} not found` });

  // Clean up expired locks if any (defensive)
  if (seat.state === "locked" && seat.lockExpiresAt && Date.now() > seat.lockExpiresAt) {
    releaseLock(seat);
  }

  if (seat.state === "available") {
    // Lock it
    seat.state = "locked";
    seat.lockOwner = userId;
    seat.lockExpiresAt = Date.now() + LOCK_TTL_MS;

    // Set timer to auto-release lock after TTL
    seat.lockTimer = setTimeout(() => {
      // If still locked (not booked), release
      if (seat.state === "locked") {
        releaseLock(seat);
        console.log(`Auto-expired lock on seat ${seat.id}`);
      }
    }, LOCK_TTL_MS);

    res.json({
      message: `Seat ${id} locked for user ${userId}`,
      seat: { id: seat.id, state: seat.state, lockOwner: seat.lockOwner, lockExpiresAt: seat.lockExpiresAt }
    });
    return;
  }

  if (seat.state === "locked") {
    return res.status(409).json({
      message: `Seat ${id} is currently locked`,
      lockedBy: seat.lockOwner,
      lockExpiresAt: seat.lockExpiresAt
    });
  }

  // seat.state === 'booked'
  return res.status(409).json({ message: `Seat ${id} is already booked by ${seat.bookedBy}` });
});

// POST confirm booking
// Body: { userId }
app.post("/seats/:id/confirm", (req, res) => {
  const id = parseInt(req.params.id);
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ message: "userId is required in body" });

  const seat = findSeat(id);
  if (!seat) return res.status(404).json({ message: `Seat ${id} not found` });

  // If lock expired, release first
  if (seat.state === "locked" && seat.lockExpiresAt && Date.now() > seat.lockExpiresAt) {
    releaseLock(seat);
  }

  if (seat.state === "locked") {
    if (seat.lockOwner !== userId) {
      return res.status(403).json({ message: `Seat ${id} is locked by another user (${seat.lockOwner})` });
    }

    // Confirm booking
    if (seat.lockTimer) {
      clearTimeout(seat.lockTimer);
      seat.lockTimer = undefined;
    }
    seat.state = "booked";
    seat.bookedBy = userId;
    seat.lockOwner = undefined;
    seat.lockExpiresAt = undefined;

    return res.json({ message: `Seat ${id} successfully booked by ${userId}`, seat: { id: seat.id, state: seat.state, bookedBy: seat.bookedBy } });
  }

  if (seat.state === "available") {
    return res.status(400).json({ message: `Seat ${id} is not locked. Lock the seat before confirming.` });
  }

  // booked
  return res.status(409).json({ message: `Seat ${id} is already booked by ${seat.bookedBy}` });
});

// POST cancel/unlock (user cancels before TTL)
// Body: { userId }
app.post("/seats/:id/unlock", (req, res) => {
  const id = parseInt(req.params.id);
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ message: "userId is required in body" });

  const seat = findSeat(id);
  if (!seat) return res.status(404).json({ message: `Seat ${id} not found` });

  if (seat.state !== "locked") {
    return res.status(400).json({ message: `Seat ${id} is not locked` });
  }

  if (seat.lockOwner !== userId) {
    return res.status(403).json({ message: `Seat ${id} is locked by another user (${seat.lockOwner})` });
  }

  releaseLock(seat);
  res.json({ message: `Lock on seat ${id} released by ${userId}`, seat: { id: seat.id, state: seat.state } });
});

// Reset seats (for testing) - sets all to available
app.post("/reset", (req, res) => {
  seats.forEach(s => {
    if (s.lockTimer) clearTimeout(s.lockTimer);
    s.state = "available";
    s.lockOwner = undefined;
    s.lockExpiresAt = undefined;
    s.lockTimer = undefined;
    s.bookedBy = undefined;
  });
  res.json({ message: "All seats reset to available", seats });
});

// Start server
app.listen(PORT, () => {
  console.log(`Ticket booking server running at http://localhost:${PORT}`);
  console.log(`Seats: ${NUM_SEATS} (lock TTL ${LOCK_TTL_MS / 1000}s)`);
});
