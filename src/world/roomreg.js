// Rooms you can walk into are described with the buildings (a block's "room" in data/buildings/*.json). The facade
// builder leaves their doors open and their glass clear, and reports each one here as its tile is built;
// game/rooms.js picks them up and builds what is inside.
export const ROOMS_PENDING = [];
export function registerRoom(r) { ROOMS_PENDING.push(r); }
