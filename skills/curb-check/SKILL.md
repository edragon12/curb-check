---
name: curb-check
description: Find Austin and Seattle street parking with Curb Check. Use when someone asks where to park, how far a curb block is to walk, which camera to check, Park ATX codes, or Seattle SDOT paid-occupancy snapshots.
---

# Curb Check

Curb Check is a read-only street-parking helper for Austin and Seattle Beta. Call the public MCP server at `https://curbcheck.dragoncorp.net/api/mcp`. No login is required.

## When to use

- Someone is driving to a downtown Austin, South Congress, West 6th, or core Seattle destination and wants curb parking.
- They ask for walk time from a recommended block to the destination.
- They want a live camera snapshot URL before they commit to a block.
- They need an Austin Park ATX zone code or the city's 15-minute free codes.
- They ask about Seattle paid-parking occupancy. Treat that as a published SDOT snapshot with a timestamp and age, not a live curb count.

## Tools

1. `list_cities` — supported cities, coverage, live camera counts, and attribution.
2. `find_curb_parking` — search by destination or lat/lon in `austin` or `seattle`. Returns ranked blocks, walk times, snapshot URLs, rules or occupancy, backup garages, and recent community check-ins.
3. `get_camera_status` — one camera's snapshot URL, curb-view notes, nearby rules or occupancy, and non-test check-in history.
4. `get_parking_rules` — city-level and area rules, meter hours, Park ATX codes, or SDOT paid-parking notes.

Usage writes on `/api/events`, `/api/reports`, `/api/feedback`, `/api/camera-view`, and `/api/written-feedback` accept optional boolean `owner`. Send `owner: true` to keep that event out of public `/api/stats` totals. MCP tools stay read-only and do not record visits.

Default the city to Austin unless the user names Seattle or a Seattle place.

## How to answer

- Lead with the top ranked block, walk time, and whether the stay looks workable.
- Include the camera snapshot URL so the driver can look at the curb. Snapshots are cached photos; capture time is unknown. Do not call them live.
- For Austin, include the Park ATX zone code when one is matched. Mention the free 15-minute codes `FREE15ATX1` and `FREE15ATX2` only as the City of Austin's published promo codes, and tell the driver to confirm them in Park ATX.
- Never say a stay is OK if a relevant time limit or restriction is unverified. Use the unverified-fit wording and tell the driver to check signs.
- Summary and detail demand labels come from the same status logic. Seattle demand is Unverified.
- For Seattle Beta, call suggestions nearby blocks to check. Say the curb view is not street-verified. Quote the SDOT paid-occupancy snapshot with its published timestamp, mapped segment, and age. Do not call it real-time or live occupancy, and do not treat it as open spaces.
- For Seattle payment, say: Pay at a pay station or with the PayByPhone app using the Mobile Payment Zone Number for the side of the street where you parked. Look for the zone number on the pay station or signage. Never mention Park ATX outside Austin.
- If a time limit, meter rule, or garage hour is unverified, say so and tell the driver to check the posted sign.
- Camera views and check-ins are aids. They are not computer-vision spot counts. Camera visibility is not parking availability.

## Attribution

Always credit the source data:

- Austin: City of Austin Transportation & Public Works (Public Domain)
- Seattle: City of Seattle / SDOT (public data)
