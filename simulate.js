// simulate.js
// Demonstrates two concurrent attempts to lock the same seat.
const axios = require("axios");

const BASE = "http://localhost:3000";
const seatId = 1;

async function tryLock(userId) {
  try {
    const resp = await axios.post(`${BASE}/seats/${seatId}/lock`, { userId });
    console.log(`[${userId}] LOCK SUCCESS:`, resp.data.message);
  } catch (err) {
    if (err.response) {
      console.log(`[${userId}] LOCK FAIL:`, err.response.data);
    } else {
      console.error(err.message);
    }
  }
}

async function run() {
  // reset server seats first
  await axios.post(`${BASE}/reset`).catch(() => {});

  // Fire two lock requests "concurrently"
  await Promise.all([
    tryLock("userA"),
    tryLock("userB")
  ]);

  // Show seat state after attempts
  const seat = (await axios.get(`${BASE}/seats/${seatId}`)).data;
  console.log("Seat after lock attempts:", seat);

  // If userA got lock, confirm it
  if (seat.lockOwner === "userA") {
    await axios.post(`${BASE}/seats/${seatId}/confirm`, { userId: "userA" });
    console.log("userA confirmed booking");
  } else if (seat.lockOwner === "userB") {
    await axios.post(`${BASE}/seats/${seatId}/confirm`, { userId: "userB" });
    console.log("userB confirmed booking");
  } else {
    console.log("No lock present, waiting TTL for auto release...");
  }

  const final = (await axios.get(`${BASE}/seats/${seatId}`)).data;
  console.log("Final seat state:", final);
}

run();
