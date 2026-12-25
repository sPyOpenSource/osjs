import React, { useMemo } from "react";
import { PlayerState, Enemy, LevelConfig, RemotePlayer, PowerupItem } from "../types";
import {
  OPEN_WORLD_CENTER,
  OPEN_WORLD_PLAYABLE_RADIUS,
  OPEN_WORLD_POIS,
  getOpenWorldLayout,
} from "../utils/openWorldGenerator";

interface RadarMapProps {
  player: PlayerState;
  enemies: Enemy[];
  level: LevelConfig;
  otherPlayers?: RemotePlayer[];
  powerups?: PowerupItem[];
  capturedPoiIds?: string[];
}

export default function RadarMap({
  player,
  enemies,
  level,
  otherPlayers = [],
  powerups = [],
  capturedPoiIds = [],
}: RadarMapProps) {
  const obstacles = useMemo(
    () => (level.isOpenWorld ? getOpenWorldLayout().obstacles : []),
    [level.isOpenWorld]
  );

  if (level.isOpenWorld) {
    const size = 128;
    const half = size / 2;
    const range = 28; // world units visible from center to rim
    const scale = (half - 6) / range;

    const toRadar = (wx: number, wy: number) => ({
      rx: half + (wx - player.x) * scale,
      ry: half + (wy - player.y) * scale,
    });

    const boundaryCenter = toRadar(OPEN_WORLD_CENTER, OPEN_WORLD_CENTER);
    const boundaryR = OPEN_WORLD_PLAYABLE_RADIUS * scale;

    // Heading wedge polygon points (north-up)
    const fovHalf = 0.48;
    const coneLen = 22;
    const cx1 = half + Math.cos(player.angle - fovHalf) * coneLen;
    const cy1 = half + Math.sin(player.angle - fovHalf) * coneLen;
    const cx2 = half + Math.cos(player.angle + fovHalf) * coneLen;
    const cy2 = half + Math.sin(player.angle + fovHalf) * coneLen;

    const roadNS1 = toRadar(40, 14);
    const roadNS2 = toRadar(40, 66);
    const roadEW1 = toRadar(15, 40);
    const roadEW2 = toRadar(65, 40);

    return (
      <div
        id="radar-minimap-container"
        className="bg-slate-950/85 border border-cyan-500/35 rounded-lg p-2 flex flex-col font-mono select-none shadow-[0_0_15px_rgba(6,182,212,0.18)] pointer-events-auto"
      >
        <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1 mb-1.5 text-[8px] sm:text-[9px]">
          <span className="text-cyan-400 font-bold uppercase tracking-wider">
            🛰️ VALLEY-RADAR
          </span>
          <span className="text-slate-400 text-[8px]">
            [{Math.round(player.x)}, {Math.round(player.y)}]
          </span>
        </div>

        <div className="relative aspect-square w-[128px] h-[128px] mx-auto rounded-full overflow-hidden bg-slate-950 border border-cyan-500/30 shadow-inner">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
            <defs>
              <clipPath id="ow-radar-clip">
                <circle cx={half} cy={half} r={half - 1} />
              </clipPath>
            </defs>

            <g clipPath="url(#ow-radar-clip)">
              {/* Range rings */}
              <circle cx={half} cy={half} r={half * 0.35} fill="none" stroke="#1e293b" strokeWidth="0.8" strokeDasharray="2 2" />
              <circle cx={half} cy={half} r={half * 0.68} fill="none" stroke="#1e293b" strokeWidth="0.8" strokeDasharray="2 2" />
              <line x1={half} y1={0} x2={half} y2={size} stroke="#0f172a" strokeWidth="0.8" />
              <line x1={0} y1={half} x2={size} y2={half} stroke="#0f172a" strokeWidth="0.8" />

              {/* Playable frontier boundary */}
              <circle
                cx={boundaryCenter.rx}
                cy={boundaryCenter.ry}
                r={boundaryR}
                fill="rgba(16, 185, 129, 0.05)"
                stroke="#334155"
                strokeWidth="1.2"
                strokeDasharray="3 2"
              />

              {/* Dirt road network */}
              <line
                x1={roadNS1.rx}
                y1={roadNS1.ry}
                x2={roadNS2.rx}
                y2={roadNS2.ry}
                stroke="#475569"
                strokeWidth="2.2"
                strokeOpacity="0.65"
              />
              <line
                x1={roadEW1.rx}
                y1={roadEW1.ry}
                x2={roadEW2.rx}
                y2={roadEW2.ry}
                stroke="#475569"
                strokeWidth="2.2"
                strokeOpacity="0.65"
              />

              {/* Nearby obstacles (boulders, trees, structures) */}
              {obstacles.map((obs, idx) => {
                const dx = obs.x - player.x;
                const dy = obs.y - player.y;
                if (dx * dx + dy * dy > (range + 4) * (range + 4)) return null;
                const pt = toRadar(obs.x, obs.y);
                const obsKey = obs.id ? `obs-${obs.id}-${idx}` : `obs-${idx}`;
                if (obs.kind === "box") {
                  const w = Math.max(2, (obs.halfW || 0.6) * 2 * scale);
                  const h = Math.max(2, (obs.halfD || 0.6) * 2 * scale);
                  return (
                    <rect
                      key={obsKey}
                      x={pt.rx - w / 2}
                      y={pt.ry - h / 2}
                      width={w}
                      height={h}
                      fill="#475569"
                      fillOpacity="0.7"
                    />
                  );
                }
                return (
                  <circle
                    key={obsKey}
                    cx={pt.rx}
                    cy={pt.ry}
                    r={Math.max(1.0, (obs.radius || 0.4) * scale)}
                    fill="#334155"
                    fillOpacity="0.75"
                  />
                );
              })}

              {/* Powerup supply drops */}
              {powerups.map((pu, idx) => {
                const dx = pu.x - player.x;
                const dy = pu.y - player.y;
                if (dx * dx + dy * dy > range * range) return null;
                const pt = toRadar(pu.x, pu.y);
                return (
                  <circle
                    key={pu.id ? `pu-${pu.id}` : `pu-idx-${idx}`}
                    cx={pt.rx}
                    cy={pt.ry}
                    r={2.1}
                    fill={pu.color}
                    stroke="#020617"
                    strokeWidth="0.6"
                  />
                );
              })}

              {/* Enemies */}
              {enemies.map((e, idx) => {
                if (e.health <= 0) return null;
                const dx = e.x - player.x;
                const dy = e.y - player.y;
                if (dx * dx + dy * dy > range * range) return null;
                const pt = toRadar(e.x, e.y);
                return (
                  <circle
                    key={e.id ? `enm-${e.id}` : `enm-idx-${idx}`}
                    cx={pt.rx}
                    cy={pt.ry}
                    r={e.type === "CYBER_DEMON" ? 3.2 : 2.3}
                    fill={e.type === "CYBER_DEMON" ? "#f43f5e" : "#ef4444"}
                  />
                );
              })}

              {/* Co-op squad mates */}
              {otherPlayers.map((op, idx) => {
                const dx = op.x - player.x;
                const dy = op.y - player.y;
                const dist = Math.hypot(dx, dy);
                const maxR = half - 6;
                const clamp = dist * scale > maxR ? maxR / (dist * scale) : 1;
                return (
                  <circle
                    key={op.id ? `ally-${op.id}` : `ally-idx-${idx}`}
                    cx={half + dx * scale * clamp}
                    cy={half + dy * scale * clamp}
                    r={2.7}
                    fill={op.color || "#22d3ee"}
                    stroke="#ffffff"
                    strokeWidth="0.7"
                  />
                );
              })}

              {/* Player FOV heading cone */}
              <polygon
                points={`${half},${half} ${cx1},${cy1} ${cx2},${cy2}`}
                fill="rgba(34, 211, 238, 0.2)"
              />

              {/* Player marker */}
              <circle cx={half} cy={half} r={3.2} fill="#22d3ee" stroke="#020617" strokeWidth="1" />
            </g>

            {/* POIs (clamped to rim so out-of-range beacons stay navigable) */}
            {OPEN_WORLD_POIS.map((poi) => {
              const dx = poi.x - player.x;
              const dy = poi.y - player.y;
              const rawR = Math.hypot(dx, dy) * scale;
              const edgeR = half - 7;
              const clamp = rawR > edgeR ? edgeR / rawR : 1;
              const px = half + dx * scale * clamp;
              const py = half + dy * scale * clamp;
              const isCaptured = capturedPoiIds.includes(poi.id);
              const color = !poi.capturable ? "#38bdf8" : isCaptured ? "#10b981" : "#f59e0b";
              return (
                <g key={poi.id} transform={`translate(${px}, ${py})`}>
                  <polygon
                    points="0,-4 4,0 0,4 -4,0"
                    fill={color}
                    stroke="#020617"
                    strokeWidth="0.9"
                  />
                </g>
              );
            })}

            {/* North compass indicator */}
            <text
              x={half}
              y={10}
              textAnchor="middle"
              fill="#64748b"
              fontSize="7"
              fontWeight="bold"
              fontFamily="monospace"
            >
              N
            </text>
          </svg>
        </div>

        <div className="mt-1.5 grid grid-cols-3 gap-0.5 text-[7.5px] text-slate-400 font-mono text-center">
          <div className="flex items-center gap-0.5 justify-center">
            <div className="w-1.5 h-1.5 rotate-45 bg-amber-500" />
            <span>POI</span>
          </div>
          <div className="flex items-center gap-0.5 justify-center">
            <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
            <span>ENM</span>
          </div>
          <div className="flex items-center gap-0.5 justify-center">
            <div className="w-1.5 h-1.5 rotate-45 bg-emerald-500" />
            <span>CLR</span>
          </div>
        </div>
      </div>
    );
  }

  const grid = level.wallGrid;

  return (
    <div id="radar-minimap-container" className="bg-slate-950/70 backdrop-blur-[2px] border border-cyan-500/30 rounded-lg p-2 flex flex-col font-mono select-none shadow-[0_0_15px_rgba(6,182,212,0.15)] pointer-events-auto">
      <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1 mb-1.5 text-[8px] sm:text-[9px]">
        <span className="text-cyan-400 font-bold uppercase tracking-wider">
          🛰️ TAC-RADAR
        </span>
        <span className="text-slate-400 text-[8px]">
          [{player.x.toFixed(1)}, {player.y.toFixed(1)}]
        </span>
      </div>

      {/* Grid Radar overlay container */}
      <div className="relative aspect-square w-full max-w-[125px] sm:max-w-[140px] mx-auto bg-slate-950/50 rounded border border-slate-800/80 overflow-hidden flex flex-col gap-[1px] p-0.5 shadow-inner">
        {grid.map((row, r) => (
          <div key={`minimap-row-${r}`} className="flex flex-1 gap-[1px]">
            {row.map((cell, c) => {
              // Highlight cell color
              let cellClass = "bg-slate-950/10";
              let title = "Path";

              if (cell === 1 || cell === 2 || cell === 3) {
                cellClass = "bg-slate-700/60 border-[0.5px] border-slate-800/50";
                title = "Wall";
              } else if (cell === 4) {
                cellClass = "bg-cyan-500/20 animate-pulse border border-cyan-500/40";
                title = "Exit Gate";
              }

              // Check if player is present on this coordinate
              const isPlayerCell = Math.floor(player.x) === c && Math.floor(player.y) === r;

              // Check if enemies are located here
              const enemiesHere = enemies.filter((e) => e.health > 0 && Math.floor(e.x) === c && Math.floor(e.y) === r);

              // Check if other players are located here
              const otherPlayersHere = otherPlayers.filter((op) => Math.floor(op.x) === c && Math.floor(op.y) === r);

              return (
                <div
                  key={`minimap-col-${c}`}
                  className="flex-1 aspect-square relative"
                  title={title}
                >
                  {/* Base terrain */}
                  <div className={`w-full h-full transition-all duration-150 ${cellClass}`} />

                  {/* Red enemies spot indicator */}
                  {enemiesHere.length > 0 && !isPlayerCell && (
                    <div className="absolute inset-0.5 rounded-full bg-red-500 animate-pulse z-10" />
                  )}

                  {/* Remote players tracker indicator */}
                  {otherPlayersHere.length > 0 && !isPlayerCell && (
                    <div
                      className="absolute inset-0.5 rounded-full animate-pulse z-10"
                      style={{ backgroundColor: otherPlayersHere[0].color }}
                    />
                  )}

                  {/* Pulsing exit gate icon */}
                  {cell === 4 && (
                    <div className="absolute inset-0.5 rounded-full bg-cyan-500 animate-pulse z-1" />
                  )}

                  {/* Cyan Player point inside grid */}
                  {isPlayerCell && (
                    <div className="absolute inset-0 flex items-center justify-center z-15">
                      <div className="w-2 h-2 rounded-full bg-cyan-400 border border-black flex items-center justify-center shadow-md">
                        {/* Direction Arrow Vector pointer */}
                        <div
                          className="w-1 h-1 border-t border-r border-black rotate-[45deg] scale-75 origin-center transition-transform"
                          style={{
                            transform: `rotate(${player.angle + Math.PI / 4}rad) translate(-0.5px, 0.5px)`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-1.5 grid grid-cols-3 gap-0.5 text-[7.5px] text-slate-400 font-mono text-center">
        <div className="flex items-center gap-0.5 justify-center">
          <div className="w-1 h-1 rounded-full bg-cyan-450" />
          <span>PLY</span>
        </div>
        <div className="flex items-center gap-0.5 justify-center animate-pulse">
          <div className="w-1 h-1 rounded-full bg-red-500" />
          <span>ENM</span>
        </div>
        <div className="flex items-center gap-0.5 justify-center">
          <div className="w-1 h-1 bg-cyan-500/30 border border-cyan-400/50" />
          <span>EX</span>
        </div>
      </div>
    </div>
  );
}

