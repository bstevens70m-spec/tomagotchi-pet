import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  loadSave,
  saveState,
  clearSave,
  applyOfflineDecay,
  estimateAdoptedAt,
  daysSinceAdoption,
  formatDuration,
  TICK_MS,
  SLEEP_TICK_MS,
  SLEEP_ENERGY_PER_MIN,
  SLEEP_HUNGER_PER_MIN,
  SLEEP_JOY_PER_MIN,
} from "./persistence";
import catNeutral from "./assets/cat-neutral.png";
import catHappy from "./assets/cat-happy.png";
import catSad from "./assets/cat-sad.png";
import catSick from "./assets/cat-sick.png";
import catAsleep from "./assets/cat-asleep.png";
import roomMorning from "./assets/room-morning.png";
import roomDay from "./assets/room-day.png";
import roomEvening from "./assets/room-evening.png";
import roomNight from "./assets/room-night.png";
import roomWinterMorning from "./assets/room-winter-morning.webp";
import roomWinterDay from "./assets/room-winter-day.webp";
import roomWinterEvening from "./assets/room-winter-evening.webp";
import roomWinterNight from "./assets/room-winter-night.webp";
import AutumnLeaves, { isAutumn } from "./AutumnLeaves";
import Snow from "./Snow";
import { THEME } from "./theme";
import santaHat from "./assets/santa-hat.png";

// Oxford's winter Santa hat, in cat-sprite pixels (the sprite is 400 wide):
// where its top-left sits relative to the sprite's top-left, and its size.
// It sits between his ears, brim sunk a little into the top of his head.
const HAT = { x: 194, y: -48, w: 132, h: 94 };

import { getTimeOfDay } from "./sky";
import MapView from "./MapView";
import { LOCATIONS, MAP_SIZE, locationById, sceneFor } from "./locations";
import {
  MAP_IMAGES,
  TRAIN_SPRITES,
  OCCLUDER_SPRITES,
  TRAIN_SIZE,
  OCCLUDER,
  PARKED,
  HEADLIGHT,
  useTrainAnimation,
} from "./train";

// Away from home, the window shows a "postcard": a close-up of that spot
// on the map (placeholder until each place gets its own scene art).
const POSTCARD_SIZE = 380; // map pixels across

function Postcard({ place, timeOfDay }) {
  const S = POSTCARD_SIZE;
  const x0 = Math.min(Math.max(place.x - S / 2, 0), MAP_SIZE.w - S);
  const y0 = Math.min(Math.max(place.y - S / 2 - 30, 0), MAP_SIZE.h - S);
  const k = 280 / S;
  // map position -> where it lands in this close-up
  const at = ({ x, y }) => ({ transform: `translate(${(x - x0) * k}px, ${(y - y0) * k}px)` });
  const trainRef = useRef(null);
  useTrainAnimation(trainRef, at, [place.id]);
  return (
    <>
      <image
        href={MAP_IMAGES[timeOfDay]}
        x={-x0 * k}
        y={-y0 * k}
        width={MAP_SIZE.w * k}
        height={MAP_SIZE.h * k}
        style={{ imageRendering: "pixelated" }}
      />
      {/* the L rumbles through any close-up that shows the tracks */}
      <g ref={trainRef} style={at(PARKED)}>
        {timeOfDay === "night" && (
          <>
            <defs>
              <radialGradient id="headlight-glow">
                <stop offset="0%" stopColor="rgb(238,150,62)" stopOpacity="0.78" />
                <stop offset="55%" stopColor="rgb(230,138,55)" stopOpacity="0.38" />
                <stop offset="100%" stopColor="rgb(230,138,55)" stopOpacity="0" />
              </radialGradient>
            </defs>
            <ellipse
              cx={HEADLIGHT.cx * k}
              cy={HEADLIGHT.cy * k}
              rx={HEADLIGHT.rx * k}
              ry={HEADLIGHT.ry * k}
              transform={`rotate(${HEADLIGHT.angle} ${HEADLIGHT.cx * k} ${HEADLIGHT.cy * k})`}
              fill="url(#headlight-glow)"
            />
          </>
        )}
        <image
          href={TRAIN_SPRITES[timeOfDay]}
          width={TRAIN_SIZE.w * k}
          height={TRAIN_SIZE.h * k}
          style={{ imageRendering: "pixelated" }}
        />
      </g>
      <image
        href={OCCLUDER_SPRITES[timeOfDay]}
        x={(OCCLUDER.x - x0) * k}
        y={(OCCLUDER.y - y0) * k}
        width={OCCLUDER.w * k}
        height={OCCLUDER.h * k}
        style={{ imageRendering: "pixelated" }}
      />
    </>
  );
}


const CAT_SPRITES = {
  neutral: catNeutral,
  happy: catHappy,
  sad: catSad,
  sick: catSick,
  asleep: catAsleep,
};

// The room follows Chicago's real sunrise and sunset (see sky.js), dressed
// for the current theme.
const ROOMS = {
  autumn: { morning: roomMorning, day: roomDay, evening: roomEvening, night: roomNight },
  winter: {
    morning: roomWinterMorning,
    day: roomWinterDay,
    evening: roomWinterEvening,
    night: roomWinterNight,
  },
};
const ROOM_BACKGROUNDS = ROOMS[THEME];

// All five sprites share the same 400x323 frame, so swapping moods
// never shifts the cat's position.
const SPRITE_ASPECT = 323 / 400;

// ---------- palette ----------
// Soft Navy / Lime Signal / Calm Mint / Cool Charcoal / Off White
const COLORS = {
  navy: "#1F2A44", // frame, buttons
  navyLight: "#31436B", // frame gradient top
  lime: "#E1FF7C", // signal accent: rivets, cooldowns, mid gauges
  mint: "#4AD1B0", // window bezel, healthy gauges
  mintDark: "#2E9B80",
  charcoal: "#2E2E2E", // borders, button shadows
  offWhite: "#DBDBDB", // cards, light text
  offWhiteDark: "#C4C4C4", // window fallback, gauge tracks
  inkSoft: "#4A5568", // secondary text on light cards
  alert: "#B0473F", // low-stat warning (kept from the old palette)
};

// At 20 real minutes per in-game day, 72 in-game days pass per real day:
// hatchling for its first real day, sprout through days 2-3, elder from
// day 4 on.
const STAGES = [
  { name: "hatchling", minAge: 0, size: 0.62 },
  { name: "sprout", minAge: 72, size: 0.8 },
  { name: "elder", minAge: 216, size: 1 },
];

function clamp(n, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, n));
}

function getStage(age) {
  let s = STAGES[0];
  for (const st of STAGES) if (age >= st.minAge) s = st;
  return s;
}

function getMood(stats, asleep) {
  if (asleep) return "asleep";
  if (stats.hunger < 20 || stats.energy < 15) return "sick";
  const avg = (stats.hunger + stats.energy + stats.joy) / 3;
  if (avg >= 70) return "happy";
  if (avg >= 40) return "neutral";
  return "sad";
}

// ---------- creature (pixel-art cat sprites) ----------
// `spot` places the cat: center x and the y of its feet, in window units,
// and a size multiplier (default: standing on the room's rug, full size).
const HOME_SPOT = { x: 140, y: 232, scale: 1 };

function Creature({ mood, stage, bump, spot = HOME_SPOT }) {
  const src = CAT_SPRITES[mood] ?? CAT_SPRITES.neutral;
  const w = 150 * stage.size * spot.scale;
  const h = w * SPRITE_ASPECT;

  return (
    <g
      transform={bump ? `translate(0,${-6 * spot.scale})` : undefined}
      style={{ transition: "transform 220ms ease" }}
    >
      <image
        href={src}
        x={spot.x - w / 2}
        y={spot.y - h}
        width={w}
        height={h}
        style={{ imageRendering: "pixelated" }}
      />
      {THEME === "winter" && (
        <image
          href={santaHat}
          x={spot.x - w / 2 + HAT.x * (w / 400)}
          y={spot.y - h + HAT.y * (w / 400)}
          width={HAT.w * (w / 400)}
          height={HAT.h * (w / 400)}
          style={{ imageRendering: "pixelated" }}
        />
      )}
      {mood === "asleep" && (
        <text
          x={spot.x + w / 2}
          y={spot.y - h}
          fontSize={Math.max(10, 16 * spot.scale)}
          fill={COLORS.offWhite}
          fontFamily="'Pixelify Sans', Georgia, serif"
        >
          z
        </text>
      )}
    </g>
  );
}

// ---------- stat gauge ----------
function Gauge({ label, value, icon }) {
  const pct = clamp(value);
  const color = pct < 25 ? COLORS.alert : pct < 55 ? COLORS.lime : COLORS.mint;
  return (
    <div style={{ marginBottom: 10 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          color: COLORS.inkSoft,
          marginBottom: 4,
          fontFamily: "'Pixelify Sans', 'Trebuchet MS', sans-serif",
        }}
      >
        <span>{icon} {label}</span>
        <span>{Math.round(pct)}</span>
      </div>
      <div
        style={{
          height: 8,
          borderRadius: 4,
          background: COLORS.offWhiteDark,
          border: `1px solid ${COLORS.inkSoft}55`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            background: color,
            transition: "width 400ms ease, background 400ms ease",
          }}
        />
      </div>
    </div>
  );
}

// ---------- action button ----------
function ActionButton({ label, onClick, disabled, cooldownPct }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        position: "relative",
        overflow: "hidden",
        flex: 1,
        padding: "10px 6px",
        fontSize: 13,
        fontFamily: "'Pixelify Sans', 'Trebuchet MS', sans-serif",
        letterSpacing: "0.02em",
        color: disabled ? "#7A8290" : COLORS.offWhite,
        background: disabled ? "#9FA6B2" : COLORS.navyLight,
        border: `1px solid ${COLORS.charcoal}`,
        borderRadius: 6,
        cursor: disabled ? "default" : "pointer",
        boxShadow: disabled ? "none" : "0 2px 0 " + COLORS.charcoal,
        transform: "translateY(0)",
        transition: "transform 80ms ease, box-shadow 80ms ease",
      }}
      onMouseDown={(e) => {
        if (!disabled) e.currentTarget.style.transform = "translateY(2px)";
      }}
      onMouseUp={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
      }}
    >
      {label}
      {disabled && cooldownPct != null && (
        <div
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            height: 3,
            width: `${cooldownPct}%`,
            background: COLORS.lime,
          }}
        />
      )}
    </button>
  );
}

// Figures out what the pet's state should be on first render: either a
// fresh hatchling, or a saved pet fast-forwarded for the time we were away.
function getInitialState() {
  const fresh = {
    stats: { hunger: 80, energy: 80, joy: 80 },
    age: 0,
    asleep: false,
    mess: false,
    log: "Oxford blinks awake for the first time.",
    adoptedAt: Date.now(),
    location: "home",
  };

  const saved = loadSave();
  if (!saved) return fresh;

  const result = applyOfflineDecay(saved);
  let log = saved.log || fresh.log;
  if (result.ticksPassed > 0 || result.elapsedMs >= 10 * 60 * 1000) {
    const away = formatDuration(result.elapsedMs);
    log = result.wokeUp
      ? `Welcome back! You were away ${away} — Oxford woke up partway through.`
      : `Welcome back! You were away ${away}.`;
  }

  return {
    stats: result.stats,
    age: result.age,
    asleep: result.asleep,
    mess: result.mess,
    log,
    adoptedAt: saved.adoptedAt ?? estimateAdoptedAt(saved),
    location: LOCATIONS.some((l) => l.id === saved.location) ? saved.location : "home",
  };
}

export default function TamagotchiApp() {
  const [initial] = useState(getInitialState);
  const [stats, setStats] = useState(initial.stats);
  const [age, setAge] = useState(initial.age); // "days" — each tick = 1 in-game day
  const [asleep, setAsleep] = useState(initial.asleep);
  const [bump, setBump] = useState(false);
  const [cooldowns, setCooldowns] = useState({ feed: 0, play: 0, clean: 0 });
  const [log, setLog] = useState(initial.log);
  const [mess, setMess] = useState(initial.mess);
  const [adoptedAt, setAdoptedAt] = useState(initial.adoptedAt);
  const [location, setLocation] = useState(initial.location);
  const [mapOpen, setMapOpen] = useState(false);
  const away = location !== "home";
  const place = locationById(location);
  const [confirmReset, setConfirmReset] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState(getTimeOfDay);
  const [autumn, setAutumn] = useState(isAutumn);
  const tickRef = useRef(null);

  // swap the room's lighting when the player's clock crosses a boundary
  // (and bring the leaves in or out when the season changes)
  useEffect(() => {
    const t = setInterval(() => {
      setTimeOfDay(getTimeOfDay());
      setAutumn(isAutumn());
    }, 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const stage = getStage(age);
  const mood = getMood(stats, asleep);

  const doBump = useCallback(() => {
    setBump(true);
    setTimeout(() => setBump(false), 220);
  }, []);

  // Persist to localStorage whenever the pet's state changes, so it
  // survives closing the tab or the browser.
  useEffect(() => {
    saveState({ stats, age, asleep, mess, log, adoptedAt, location });
  }, [stats, age, asleep, mess, log, adoptedAt, location]);

  // Also save right before the tab actually closes/hides, as a safety net.
  useEffect(() => {
    const handler = () => saveState({ stats, age, asleep, mess, log, adoptedAt, location });
    window.addEventListener("pagehide", handler);
    document.addEventListener("visibilitychange", handler);
    return () => {
      window.removeEventListener("pagehide", handler);
      document.removeEventListener("visibilitychange", handler);
    };
  }, [stats, age, asleep, mess, log, adoptedAt, location]);

  // main decay loop — one tick roughly = one in-game day.
  // Awake decay only; sleep recovery runs on its own faster loop below.
  useEffect(() => {
    tickRef.current = setInterval(() => {
      setAge((a) => a + 1);
      if (!asleep) {
        setStats((s) => ({
          hunger: clamp(s.hunger - 3),
          energy: clamp(s.energy - 2),
          joy: clamp(s.joy - 2),
        }));
        if (Math.random() < 0.12) setMess(true);
      }
    }, TICK_MS);
    return () => clearInterval(tickRef.current);
  }, [asleep]);

  // sleep loop — a nap recovers energy by the minute (~40 min from empty)
  useEffect(() => {
    if (!asleep) return;
    const t = setInterval(() => {
      setStats((s) => ({
        hunger: clamp(s.hunger - SLEEP_HUNGER_PER_MIN),
        energy: clamp(s.energy + SLEEP_ENERGY_PER_MIN),
        joy: clamp(s.joy - SLEEP_JOY_PER_MIN),
      }));
    }, SLEEP_TICK_MS);
    return () => clearInterval(t);
  }, [asleep]);

  // cooldown ticker
  useEffect(() => {
    const t = setInterval(() => {
      setCooldowns((c) => ({
        feed: Math.max(0, c.feed - 5),
        play: Math.max(0, c.play - 5),
        clean: Math.max(0, c.clean - 5),
      }));
    }, 150);
    return () => clearInterval(t);
  }, []);

  // auto-wake once energy is full
  useEffect(() => {
    if (asleep && stats.energy >= 100) {
      setAsleep(false);
      setLog("Oxford wakes up refreshed.");
    }
  }, [stats.energy, asleep]);

  function feed() {
    if (asleep || cooldowns.feed > 0) return;
    setStats((s) => ({ ...s, hunger: clamp(s.hunger + 22) }));
    setCooldowns((c) => ({ ...c, feed: 100 }));
    setLog("You offer a little snack. Munch munch.");
    doBump();
  }

  function play() {
    if (asleep || cooldowns.play > 0) return;
    setStats((s) => ({ ...s, joy: clamp(s.joy + 20), energy: clamp(s.energy - 8) }));
    setCooldowns((c) => ({ ...c, play: 100 }));
    setLog("A quick game together. Tail wags.");
    doBump();
  }

  function rest() {
    if (asleep || away) return;
    setAsleep(true);
    setLog("Oxford curls up for a nap.");
  }

  // Called when the cat's marker finishes walking across the map.
  function arriveAt(id) {
    const dest = locationById(id);
    setLocation(id);
    setStats((s) => ({
      hunger: clamp(s.hunger + (dest.effect.hunger ?? 0)),
      energy: clamp(s.energy + (dest.effect.energy ?? 0)),
      joy: clamp(s.joy + (dest.effect.joy ?? 0)),
    }));
    setLog(dest.arrive);
    // a beat on the map to see the cat arrive, then show the place
    setTimeout(() => setMapOpen(false), 600);
  }

  function goHome() {
    setLocation("home");
    setMapOpen(false);
    setLog(locationById("home").arrive);
  }

  function clean() {
    if (cooldowns.clean > 0 || away) return;
    setMess(false);
    setStats((s) => ({ ...s, joy: clamp(s.joy + 6) }));
    setCooldowns((c) => ({ ...c, clean: 100 }));
    setLog("Tidied up the little corner.");
  }

  function startOver() {
    if (!confirmReset) {
      setConfirmReset(true);
      // back out automatically if they don't confirm within a few seconds
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    clearSave();
    setStats({ hunger: 80, energy: 80, joy: 80 });
    setAge(0);
    setAdoptedAt(Date.now());
    setLocation("home");
    setMapOpen(false);
    setAsleep(false);
    setMess(false);
    setCooldowns({ feed: 0, play: 0, clean: 0 });
    setLog("A brand-new Oxford blinks awake for the first time.");
    setConfirmReset(false);
  }

  const moodLabel = {
    happy: "content",
    neutral: "doing fine",
    sad: "a little low",
    sick: "unwell",
    asleep: "sleeping",
  }[mood];

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 380,
        margin: "0 auto",
        fontFamily: "'Pixelify Sans', 'Trebuchet MS', sans-serif",
        color: COLORS.charcoal,
      }}
    >
      {/* navy shadow-box frame */}
      <div
        style={{
          background: `linear-gradient(180deg, ${COLORS.navyLight}, ${COLORS.navy})`,
          borderRadius: 18,
          padding: 14,
          boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
        }}
      >
        <div
          style={{
            fontFamily: "'Pixelify Sans', Georgia, serif",
            fontSize: 15,
            letterSpacing: "0.03em",
            color: COLORS.offWhite,
            textAlign: "center",
            marginBottom: 10,
            opacity: 0.9,
          }}
        >
          {stage.name} · day {daysSinceAdoption(adoptedAt)}
          {away ? ` · ${place.name.toLowerCase()}` : ""}
        </div>

        {/* the window */}
        <div
          style={{
            position: "relative",
            borderRadius: 10,
            overflow: "hidden",
            background: COLORS.offWhiteDark,
            border: `6px solid ${COLORS.mint}`,
            boxShadow: "inset 0 0 24px rgba(0,0,0,0.15)",
          }}
        >
          {/* corner brackets */}
          {["0,0", "1,0", "0,1", "1,1"].map((pos, i) => {
            const [x, y] = pos.split(",");
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  width: 10,
                  height: 10,
                  background: COLORS.lime,
                  borderRadius: "50%",
                  top: y === "0" ? 6 : undefined,
                  bottom: y === "1" ? 6 : undefined,
                  left: x === "0" ? 6 : undefined,
                  right: x === "1" ? 6 : undefined,
                  boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                }}
              />
            );
          })}

          {mapOpen ? (
            <MapView
              current={location}
              timeOfDay={timeOfDay}
              onArrive={arriveAt}
              onClose={() => setMapOpen(false)}
            />
          ) : away ? (
            <>
              {/* out and about: the place's own scene art, or a close-up
                  of that spot on the map until it has some */}
              <svg viewBox="0 0 280 280" style={{ width: "100%", display: "block" }}>
                {sceneFor(place) ? (
                  <image
                    href={sceneFor(place).images[timeOfDay]}
                    x="0"
                    y="0"
                    width="280"
                    height="280"
                    style={{ imageRendering: "pixelated" }}
                  />
                ) : (
                  <Postcard place={place} timeOfDay={timeOfDay} />
                )}
                {(() => {
                  const spot = sceneFor(place)?.cat ?? HOME_SPOT;
                  const s = stage.size * spot.scale;
                  return (
                    <>
                      <ellipse cx={spot.x} cy={spot.y - 1} rx={48 * s} ry={7 * s} fill="#000" opacity="0.3" />
                      <Creature mood={mood} stage={stage} bump={bump} spot={spot} />
                    </>
                  );
                })()}
                {/* outdoors the leaves blow past in front of the cat */}
                {THEME === "winter" ? (
                  <Snow timeOfDay={timeOfDay} outdoors />
                ) : (
                  autumn && <AutumnLeaves timeOfDay={timeOfDay} outdoors />
                )}
              </svg>
              <div className="place-label">{place.name}</div>
            </>
          ) : (
            <svg viewBox="0 0 280 280" style={{ width: "100%", display: "block" }}>
              {/* the room, lit for the player's time of day */}
              <image
                href={ROOM_BACKGROUNDS[timeOfDay]}
                x="0"
                y="0"
                width="280"
                height="280"
                style={{ imageRendering: "pixelated" }}
              />
              {THEME === "winter" ? (
                <Snow timeOfDay={timeOfDay} />
              ) : (
                autumn && <AutumnLeaves timeOfDay={timeOfDay} />
              )}
              {mess && (
                <ellipse cx="205" cy="228" rx="16" ry="6" fill={COLORS.charcoal} opacity="0.5" />
              )}
              <Creature mood={mood} stage={stage} bump={bump} />
            </svg>
          )}
        </div>

        <div
          style={{
            textAlign: "center",
            color: COLORS.offWhite,
            fontSize: 12,
            marginTop: 8,
            marginBottom: 12,
            fontStyle: "italic",
            opacity: 0.85,
            minHeight: 16,
          }}
        >
          {log} — feeling {moodLabel}
          {mess ? " · needs tidying" : ""}
        </div>

        {/* gauges on an off-white card */}
        <div
          style={{
            background: COLORS.offWhite,
            borderRadius: 10,
            padding: "12px 14px 6px",
          }}
        >
          <Gauge label="hunger" value={stats.hunger} icon="◆" />
          <Gauge label="energy" value={stats.energy} icon="◆" />
          <Gauge label="joy" value={stats.joy} icon="◆" />
        </div>

        {/* actions */}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <ActionButton label="Feed" onClick={feed} disabled={asleep || cooldowns.feed > 0} cooldownPct={cooldowns.feed} />
          <ActionButton label="Play" onClick={play} disabled={asleep || cooldowns.play > 0} cooldownPct={cooldowns.play} />
          <ActionButton label={asleep ? "Sleeping…" : "Rest"} onClick={rest} disabled={asleep || away} />
          <ActionButton label="Clean" onClick={clean} disabled={away || cooldowns.clean > 0} cooldownPct={cooldowns.clean} />
        </div>

        {/* getting around the neighborhood */}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <ActionButton
            label={mapOpen ? "Close map" : asleep ? "Map (napping…)" : "Map"}
            onClick={() => setMapOpen((o) => !o)}
            disabled={asleep}
          />
          {away && !mapOpen && <ActionButton label="Head home" onClick={goHome} />}
        </div>
      </div>

      <div
        style={{
          textAlign: "center",
          fontSize: 11,
          color: COLORS.offWhite,
          opacity: 0.65,
          marginTop: 10,
        }}
      >
        stats drift on their own — check back in and keep them balanced.
      </div>

      <div style={{ textAlign: "center", marginTop: 6 }}>
        <button
          onClick={startOver}
          style={{
            background: "none",
            border: "none",
            padding: "4px 8px",
            fontSize: 11,
            fontFamily: "'Pixelify Sans', 'Trebuchet MS', sans-serif",
            color: confirmReset ? "#E0685E" : COLORS.offWhite,
            textDecoration: "underline",
            cursor: "pointer",
            opacity: confirmReset ? 1 : 0.55,
          }}
        >
          {confirmReset
            ? "really start over? Oxford goes back to day 1 — click again to confirm"
            : "start over"}
        </button>
      </div>
    </div>
  );
}
