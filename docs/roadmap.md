Software Engineering Roadmap: Winter Quarters

Building a simultaneous turn-based (WEGO), multiplayer mobile strategy game with deterministic combat and dynamic maps requires a clean separation between pure simulation logic, authoritative multiplayer state, and a responsive, tactile mobile UI.

Below is the complete end-to-end engineering roadmap from initial architecture to app store launch.

Phase 1: Technical Architecture & Stack Selection

Choose the Client Framework / Engine:

Option A — Cross-Platform Game Engine (Unity or Godot): Best if you want rich particle effects (snowstorms, cannon smoke, water shaders), smooth camera pan/zoom, and crisp 60fps map animations out of the box for both iOS and Android.

Option B — Cross-Platform App Stack (React Native / Flutter + Skia/Canvas): Lighter binary size and native mobile UI feel, well-suited for asynchronous play and crisp vector map rendering.

Recommendation: Godot 4 or Unity for superior shader/weather effects and effortless replay animation timelines.

Design a Pure, Deterministic Core Simulation Engine:

Write the entire game rules engine (map graph, order validation, simultaneous resolution, combat math, weather seed progression) as a headless, pure-logic library completely decoupled from graphics or UI code.

Why this matters: The exact same simulation code runs on the server (to prevent cheating and resolve turns authoritatively) and on the client (to calculate instant UI combat previews and validate orders offline).

Select Backend & Multiplayer Infrastructure:

Authoritative Turn Server: Lightweight backend (e.g., Node.js/TypeScript, Go, or Nakama open-source game server) managing lobbies, turn timers, order submission, and state persistence.

Database & State Store: PostgreSQL for user profiles, match history, and asynchronous game states; Redis for active live-match timers and pub/sub notifications.

Push Notifications: Firebase Cloud Messaging (FCM) and Apple Push Notification Service (APNs) to alert players when all orders lock in during Asynchronous Friends matches.

Phase 2: Data Modeling & Map Representation

Define the Map Graph Schema (JSON / Scriptable Data):

Represent each of the 8 curated maps as a static graph file containing:

Nodes (Territories): id, name, region_id, terrain_type (Plains, Woods, Marsh, Mountain), landmark_type (None, Star Fort, Harbor Port, Command Arsenal), and polygon/vector coordinates for rendering.

Edges (Borders & Lanes): from_id, to_id, border_type (Land, River Bridge, Frozen-Only River Crossing, Sea Lane).

Implement Seeded RNG for Dynamic Weather:

Build a deterministic Pseudorandom Number Generator (PRNG) (e.g., Mulberry32 or Xoshiro128) initialized with the match's Hazard Seed.

Ensure that given Map_ID + Hazard_Seed + Round_Number, the engine deterministically outputs the exact active weather state and the 1-round Forecast State without needing to transmit massive weather arrays over the network.

Define the State & Action Payloads:

MatchState: round_number, phase, territories[] (owner, troop_count, is_entrenched), active_hazards[], forecast_hazards[], player_stats[].

TurnOrderPayload: player_id, round_number, reinforcements[] (max 2 targets), tactical_orders[] (max 3–4 orders: MARCH or ENTRENCH), and map_pings[] (max 2).

Phase 3: Core Game Logic & Resolution Pipeline

Build Order Validation Rules:

Enforce the Anti-Teleportation Rule (reject any MARCH originating from a territory that received REINFORCE this round).

Enforce order caps (3 base orders, 4 if holding a Command Arsenal), minimum 1 garrison troop left behind, and terrain/weather passability checks (e.g., blocking heavy marches across flooded marshes while allowing 1–2 troop scouting marches).

Implement the 4-Step Simultaneous Resolution Engine:

Step 1: Apply ENTRENCH flags and add REINFORCE troop counts.

Step 2: Detect mutual opposite-edge marches ($A \rightarrow B$ and $B \rightarrow A$) and execute Head-On Border Clashes first.

Step 3: Execute friendly troop transfers and Follow-Through Movements (moving outgoing armies before incoming enemy armies resolve against the remaining garrison).

Step 4: Resolve single-attacker and Multi-Way Three-Party Battles using the deterministic power formula and tie-bounce rules.

Generate Replay Event Logs (DispatchEvents):

Instead of just outputting the final post-turn state, have the resolution engine emit an ordered list of atomic Replay Events (e.g., EVENT_ENTRENCH, EVENT_BORDER_CLASH, EVENT_MARCH_ARRIVE, EVENT_BATTLE_RESULT, EVENT_WEATHER_SHIFT).

The client uses this event stream to play the 4–6 second animated Dispatch Replay and power the "Replay Last Turn" button.

Implement Victory, Underdog & Escalation Checks:

Evaluate win conditions at the end of Step 4 (Landmark Dominion, Conquest Threshold, or Total Elimination).

Trigger the Underdog Supply Cache (+3 troops) if a player drops to $\le 2$ territories while an opponent holds $10+$.

Trigger The Long Winter outer-ring freeze on Rounds 12 / 14 / 16, then Winter Armistice at Round 16.

Phase 4: AI Commanders & Local Modes

Build AI Bot Personalities (Utility-Based AI):

Because all factions are symmetrical and action budgets are small (2 reinforcements + 3 orders), AI can evaluate candidate moves quickly using a scoring heuristic:

Cautious Entrencher: Prioritizes reinforcing border choke points and entrenching landmarks.

Aggressive Raider: Scores high on territories with exact deterministic lethal odds (Win: +1 or better) and 1–2 troop marsh raids.

Weather Opportunist: Evaluates the Forecast State to stage troops along rivers about to freeze or evacuate territories about to enter a blizzard.

Reuse this exact AI to seamlessly take over disconnected human players (anti-kingmaking rule).

Implement Offline Pass & Play Mode:

Run the simulation locally on the device, inserting a privacy lock screen ("Pass device to [Color] Commander") between each human player's planning phase.

Phase 5: Mobile Client, Map Rendering & Touch UX

Build the Vector Map Renderer & Camera Controller:

Render crisp parchment map layers, region color tints, bold borders, and clickable territory hitboxes (using point-in-polygon detection or color-coded lookup textures for pixel-accurate taps).

Add smooth pinch-to-zoom, pan clamping, and automatic camera framing during the Dispatch Replay.

Build the Touch Ergonomics & Order UI:

Two-Tap / Drag Arrow Drawing: Render curved Bezier arrows between source and target territories with live Exact Casualty Preview badges calculated via the shared simulation library.

Thumb-Zone Controls: Implement the quick Troop Slider Pill (All, Half, -1, +1), double-tap-to-Entrench gesture, wax-seal Order Pips (3/3), and the "LOCK IN ORDERS" confirmation button.

Build Weather & Forecast Visual Overlays:

Create distinct visual states for Active Hazards (animated snow particles, solid ice bridges, red blockade chains) versus Next-Turn Forecast Telegraphs (pulsing frost outlines, cracking ice indicators).

Integrate Audio & Haptics:

Hook sound effects (snare drum rolls, marching boots, ice cracks, cannon volleys) and mobile haptic triggers (iOS Core Haptics / Android VibrationEffect) directly to the DispatchEvent timeline.

Phase 6: Multiplayer Networking & Backend Services

Implement Lobby, Matchmaking & Invite Codes:

Build public matchmaking queues for Live Quick Play (35s timer) and 4-character room codes for Async Friends tables.

Handle Turn Timers, Fog of War & Anti-Cheat:

Strict Information Hiding: Never send other players' unsubmitted or locked-in orders to clients during the Planning Phase—only broadcast the combined DispatchEvents once all players lock in or the server clock hits zero.

Wilderness Fog Filtering: When the optional fog modifier is active, scrub exact enemy troop counts on non-adjacent territories on the server before sending MatchState to each client (Low / Med / High enums).

Grace Period & Reconnection: Add a 2-second network grace buffer at timer expiration so slow mobile connections don't drop last-second orders, plus full state-sync on app resume.

Phase 7: Testing, Map Balancing & Launch

Automated Simulation & Edge-Case Unit Testing:

Write comprehensive unit tests covering every simultaneous edge case: head-on border ties, 3-way simultaneous attacks on a neutral tile, follow-through chasing moves, anti-teleportation rejections, and weather transitions.

Run 10,000+ headless AI-vs-AI simulations across all 8 curated maps to verify win rates by starting spawn position (aiming for balanced ~50% win rates in 2-player and ~25% in 4-player matches).

Closed Playtesting & Mobile Performance Optimization:

Test on older mid-range phones to verify battery usage, frame rate during heavy blizzard particle effects, and thumb readability on small screens.

Tune turn timers (e.g., testing 30s vs. 40s for late-game turns) based on real player completion rates.

App Store Deployment & Live Ops Setup:

Configure Apple App Store and Google Play Store builds, privacy policies, push notification certificates, crash reporting (e.g., Sentry or Firebase Crashlytics), and analytics to track match completion rates and map popularity.